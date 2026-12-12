'use strict';
/*
 * Majlis — core logic.
 * Pure functions with no DOM access, so they can be tested under Node:
 *   const core = require('./js/core.js');
 * In the browser this file exposes window.MajlisCore.
 */

var DEFAULT_SETTINGS = {
  baseUrl: 'http://localhost:11434',
  systemPrompt: '',
  temperature: 0.7
};

function normalizeBaseUrl(url) {
  var u = String(url == null ? '' : url).trim();
  if (!u) return DEFAULT_SETTINGS.baseUrl;
  if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
  return u.replace(/\/+$/, '');
}

function clampTemperature(value) {
  var n = Number(value);
  if (!isFinite(n)) return DEFAULT_SETTINGS.temperature;
  if (n < 0) return 0;
  if (n > 2) return 2;
  return Math.round(n * 100) / 100;
}

function sanitizeSettings(raw) {
  var s = (raw && typeof raw === 'object') ? raw : {};
  return {
    baseUrl: normalizeBaseUrl(s.baseUrl),
    systemPrompt: typeof s.systemPrompt === 'string' ? s.systemPrompt : '',
    temperature: clampTemperature(s.temperature)
  };
}

/* ---------------- HTML escaping + safe markdown subset ---------------- */

function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInline(escaped) {
  // `escaped` is already HTML-escaped. Protect inline code spans first so
  // markdown inside them is left alone.
  var codeSpans = [];
  var out = escaped.replace(/`([^`\n]+)`/g, function (m, code) {
    codeSpans.push('<code>' + code + '</code>');
    return '\u0001' + (codeSpans.length - 1) + '\u0002';
  });
  // Links: only http/https/mailto targets survive; anything else stays text.
  out = out.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, function (m, label, href) {
    if (/^(https?:\/\/|mailto:)/i.test(href)) {
      return '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
    }
    return m;
  });
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*\w])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  out = out.replace(/(^|[^_\w])_([^_\n]+)_/g, '$1<em>$2</em>');
  out = out.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  out = out.replace(/\u0001(\d+)\u0002/g, function (m, i) {
    return codeSpans[Number(i)] || '';
  });
  return out;
}

function renderMarkdownBlock(lines) {
  var html = [];
  var i = 0;
  while (i < lines.length) {
    var line = lines[i];
    if (/^\s*$/.test(line)) { i++; continue; }

    var heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      var level = heading[1].length;
      html.push('<h' + level + '>' + renderInline(escapeHtml(heading[2].trim())) + '</h' + level + '>');
      i++; continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { html.push('<hr>'); i++; continue; }

    if (/^\s*>\s?/.test(line)) {
      var quote = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      html.push('<blockquote>' + renderMarkdownBlock(quote) + '</blockquote>');
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      var items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push('<li>' + renderInline(escapeHtml(lines[i].replace(/^\s*[-*+]\s+/, ''))) + '</li>');
        i++;
      }
      html.push('<ul>' + items.join('') + '</ul>');
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      var oitems = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        oitems.push('<li>' + renderInline(escapeHtml(lines[i].replace(/^\s*\d+[.)]\s+/, ''))) + '</li>');
        i++;
      }
      html.push('<ol>' + oitems.join('') + '</ol>');
      continue;
    }

    var para = [line];
    i++;
    while (i < lines.length &&
           !/^\s*$/.test(lines[i]) &&
           !/^(#{1,6})\s+/.test(lines[i]) &&
           !/^\s*[-*+]\s+/.test(lines[i]) &&
           !/^\s*\d+[.)]\s+/.test(lines[i]) &&
           !/^\s*>\s?/.test(lines[i])) {
      para.push(lines[i]);
      i++;
    }
    html.push('<p>' + para.map(function (p) {
      return renderInline(escapeHtml(p));
    }).join('<br>') + '</p>');
  }
  return html.join('\n');
}

/*
 * Render a safe markdown subset to HTML. Model output is always escaped
 * first; raw HTML in the source is shown as text, never executed.
 * Fenced code blocks get a header with the language and a copy button
 * (data-copy-code holds the index; the UI wires the click).
 */
function splitSegments(source) {
  var text = String(source == null ? '' : source).replace(/\r\n?/g, '\n');
  var lines = text.split('\n');
  var segments = [];
  var buf = [];
  var inCode = false;
  var lang = '';
  function flush(type) {
    if (buf.length || type === 'code') {
      segments.push({ type: type, lang: lang, text: buf.join('\n') });
    }
    buf = [];
  }
  for (var i = 0; i < lines.length; i++) {
    var fence = lines[i].match(/^```([^`]*)$/);
    if (fence && !inCode) {
      flush('text');
      inCode = true;
      lang = fence[1].trim();
    } else if (fence && inCode) {
      flush('code');
      inCode = false;
      lang = '';
    } else {
      buf.push(lines[i]);
    }
  }
  flush(inCode ? 'code' : 'text');
  return segments;
}

function renderMarkdown(source) {
  var segments = splitSegments(source);
  var html = [];
  var codeIndex = 0;
  segments.forEach(function (seg) {
    if (seg.type === 'code') {
      html.push(
        '<div class="code-block">' +
          '<div class="code-head"><span class="code-lang">' +
            escapeHtml(seg.lang || 'code') +
          '</span><button type="button" class="copy-btn" data-copy-code="' + codeIndex + '">Copy</button></div>' +
          '<pre><code>' + escapeHtml(seg.text) + '</code></pre>' +
        '</div>'
      );
      codeIndex++;
    } else if (seg.text.trim()) {
      html.push(renderMarkdownBlock(seg.text.split('\n')));
    }
  });
  return html.join('\n');
}

/* Extract fenced code block contents, in order (for the copy buttons). */
function extractCodeBlocks(source) {
  return splitSegments(source)
    .filter(function (seg) { return seg.type === 'code'; })
    .map(function (seg) { return seg.text; });
}

/* ---------------- NDJSON stream parsing (Ollama /api/chat) ---------------- */

/*
 * Incremental parser for newline-delimited JSON. Feed it string chunks of
 * any size (a line may be split across chunks); it returns the objects
 * completed by that chunk. Call flush() at end of stream for a trailing
 * line without a newline. Malformed lines are collected in .errors and
 * skipped rather than throwing.
 */
function createNdjsonParser() {
  var buffer = '';
  var errors = [];
  function parseLine(line, out) {
    var trimmed = line.trim();
    if (!trimmed) return;
    try {
      out.push(JSON.parse(trimmed));
    } catch (e) {
      errors.push(trimmed);
    }
  }
  return {
    errors: errors,
    push: function (chunk) {
      buffer += String(chunk == null ? '' : chunk);
      var out = [];
      var idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        parseLine(buffer.slice(0, idx), out);
        buffer = buffer.slice(idx + 1);
      }
      return out;
    },
    flush: function () {
      var out = [];
      if (buffer) { parseLine(buffer, out); buffer = ''; }
      return out;
    }
  };
}

/* Pull the assistant text delta out of one /api/chat stream object. */
function chatDelta(obj) {
  if (!obj || typeof obj !== 'object') return '';
  if (obj.message && typeof obj.message.content === 'string') return obj.message.content;
  if (typeof obj.response === 'string') return obj.response; // /api/generate shape
  return '';
}

/* ---------------- Conversations ---------------- */

var idCounter = 0;
function makeId(prefix) {
  idCounter++;
  return (prefix || 'id') + '-' + Date.now().toString(36) + '-' +
    idCounter.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36);
}

function autoTitle(firstUserMessage) {
  var t = String(firstUserMessage == null ? '' : firstUserMessage)
    .replace(/\s+/g, ' ').trim();
  if (!t) return 'New conversation';
  if (t.length <= 42) return t;
  var cut = t.slice(0, 42);
  var lastSpace = cut.lastIndexOf(' ');
  if (lastSpace > 20) cut = cut.slice(0, lastSpace);
  return cut + '…';
}

function createConversation(model, now) {
  var ts = typeof now === 'number' ? now : Date.now();
  return {
    id: makeId('chat'),
    title: 'New conversation',
    model: model || '',
    messages: [],
    createdAt: ts,
    updatedAt: ts
  };
}

function addMessage(conversation, role, content, now) {
  var ts = typeof now === 'number' ? now : Date.now();
  var msg = { id: makeId('msg'), role: role, content: String(content == null ? '' : content), at: ts };
  conversation.messages.push(msg);
  conversation.updatedAt = ts;
  if (role === 'user' &&
      conversation.messages.filter(function (m) { return m.role === 'user'; }).length === 1 &&
      (conversation.title === 'New conversation' || !conversation.title)) {
    conversation.title = autoTitle(content);
  }
  return msg;
}

function serializeStore(store) {
  return JSON.stringify({
    version: 1,
    activeId: store.activeId || null,
    conversations: store.conversations || []
  });
}

function deserializeStore(json) {
  var empty = { conversations: [], activeId: null };
  if (!json) return empty;
  var data;
  try { data = JSON.parse(json); } catch (e) { return empty; }
  if (!data || !Array.isArray(data.conversations)) return empty;
  var conversations = data.conversations.filter(function (c) {
    return c && typeof c === 'object' && typeof c.id === 'string' && Array.isArray(c.messages);
  }).map(function (c) {
    return {
      id: c.id,
      title: typeof c.title === 'string' && c.title ? c.title : 'New conversation',
      model: typeof c.model === 'string' ? c.model : '',
      createdAt: typeof c.createdAt === 'number' ? c.createdAt : Date.now(),
      updatedAt: typeof c.updatedAt === 'number' ? c.updatedAt : Date.now(),
      messages: c.messages.filter(function (m) {
        return m && (m.role === 'user' || m.role === 'assistant' || m.role === 'system') &&
          typeof m.content === 'string';
      }).map(function (m) {
        return {
          id: typeof m.id === 'string' ? m.id : makeId('msg'),
          role: m.role,
          content: m.content,
          at: typeof m.at === 'number' ? m.at : Date.now()
        };
      })
    };
  });
  var activeId = conversations.some(function (c) { return c.id === data.activeId; })
    ? data.activeId
    : (conversations.length ? conversations[0].id : null);
  return { conversations: conversations, activeId: activeId };
}

/* Build the POST /api/chat payload from settings + conversation history. */
function buildChatPayload(settings, conversation) {
  var s = sanitizeSettings(settings);
  var messages = [];
  if (s.systemPrompt.trim()) {
    messages.push({ role: 'system', content: s.systemPrompt.trim() });
  }
  (conversation.messages || []).forEach(function (m) {
    if (m.role === 'user' || m.role === 'assistant') {
      messages.push({ role: m.role, content: m.content });
    }
  });
  return {
    model: conversation.model,
    messages: messages,
    stream: true,
    options: { temperature: s.temperature }
  };
}

var api = {
  DEFAULT_SETTINGS: DEFAULT_SETTINGS,
  normalizeBaseUrl: normalizeBaseUrl,
  clampTemperature: clampTemperature,
  sanitizeSettings: sanitizeSettings,
  escapeHtml: escapeHtml,
  renderMarkdown: renderMarkdown,
  extractCodeBlocks: extractCodeBlocks,
  createNdjsonParser: createNdjsonParser,
  chatDelta: chatDelta,
  makeId: makeId,
  autoTitle: autoTitle,
  createConversation: createConversation,
  addMessage: addMessage,
  serializeStore: serializeStore,
  deserializeStore: deserializeStore,
  buildChatPayload: buildChatPayload
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
}
if (typeof window !== 'undefined') {
  window.MajlisCore = api;
}
