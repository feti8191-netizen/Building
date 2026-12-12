/*
 * Majlis core — pure logic with no DOM access, so it can be unit-tested
 * under Node as well as used in the browser.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.MajlisCore = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var DEFAULT_BASE_URL = "http://localhost:11434";

  /* ---------------- HTML escaping ---------------- */

  function escapeHtml(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /* ---------------- Markdown (safe subset) ----------------
   * Model output is always escaped first; only the small set of
   * constructs below is turned into markup. Raw HTML in a reply
   * renders as visible text, never as live DOM.
   */

  function renderInline(escaped) {
    // Inline code first, stashed so emphasis rules don't touch it.
    var codeSpans = [];
    var text = escaped.replace(/`([^`\n]+)`/g, function (m, code) {
      codeSpans.push("<code>" + code + "</code>");
      return "\u0000" + (codeSpans.length - 1) + "\u0000";
    });

    // Links: only http(s) and mailto become anchors.
    text = text.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, function (m, label, url) {
      if (/^(https?:\/\/|mailto:)/i.test(url)) {
        return '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + label + "</a>";
      }
      return label;
    });

    text = text
      .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
      .replace(/__([^_\n]+)__/g, "<strong>$1</strong>")
      .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
      .replace(/(^|[^A-Za-z0-9])_([^_\n]+)_/g, "$1<em>$2</em>");

    text = text.replace(/\u0000(\d+)\u0000/g, function (m, i) {
      return codeSpans[Number(i)] || "";
    });
    return text;
  }

  function renderMarkdown(source) {
    var lines = String(source == null ? "" : source).replace(/\r\n?/g, "\n").split("\n");
    var html = [];
    var paragraph = [];
    var list = null; // { type: "ul" | "ol", items: [] }
    var quote = [];
    var codeBlock = null; // { lang, lines: [] }

    function flushParagraph() {
      if (paragraph.length) {
        html.push("<p>" + paragraph.map(function (l) { return renderInline(escapeHtml(l)); }).join("<br>") + "</p>");
        paragraph = [];
      }
    }
    function flushList() {
      if (list) {
        html.push("<" + list.type + ">" + list.items.map(function (item) {
          return "<li>" + renderInline(escapeHtml(item)) + "</li>";
        }).join("") + "</" + list.type + ">");
        list = null;
      }
    }
    function flushQuote() {
      if (quote.length) {
        html.push("<blockquote>" + quote.map(function (l) { return renderInline(escapeHtml(l)); }).join("<br>") + "</blockquote>");
        quote = [];
      }
    }
    function flushAll() { flushParagraph(); flushList(); flushQuote(); }

    function emitCodeBlock() {
      var lang = codeBlock.lang ? escapeHtml(codeBlock.lang) : "code";
      var raw = codeBlock.lines.join("\n");
      html.push(
        '<div class="code-block"><div class="code-block-head"><span>' + lang + "</span>" +
        '<button class="code-copy-btn" type="button" data-code="' + escapeHtml(encodeURIComponent(raw)) + '">Copy</button></div>' +
        "<pre><code>" + escapeHtml(raw) + "</code></pre></div>"
      );
      codeBlock = null;
    }

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];

      if (codeBlock) {
        if (/^\s*```/.test(line)) { emitCodeBlock(); }
        else { codeBlock.lines.push(line); }
        continue;
      }

      var fence = line.match(/^\s*```\s*([A-Za-z0-9_+-]*)\s*$/);
      if (fence) {
        flushAll();
        codeBlock = { lang: fence[1] || "", lines: [] };
        continue;
      }

      if (/^\s*$/.test(line)) { flushAll(); continue; }

      var heading = line.match(/^(#{1,3})\s+(.*)$/);
      if (heading) {
        flushAll();
        var level = heading[1].length;
        html.push("<h" + level + ">" + renderInline(escapeHtml(heading[2].trim())) + "</h" + level + ">");
        continue;
      }

      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        flushAll();
        html.push("<hr>");
        continue;
      }

      var quoteLine = line.match(/^\s*>\s?(.*)$/);
      if (quoteLine) {
        flushParagraph(); flushList();
        quote.push(quoteLine[1]);
        continue;
      }

      var ulItem = line.match(/^\s*[-*+]\s+(.*)$/);
      var olItem = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (ulItem || olItem) {
        flushParagraph(); flushQuote();
        var type = ulItem ? "ul" : "ol";
        if (!list || list.type !== type) { flushList(); list = { type: type, items: [] }; }
        list.items.push((ulItem || olItem)[1]);
        continue;
      }

      flushList(); flushQuote();
      paragraph.push(line.trim());
    }

    if (codeBlock) { emitCodeBlock(); } // unclosed fence still renders
    flushAll();
    return html.join("\n");
  }

  /* ---------------- NDJSON stream parser ----------------
   * Ollama streams one JSON object per line. Chunks from fetch can
   * split a line anywhere, so we buffer until a newline arrives.
   */

  function NdjsonParser() {
    this.buffer = "";
    this.errors = 0;
  }

  NdjsonParser.prototype.push = function (chunk) {
    this.buffer += String(chunk == null ? "" : chunk);
    var objects = [];
    var idx;
    while ((idx = this.buffer.indexOf("\n")) !== -1) {
      var line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) { continue; }
      try { objects.push(JSON.parse(line)); }
      catch (e) { this.errors++; }
    }
    return objects;
  };

  NdjsonParser.prototype.flush = function () {
    var rest = this.buffer.trim();
    this.buffer = "";
    if (!rest) { return []; }
    try { return [JSON.parse(rest)]; }
    catch (e) { this.errors++; return []; }
  };

  /* ---------------- Settings ---------------- */

  function sanitizeSettings(raw) {
    var s = (raw && typeof raw === "object") ? raw : {};
    var baseUrl = typeof s.baseUrl === "string" ? s.baseUrl.trim() : "";
    if (!/^https?:\/\/[^\s]+$/i.test(baseUrl)) { baseUrl = DEFAULT_BASE_URL; }
    baseUrl = baseUrl.replace(/\/+$/, "");

    var temperature = (s.temperature === "" || s.temperature == null)
      ? NaN : Number(s.temperature);
    if (!isFinite(temperature)) { temperature = 0.7; }
    temperature = Math.min(2, Math.max(0, temperature));

    return {
      baseUrl: baseUrl,
      systemPrompt: typeof s.systemPrompt === "string" ? s.systemPrompt : "",
      temperature: temperature
    };
  }

  /* ---------------- Conversations ---------------- */

  function makeId(now) {
    return "c" + (now || Date.now()).toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function createConversation(model, now) {
    return {
      id: makeId(now),
      title: "New conversation",
      model: typeof model === "string" ? model : "",
      messages: [],
      createdAt: now || Date.now(),
      updatedAt: now || Date.now()
    };
  }

  function autoTitle(text) {
    var clean = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
    if (!clean) { return "New conversation"; }
    return clean.length > 48 ? clean.slice(0, 47).trimEnd() + "…" : clean;
  }

  function sanitizeConversation(raw) {
    if (!raw || typeof raw !== "object" || typeof raw.id !== "string") { return null; }
    var messages = Array.isArray(raw.messages) ? raw.messages.filter(function (m) {
      return m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string";
    }).map(function (m) {
      return { role: m.role, content: m.content, at: typeof m.at === "number" ? m.at : null };
    }) : [];
    return {
      id: raw.id,
      title: typeof raw.title === "string" && raw.title.trim() ? raw.title : "New conversation",
      model: typeof raw.model === "string" ? raw.model : "",
      messages: messages,
      createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
      updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now()
    };
  }

  function parseConversations(json) {
    if (typeof json !== "string" || !json) { return []; }
    var data;
    try { data = JSON.parse(json); } catch (e) { return []; }
    if (!Array.isArray(data)) { return []; }
    return data.map(sanitizeConversation).filter(Boolean);
  }

  function serializeConversations(conversations) {
    return JSON.stringify(Array.isArray(conversations) ? conversations : []);
  }

  /* ---------------- Ollama payload ---------------- */

  function buildChatPayload(conversation, settings) {
    var messages = [];
    var systemPrompt = (settings && settings.systemPrompt || "").trim();
    if (systemPrompt) { messages.push({ role: "system", content: systemPrompt }); }
    (conversation.messages || []).forEach(function (m) {
      if ((m.role === "user" || m.role === "assistant") && m.content) {
        messages.push({ role: m.role, content: m.content });
      }
    });
    return {
      model: conversation.model,
      messages: messages,
      stream: true,
      options: { temperature: settings ? settings.temperature : 0.7 }
    };
  }

  function extractDelta(obj) {
    if (obj && obj.message && typeof obj.message.content === "string") {
      return obj.message.content;
    }
    return "";
  }

  /* ---------------- Search, export, model info ---------------- */

  function filterConversations(conversations, query) {
    var list = Array.isArray(conversations) ? conversations : [];
    var q = String(query == null ? "" : query).trim().toLowerCase();
    if (!q) { return list.slice(); }
    return list.filter(function (conv) {
      if (!conv) { return false; }
      if (String(conv.title || "").toLowerCase().indexOf(q) !== -1) { return true; }
      return (conv.messages || []).some(function (m) {
        return String((m && m.content) || "").toLowerCase().indexOf(q) !== -1;
      });
    });
  }

  function conversationToMarkdown(conversation) {
    var conv = conversation || {};
    var lines = ["# " + (conv.title || "Conversation"), ""];
    if (conv.model) { lines.push("Model: `" + conv.model + "`", ""); }
    (conv.messages || []).forEach(function (m) {
      if (!m || (m.role !== "user" && m.role !== "assistant")) { return; }
      lines.push("## " + (m.role === "user" ? "You" : "Model"), "");
      lines.push(String(m.content || ""), "");
    });
    return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  }

  function exportFilename(conversation) {
    var title = String((conversation && conversation.title) || "conversation")
      .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
    return (title || "conversation") + ".md";
  }

  function formatBytes(bytes) {
    var n = Number(bytes);
    if (!isFinite(n) || n <= 0) { return ""; }
    var units = ["B", "KB", "MB", "GB", "TB"];
    var i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    return (i === 0 ? String(Math.round(n)) : n.toFixed(1)) + " " + units[i];
  }

  // model: an entry from Ollama's /api/tags (name, size, details{...})
  function modelInfoText(model) {
    if (!model || typeof model !== "object") { return ""; }
    var parts = [];
    var details = model.details || {};
    if (details.parameter_size) { parts.push(String(details.parameter_size) + " parameters"); }
    if (details.quantization_level) { parts.push(String(details.quantization_level)); }
    var size = formatBytes(model.size);
    if (size) { parts.push(size); }
    return parts.join(" · ");
  }

  return {
    DEFAULT_BASE_URL: DEFAULT_BASE_URL,
    escapeHtml: escapeHtml,
    renderMarkdown: renderMarkdown,
    NdjsonParser: NdjsonParser,
    sanitizeSettings: sanitizeSettings,
    createConversation: createConversation,
    autoTitle: autoTitle,
    parseConversations: parseConversations,
    serializeConversations: serializeConversations,
    buildChatPayload: buildChatPayload,
    extractDelta: extractDelta,
    filterConversations: filterConversations,
    conversationToMarkdown: conversationToMarkdown,
    exportFilename: exportFilename,
    formatBytes: formatBytes,
    modelInfoText: modelInfoText
  };
});
