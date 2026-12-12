'use strict';
/* Majlis — browser UI. Pure logic lives in core.js (window.MajlisCore). */

(function () {
  var core = window.MajlisCore;

  var STORE_KEY = 'majlis.conversations.v1';
  var SETTINGS_KEY = 'majlis.settings.v1';

  var els = {};
  [
    'sidebar', 'sidebar-scrim', 'menu-btn', 'new-chat-btn', 'conversation-list',
    'connection-dot', 'connection-label', 'settings-btn', 'chat-title',
    'rename-btn', 'model-select', 'refresh-models-btn', 'offline-banner',
    'offline-detail', 'retry-connection-btn', 'messages', 'empty-state',
    'message-list', 'composer-error', 'composer-input', 'send-btn', 'stop-btn',
    'settings-overlay', 'settings-close-btn', 'settings-base-url',
    'settings-system-prompt', 'settings-temperature', 'temperature-value',
    'settings-save-btn'
  ].forEach(function (id) { els[id] = document.getElementById(id); });

  var settings = loadSettings();
  var store = core.deserializeStore(safeGet(STORE_KEY));
  var models = [];
  var connected = null; // null = unknown, true/false after a check
  var streaming = false;
  var abortController = null;

  function safeGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function safeSet(key, value) {
    try { window.localStorage.setItem(key, value); } catch (e) { /* private mode etc. */ }
  }

  function loadSettings() {
    try {
      return core.sanitizeSettings(JSON.parse(safeGet(SETTINGS_KEY) || 'null'));
    } catch (e) {
      return core.sanitizeSettings(null);
    }
  }
  function saveSettings() { safeSet(SETTINGS_KEY, JSON.stringify(settings)); }
  function saveStore() { safeSet(STORE_KEY, core.serializeStore(store)); }

  function activeConversation() {
    for (var i = 0; i < store.conversations.length; i++) {
      if (store.conversations[i].id === store.activeId) return store.conversations[i];
    }
    return null;
  }

  function ensureConversation() {
    var conv = activeConversation();
    if (!conv) {
      conv = core.createConversation(els['model-select'].value || '');
      store.conversations.unshift(conv);
      store.activeId = conv.id;
      saveStore();
    }
    return conv;
  }

  /* ---------------- Connection + models ---------------- */

  function setConnection(state, label) {
    connected = state;
    els['connection-dot'].className = 'dot ' +
      (state === true ? 'dot-ok' : state === false ? 'dot-bad' : 'dot-unknown');
    els['connection-label'].textContent = label;
    els['offline-banner'].hidden = state !== false;
  }

  function fetchModels() {
    setConnection(null, 'Checking Ollama…');
    return fetch(settings.baseUrl + '/api/tags', { method: 'GET' })
      .then(function (res) {
        if (!res.ok) throw new Error('Ollama answered with status ' + res.status);
        return res.json();
      })
      .then(function (data) {
        models = (data && Array.isArray(data.models) ? data.models : [])
          .map(function (m) { return m && m.name; })
          .filter(Boolean)
          .sort();
        if (models.length === 0) {
          setConnection(false, 'Ollama is running, no models yet');
          els['offline-detail'].textContent =
            'Ollama answered, but no models are installed yet. Pull one first, for example:';
        } else {
          setConnection(true, 'Connected · ' + models.length +
            (models.length === 1 ? ' model' : ' models'));
        }
        renderModelPicker();
        return models;
      })
      .catch(function () {
        models = [];
        setConnection(false, 'Ollama not reachable');
        els['offline-detail'].textContent =
          'Majlis tried ' + settings.baseUrl + ' and nothing answered. ' +
          'Your models live on your own computer — here is how to wake them up:';
        renderModelPicker();
        return models;
      });
  }

  function renderModelPicker() {
    var select = els['model-select'];
    var conv = activeConversation();
    var wanted = (conv && conv.model) || select.value || '';
    select.innerHTML = '';
    if (models.length === 0) {
      var none = document.createElement('option');
      none.value = '';
      none.textContent = connected === false ? 'No models found' : 'Loading…';
      select.appendChild(none);
      select.disabled = true;
      return;
    }
    select.disabled = false;
    models.forEach(function (name) {
      var opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      select.appendChild(opt);
    });
    select.value = models.indexOf(wanted) >= 0 ? wanted : models[0];
    if (conv && !conv.model) {
      conv.model = select.value;
      saveStore();
    }
  }

  /* ---------------- Rendering ---------------- */

  function renderSidebar() {
    var list = els['conversation-list'];
    list.innerHTML = '';
    if (store.conversations.length === 0) {
      var p = document.createElement('p');
      p.className = 'no-conversations';
      p.textContent = 'No conversations yet. Start one above.';
      list.appendChild(p);
      return;
    }
    var sorted = store.conversations.slice().sort(function (a, b) {
      return b.updatedAt - a.updatedAt;
    });
    sorted.forEach(function (conv) {
      var item = document.createElement('div');
      item.className = 'conversation-item' + (conv.id === store.activeId ? ' active' : '');
      item.setAttribute('role', 'button');
      item.setAttribute('tabindex', '0');

      var titleWrap = document.createElement('span');
      titleWrap.className = 'conversation-title';
      titleWrap.textContent = conv.title;
      if (conv.model) {
        var modelLine = document.createElement('span');
        modelLine.className = 'conversation-model';
        modelLine.textContent = conv.model;
        titleWrap.appendChild(modelLine);
      }

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'delete-chat-btn';
      del.textContent = '×';
      del.title = 'Delete conversation';
      del.setAttribute('aria-label', 'Delete conversation: ' + conv.title);
      del.addEventListener('click', function (ev) {
        ev.stopPropagation();
        deleteConversation(conv);
      });

      item.appendChild(titleWrap);
      item.appendChild(del);
      item.addEventListener('click', function () { openConversation(conv.id); });
      item.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          openConversation(conv.id);
        }
      });
      list.appendChild(item);
    });
  }

  function formatTime(ts) {
    try {
      return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    } catch (e) { return ''; }
  }

  function messageElement(msg) {
    var wrap = document.createElement('article');
    wrap.className = 'message ' + msg.role;

    var role = document.createElement('div');
    role.className = 'message-role';
    role.textContent = msg.role === 'user' ? 'You' : 'Model';
    wrap.appendChild(role);

    var body = document.createElement('div');
    body.className = 'message-body';
    if (msg.role === 'assistant') {
      body.innerHTML = core.renderMarkdown(msg.content);
      wireCopyButtons(body, msg.content);
    } else {
      body.textContent = msg.content;
    }
    wrap.appendChild(body);

    if (msg.at) {
      var time = document.createElement('div');
      time.className = 'message-time';
      time.textContent = formatTime(msg.at);
      wrap.appendChild(time);
    }
    return wrap;
  }

  function wireCopyButtons(container, sourceText) {
    var blocks = core.extractCodeBlocks(sourceText);
    container.querySelectorAll('[data-copy-code]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var code = blocks[Number(btn.getAttribute('data-copy-code'))] || '';
        var done = function () {
          btn.textContent = 'Copied';
          setTimeout(function () { btn.textContent = 'Copy'; }, 1600);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(code).then(done, function () {
            fallbackCopy(code); done();
          });
        } else {
          fallbackCopy(code); done();
        }
      });
    });
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* nothing else to do */ }
    document.body.removeChild(ta);
  }

  function renderMessages() {
    var conv = activeConversation();
    var list = els['message-list'];
    list.innerHTML = '';
    var hasMessages = !!(conv && conv.messages.length > 0);
    els['empty-state'].hidden = hasMessages;
    els['chat-title'].textContent = conv ? conv.title : 'New conversation';
    if (hasMessages) {
      conv.messages.forEach(function (msg) {
        list.appendChild(messageElement(msg));
      });
    }
    scrollToBottom(false);
  }

  function renderAll() {
    renderSidebar();
    renderMessages();
    renderModelPicker();
  }

  function scrollToBottom(smooth) {
    var box = els['messages'];
    box.scrollTo({ top: box.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }

  function showError(text) {
    els['composer-error'].textContent = text || '';
    els['composer-error'].hidden = !text;
  }

  /* ---------------- Conversation actions ---------------- */

  function openConversation(id) {
    if (streaming) return;
    store.activeId = id;
    saveStore();
    closeSidebarMobile();
    renderAll();
    els['composer-input'].focus();
  }

  function newConversation() {
    if (streaming) return;
    var conv = core.createConversation(els['model-select'].value || '');
    store.conversations.unshift(conv);
    store.activeId = conv.id;
    saveStore();
    closeSidebarMobile();
    showError('');
    renderAll();
    els['composer-input'].focus();
  }

  function deleteConversation(conv) {
    if (streaming && conv.id === store.activeId) return;
    if (!window.confirm('Delete "' + conv.title + '"? This cannot be undone.')) return;
    store.conversations = store.conversations.filter(function (c) { return c.id !== conv.id; });
    if (store.activeId === conv.id) {
      store.activeId = store.conversations.length ? store.conversations[0].id : null;
    }
    saveStore();
    renderAll();
  }

  function renameConversation() {
    var conv = ensureConversation();
    var name = window.prompt('Rename conversation', conv.title);
    if (name === null) return;
    name = name.trim();
    if (!name) return;
    conv.title = name;
    saveStore();
    renderSidebar();
    els['chat-title'].textContent = name;
  }

  /* ---------------- Sending + streaming ---------------- */

  function setStreaming(on) {
    streaming = on;
    els['send-btn'].hidden = on;
    els['stop-btn'].hidden = !on;
    els['composer-input'].disabled = false;
  }

  function sendMessage(text) {
    var content = String(text == null ? els['composer-input'].value : text).trim();
    if (!content || streaming) return;

    var conv = ensureConversation();
    var model = els['model-select'].value;
    if (!model) {
      showError('No model selected. Start Ollama and pull a model, then press ↻ above.');
      fetchModels();
      return;
    }
    conv.model = model;
    showError('');

    core.addMessage(conv, 'user', content);
    saveStore();
    els['composer-input'].value = '';
    autoGrow();
    renderSidebar();
    renderMessages();

    var assistantMsg = core.addMessage(conv, 'assistant', '');
    var list = els['message-list'];
    var bubble = messageElement(assistantMsg);
    var body = bubble.querySelector('.message-body');
    body.innerHTML = '<span class="typing" aria-label="Model is thinking"><span></span><span></span><span></span></span>';
    list.appendChild(bubble);
    scrollToBottom(true);

    setStreaming(true);
    abortController = (typeof AbortController !== 'undefined') ? new AbortController() : null;

    var payload = core.buildChatPayload(settings, {
      model: conv.model,
      messages: conv.messages.filter(function (m) { return m.id !== assistantMsg.id; })
    });

    var received = '';
    var parser = core.createNdjsonParser();
    var decoder = (typeof TextDecoder !== 'undefined') ? new TextDecoder() : null;

    function handleObjects(objects) {
      objects.forEach(function (obj) {
        if (obj && obj.error) throw new Error(String(obj.error));
        received += core.chatDelta(obj);
      });
      if (received) {
        body.innerHTML = core.renderMarkdown(received);
        body.classList.add('stream-cursor');
        wireCopyButtons(body, received);
        scrollToBottom(false);
      }
    }

    fetch(settings.baseUrl + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: abortController ? abortController.signal : undefined
    }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (t) {
          throw new Error('Ollama answered with status ' + res.status + (t ? ': ' + t.slice(0, 200) : ''));
        });
      }
      if (!res.body || !res.body.getReader) {
        // Very old browser: fall back to reading the whole response.
        return res.text().then(function (t) {
          handleObjects(parser.push(t));
          handleObjects(parser.flush());
        });
      }
      var reader = res.body.getReader();
      function pump() {
        return reader.read().then(function (result) {
          if (result.done) {
            handleObjects(parser.flush());
            return;
          }
          var chunk = decoder
            ? decoder.decode(result.value, { stream: true })
            : String.fromCharCode.apply(null, result.value);
          handleObjects(parser.push(chunk));
          return pump();
        });
      }
      return pump();
    }).then(function () {
      finishAssistant(conv, assistantMsg, received, body, null);
    }).catch(function (err) {
      var stopped = err && (err.name === 'AbortError' || /abort/i.test(String(err.message || '')));
      if (stopped) {
        finishAssistant(conv, assistantMsg, received, body, 'Stopped.');
      } else {
        finishAssistant(conv, assistantMsg, received, body,
          'Could not reach Ollama at ' + settings.baseUrl + '. ' +
          'Check that Ollama is running, then try again. (' + (err && err.message ? err.message : err) + ')');
        fetchModels();
      }
    });
  }

  function finishAssistant(conv, assistantMsg, received, body, note) {
    body.classList.remove('stream-cursor');
    if (received) {
      assistantMsg.content = received;
    } else if (note) {
      // Nothing arrived: drop the empty assistant message, explain instead.
      conv.messages = conv.messages.filter(function (m) { return m.id !== assistantMsg.id; });
    } else {
      assistantMsg.content = '_(The model returned an empty reply.)_';
    }
    conv.updatedAt = Date.now();
    saveStore();
    setStreaming(false);
    abortController = null;
    if (note && !received) showError(note);
    else if (note) showError(note);
    renderSidebar();
    renderMessages();
    els['composer-input'].focus();
  }

  /* ---------------- Composer ---------------- */

  function autoGrow() {
    var input = els['composer-input'];
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 180) + 'px';
  }

  /* ---------------- Settings ---------------- */

  function openSettings() {
    els['settings-base-url'].value = settings.baseUrl;
    els['settings-system-prompt'].value = settings.systemPrompt;
    els['settings-temperature'].value = settings.temperature;
    els['temperature-value'].textContent = Number(settings.temperature).toFixed(2);
    els['settings-overlay'].hidden = false;
    els['settings-base-url'].focus();
  }
  function closeSettings() { els['settings-overlay'].hidden = true; }
  function saveSettingsFromPanel() {
    settings = core.sanitizeSettings({
      baseUrl: els['settings-base-url'].value,
      systemPrompt: els['settings-system-prompt'].value,
      temperature: els['settings-temperature'].value
    });
    saveSettings();
    closeSettings();
    fetchModels();
  }

  /* ---------------- Mobile sidebar ---------------- */

  function openSidebarMobile() {
    els['sidebar'].classList.add('open');
    els['sidebar-scrim'].hidden = false;
  }
  function closeSidebarMobile() {
    els['sidebar'].classList.remove('open');
    els['sidebar-scrim'].hidden = true;
  }

  /* ---------------- Wiring ---------------- */

  els['new-chat-btn'].addEventListener('click', newConversation);
  els['rename-btn'].addEventListener('click', renameConversation);
  els['menu-btn'].addEventListener('click', openSidebarMobile);
  els['sidebar-scrim'].addEventListener('click', closeSidebarMobile);
  els['refresh-models-btn'].addEventListener('click', fetchModels);
  els['retry-connection-btn'].addEventListener('click', fetchModels);
  els['settings-btn'].addEventListener('click', openSettings);
  els['settings-close-btn'].addEventListener('click', closeSettings);
  els['settings-save-btn'].addEventListener('click', saveSettingsFromPanel);
  els['settings-overlay'].addEventListener('click', function (ev) {
    if (ev.target === els['settings-overlay']) closeSettings();
  });
  els['settings-temperature'].addEventListener('input', function () {
    els['temperature-value'].textContent =
      Number(els['settings-temperature'].value).toFixed(2);
  });

  els['model-select'].addEventListener('change', function () {
    var conv = activeConversation();
    if (conv) {
      conv.model = els['model-select'].value;
      saveStore();
      renderSidebar();
    }
  });

  els['send-btn'].addEventListener('click', function () { sendMessage(); });
  els['stop-btn'].addEventListener('click', function () {
    if (abortController) abortController.abort();
  });

  els['composer-input'].addEventListener('input', autoGrow);
  els['composer-input'].addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      sendMessage();
    }
  });

  document.querySelectorAll('.starter').forEach(function (btn) {
    btn.addEventListener('click', function () {
      sendMessage(btn.getAttribute('data-prompt'));
    });
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') {
      closeSettings();
      closeSidebarMobile();
    }
  });

  /* ---------------- Start ---------------- */

  if (store.conversations.length === 0) {
    var first = core.createConversation('');
    store.conversations.push(first);
    store.activeId = first.id;
    saveStore();
  }
  renderAll();
  fetchModels();
  autoGrow();
})();
