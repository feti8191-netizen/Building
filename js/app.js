/* Majlis — browser UI. Pure logic lives in core.js (MajlisCore). */
(function () {
  "use strict";
  var Core = window.MajlisCore;

  var LS_CONVERSATIONS = "majlis.conversations.v1";
  var LS_SETTINGS = "majlis.settings.v1";
  var LS_ACTIVE = "majlis.activeConversation.v1";

  function $(id) { return document.getElementById(id); }

  var els = {
    sidebar: $("sidebar"),
    scrim: $("sidebar-scrim"),
    menuBtn: $("menu-btn"),
    newChatBtn: $("new-chat-btn"),
    conversationList: $("conversation-list"),
    searchInput: $("search-input"),
    settingsBtn: $("settings-btn"),
    exportBtn: $("export-btn"),
    modelSelect: $("model-select"),
    modelInfo: $("model-info"),
    refreshModelsBtn: $("refresh-models-btn"),
    connectionStatus: $("connection-status"),
    banner: $("ollama-banner"),
    bannerRetryBtn: $("banner-retry-btn"),
    settingsPanel: $("settings-panel"),
    settingBaseUrl: $("setting-base-url"),
    settingSystemPrompt: $("setting-system-prompt"),
    settingTemperature: $("setting-temperature"),
    settingsSaveBtn: $("settings-save-btn"),
    settingsCloseBtn: $("settings-close-btn"),
    messages: $("messages"),
    emptyState: $("empty-state"),
    composerInput: $("composer-input"),
    sendBtn: $("send-btn"),
    stopBtn: $("stop-btn")
  };

  /* ---------------- State ---------------- */

  var settings = Core.sanitizeSettings(loadJson(LS_SETTINGS));
  var conversations = Core.parseConversations(localStorage.getItem(LS_CONVERSATIONS));
  var activeId = localStorage.getItem(LS_ACTIVE) || null;
  var models = [];
  var abortController = null;
  var streaming = false;

  function loadJson(key) {
    try { return JSON.parse(localStorage.getItem(key) || "null"); }
    catch (e) { return null; }
  }

  function saveConversations() {
    try {
      localStorage.setItem(LS_CONVERSATIONS, Core.serializeConversations(conversations));
      if (activeId) { localStorage.setItem(LS_ACTIVE, activeId); }
    } catch (e) { /* storage full/unavailable: chat still works in memory */ }
  }

  function saveSettings() {
    try { localStorage.setItem(LS_SETTINGS, JSON.stringify(settings)); } catch (e) {}
  }

  function activeConversation() {
    for (var i = 0; i < conversations.length; i++) {
      if (conversations[i].id === activeId) { return conversations[i]; }
    }
    return null;
  }

  function ensureConversation() {
    var conv = activeConversation();
    if (!conv) {
      conv = Core.createConversation(els.modelSelect.value || "");
      conversations.unshift(conv);
      activeId = conv.id;
      saveConversations();
    }
    return conv;
  }

  /* ---------------- Sidebar ---------------- */

  function renderSidebar() {
    els.conversationList.innerHTML = "";
    var visible = Core.filterConversations(conversations, els.searchInput.value)
      .sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    if (!visible.length) {
      var note = document.createElement("p");
      note.className = "conversation-empty";
      note.textContent = conversations.length
        ? "No conversations match your search."
        : "No conversations yet.";
      els.conversationList.appendChild(note);
      return;
    }
    visible
      .forEach(function (conv) {
        var item = document.createElement("div");
        item.className = "conversation-item" + (conv.id === activeId ? " active" : "");

        var title = document.createElement("button");
        title.type = "button";
        title.className = "conversation-title";
        title.textContent = conv.title;
        title.title = conv.title;
        title.addEventListener("click", function () {
          activeId = conv.id;
          saveConversations();
          closeSidebar();
          renderAll();
        });

        var actions = document.createElement("span");
        actions.className = "conversation-actions";

        var rename = document.createElement("button");
        rename.type = "button";
        rename.className = "mini-btn";
        rename.textContent = "Rename";
        rename.setAttribute("aria-label", "Rename " + conv.title);
        rename.addEventListener("click", function () {
          var next = window.prompt("Conversation name", conv.title);
          if (next && next.trim()) {
            conv.title = next.trim();
            conv.updatedAt = Date.now();
            saveConversations();
            renderSidebar();
          }
        });

        var del = document.createElement("button");
        del.type = "button";
        del.className = "mini-btn";
        del.textContent = "Delete";
        del.setAttribute("aria-label", "Delete " + conv.title);
        del.addEventListener("click", function () {
          if (!window.confirm('Delete "' + conv.title + '"? This cannot be undone.')) { return; }
          conversations = conversations.filter(function (c) { return c.id !== conv.id; });
          if (activeId === conv.id) {
            activeId = conversations.length ? conversations[0].id : null;
          }
          saveConversations();
          renderAll();
        });

        actions.appendChild(rename);
        actions.appendChild(del);
        item.appendChild(title);
        item.appendChild(actions);
        els.conversationList.appendChild(item);
      });
  }

  function openSidebar() {
    els.sidebar.classList.add("open");
    els.scrim.hidden = false;
  }
  function closeSidebar() {
    els.sidebar.classList.remove("open");
    els.scrim.hidden = true;
  }

  /* ---------------- Messages ---------------- */

  function formatTime(at) {
    if (!at) { return ""; }
    try {
      return new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    } catch (e) { return ""; }
  }

  function copyText(text, btn) {
    function done() {
      if (!btn) { return; }
      var original = btn.textContent;
      btn.textContent = "Copied";
      setTimeout(function () { btn.textContent = original; }, 1600);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallback(); });
    } else { fallback(); }
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); done(); } catch (e) {}
      document.body.removeChild(ta);
    }
  }

  function messageElement(message, isLast) {
    var wrap = document.createElement("article");
    wrap.className = "message " + message.role;

    var meta = document.createElement("div");
    meta.className = "message-meta";
    var role = document.createElement("span");
    role.className = "message-role";
    role.textContent = message.role === "user" ? "You" : "Model";
    var time = document.createElement("span");
    time.className = "message-time";
    time.textContent = formatTime(message.at);
    meta.appendChild(role);
    meta.appendChild(time);

    var body = document.createElement("div");
    body.className = "message-body";
    body.innerHTML = Core.renderMarkdown(message.content);

    wrap.appendChild(meta);
    wrap.appendChild(body);

    if (message.role === "assistant" && message.content) {
      var actions = document.createElement("div");
      actions.className = "message-actions";
      var copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "mini-btn message-copy-btn";
      copyBtn.textContent = "Copy";
      copyBtn.setAttribute("aria-label", "Copy this reply");
      copyBtn.addEventListener("click", function () { copyText(message.content, copyBtn); });
      actions.appendChild(copyBtn);
      if (isLast) {
        var regenBtn = document.createElement("button");
        regenBtn.type = "button";
        regenBtn.className = "mini-btn message-regen-btn";
        regenBtn.textContent = "Regenerate";
        regenBtn.setAttribute("aria-label", "Regenerate this reply");
        regenBtn.addEventListener("click", regenerate);
        actions.appendChild(regenBtn);
      }
      wrap.appendChild(actions);
    }
    return wrap;
  }

  function renderMessages() {
    var conv = activeConversation();
    els.messages.innerHTML = "";
    var hasMessages = !!(conv && conv.messages.length);
    els.emptyState.style.display = hasMessages ? "none" : "";
    els.messages.style.display = hasMessages ? "" : "none";
    if (!hasMessages) { return; }
    conv.messages.forEach(function (m, i) {
      els.messages.appendChild(messageElement(m, i === conv.messages.length - 1));
    });
    scrollToBottom();
  }

  function scrollToBottom() {
    els.messages.scrollTop = els.messages.scrollHeight;
  }

  // Copy buttons inside rendered code blocks (event delegation).
  els.messages.addEventListener("click", function (event) {
    var btn = event.target.closest ? event.target.closest(".code-copy-btn") : null;
    if (!btn) { return; }
    var code = "";
    try { code = decodeURIComponent(btn.getAttribute("data-code") || ""); } catch (e) {}
    copyText(code, btn);
  });

  /* ---------------- Models / connection ---------------- */

  function setConnection(state, text) {
    els.connectionStatus.textContent = text;
    els.connectionStatus.className = "connection-status" + (state ? " " + state : "");
    els.banner.hidden = state !== "bad";
  }

  function renderModelOptions(preferred) {
    var conv = activeConversation();
    var wanted = preferred || (conv && conv.model) || els.modelSelect.value || "";
    els.modelSelect.innerHTML = "";
    if (!models.length) {
      var empty = document.createElement("option");
      empty.value = "";
      empty.textContent = "No models found";
      els.modelSelect.appendChild(empty);
      els.modelInfo.textContent = "";
      return;
    }
    models.forEach(function (model) {
      var opt = document.createElement("option");
      opt.value = model.name;
      opt.textContent = model.name;
      els.modelSelect.appendChild(opt);
    });
    var names = models.map(function (m) { return m.name; });
    els.modelSelect.value = names.indexOf(wanted) !== -1 ? wanted : names[0];
    if (conv && !conv.model) { conv.model = els.modelSelect.value; }
    renderModelInfo();
  }

  function renderModelInfo() {
    var selected = null;
    models.forEach(function (m) { if (m.name === els.modelSelect.value) { selected = m; } });
    var info = Core.modelInfoText(selected);
    els.modelInfo.textContent = selected ? (info || "") : "";
  }

  function refreshModels() {
    setConnection("", "Checking Ollama…");
    return fetch(settings.baseUrl + "/api/tags")
      .then(function (res) {
        if (!res.ok) { throw new Error("Ollama answered " + res.status); }
        return res.json();
      })
      .then(function (data) {
        models = (data && Array.isArray(data.models) ? data.models : [])
          .filter(function (m) { return m && typeof m.name === "string" && m.name; });
        renderModelOptions();
        if (models.length) {
          setConnection("ok", "Connected · " + models.length + (models.length === 1 ? " model" : " models"));
        } else {
          setConnection("bad", "Ollama is running, but no models are installed");
        }
      })
      .catch(function () {
        models = [];
        renderModelOptions();
        setConnection("bad", "Can't reach Ollama at " + settings.baseUrl);
      });
  }

  /* ---------------- Sending ---------------- */

  function setStreaming(on) {
    streaming = on;
    els.sendBtn.hidden = on;
    els.stopBtn.hidden = !on;
    els.sendBtn.disabled = on;
  }

  function send(text) {
    var content = String(text == null ? els.composerInput.value : text).trim();
    if (!content || streaming) { return; }

    var conv = ensureConversation();
    var model = els.modelSelect.value || conv.model;
    if (!model) {
      setConnection("bad", "No model selected — is Ollama running?");
      els.banner.hidden = false;
      return;
    }
    conv.model = model;

    var isFirst = conv.messages.length === 0;
    conv.messages.push({ role: "user", content: content, at: Date.now() });
    if (isFirst) { conv.title = Core.autoTitle(content); }
    conv.updatedAt = Date.now();
    els.composerInput.value = "";
    autoGrow();
    saveConversations();
    renderSidebar();
    renderMessages();
    streamReply(conv);
  }

  function regenerate() {
    if (streaming) { return; }
    var conv = activeConversation();
    if (!conv || !conv.messages.length) { return; }
    var last = conv.messages[conv.messages.length - 1];
    if (last.role !== "assistant") { return; }
    var model = els.modelSelect.value || conv.model;
    if (!model) {
      setConnection("bad", "No model selected — is Ollama running?");
      els.banner.hidden = false;
      return;
    }
    conv.model = model;
    conv.messages.pop();
    saveConversations();
    renderMessages();
    streamReply(conv);
  }

  function streamReply(conv) {
    var assistant = { role: "assistant", content: "", at: Date.now() };
    conv.messages.push(assistant);
    var el = messageElement(assistant);
    var body = el.querySelector(".message-body");
    body.innerHTML = '<span class="typing-indicator">Thinking…</span>';
    els.messages.appendChild(el);
    scrollToBottom();

    setStreaming(true);
    abortController = typeof AbortController !== "undefined" ? new AbortController() : null;

    var payload = Core.buildChatPayload(
      { model: conv.model, messages: conv.messages.slice(0, -1) },
      settings
    );

    fetch(settings.baseUrl + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: abortController ? abortController.signal : undefined
    }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (t) {
          throw new Error("Ollama answered " + res.status + (t ? ": " + t.slice(0, 200) : ""));
        });
      }
      if (!res.body || !res.body.getReader) {
        return res.text().then(function (t) {
          var parser = new Core.NdjsonParser();
          parser.push(t).concat(parser.flush()).forEach(function (obj) {
            assistant.content += Core.extractDelta(obj);
          });
        });
      }
      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      var parser = new Core.NdjsonParser();

      function pump() {
        return reader.read().then(function (result) {
          if (result.done) {
            parser.push(decoder.decode()).concat(parser.flush()).forEach(function (obj) {
              assistant.content += Core.extractDelta(obj);
            });
            return;
          }
          var chunk = decoder.decode(result.value, { stream: true });
          parser.push(chunk).forEach(function (obj) {
            assistant.content += Core.extractDelta(obj);
          });
          body.innerHTML = Core.renderMarkdown(assistant.content);
          body.classList.add("stream-cursor");
          scrollToBottom();
          return pump();
        });
      }
      return pump();
    }).then(function () {
      body.classList.remove("stream-cursor");
      if (!assistant.content) { assistant.content = "_(The model returned an empty reply.)_"; }
      body.innerHTML = Core.renderMarkdown(assistant.content);
    }).catch(function (err) {
      body.classList.remove("stream-cursor");
      if (err && err.name === "AbortError") {
        if (!assistant.content) { assistant.content = "_(Stopped.)_"; }
        body.innerHTML = Core.renderMarkdown(assistant.content);
      } else {
        assistant.content = assistant.content ||
          "I couldn't reach Ollama. Check that it's running (`ollama serve`) and see the note at the top of the page.";
        body.innerHTML = Core.renderMarkdown(assistant.content);
        body.classList.add("message-error");
        refreshModels();
      }
    }).then(function () {
      setStreaming(false);
      abortController = null;
      conv.updatedAt = Date.now();
      saveConversations();
      renderSidebar();
      if (activeId === conv.id) { renderMessages(); }
      els.composerInput.focus();
    });
  }

  /* ---------------- Composer ---------------- */

  function autoGrow() {
    els.composerInput.style.height = "auto";
    els.composerInput.style.height = Math.min(els.composerInput.scrollHeight, 180) + "px";
  }

  els.composerInput.addEventListener("input", autoGrow);
  els.composerInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  });
  els.sendBtn.addEventListener("click", function () { send(); });
  els.stopBtn.addEventListener("click", function () {
    if (abortController) { abortController.abort(); }
  });

  document.querySelectorAll(".starter-btn").forEach(function (btn) {
    btn.addEventListener("click", function () { send(btn.getAttribute("data-prompt")); });
  });

  /* ---------------- Header / sidebar / settings events ---------------- */

  els.menuBtn.addEventListener("click", openSidebar);
  els.scrim.addEventListener("click", closeSidebar);

  function newConversation() {
    var current = activeConversation();
    if (current && current.messages.length === 0) {
      closeSidebar();
      els.composerInput.focus();
      return;
    }
    var conv = Core.createConversation(els.modelSelect.value || "");
    conversations.unshift(conv);
    activeId = conv.id;
    saveConversations();
    closeSidebar();
    renderAll();
    els.composerInput.focus();
  }
  els.newChatBtn.addEventListener("click", newConversation);

  els.searchInput.addEventListener("input", renderSidebar);

  els.exportBtn.addEventListener("click", function () {
    var conv = activeConversation();
    if (!conv || !conv.messages.length) { return; }
    var blob = new Blob([Core.conversationToMarkdown(conv)], { type: "text/markdown" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = Core.exportFilename(conv);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  });

  document.addEventListener("keydown", function (event) {
    if (!(event.ctrlKey || event.metaKey)) { return; }
    if (event.key.toLowerCase() === "k") {
      event.preventDefault();
      newConversation();
    } else if (event.key === "/") {
      event.preventDefault();
      els.composerInput.focus();
    }
  });

  els.modelSelect.addEventListener("change", function () {
    var conv = activeConversation();
    if (conv) {
      conv.model = els.modelSelect.value;
      saveConversations();
    }
    renderModelInfo();
  });

  els.refreshModelsBtn.addEventListener("click", refreshModels);
  els.bannerRetryBtn.addEventListener("click", refreshModels);

  function openSettings() {
    els.settingBaseUrl.value = settings.baseUrl;
    els.settingSystemPrompt.value = settings.systemPrompt;
    els.settingTemperature.value = settings.temperature;
    els.settingsPanel.hidden = false;
    closeSidebar();
  }
  els.settingsBtn.addEventListener("click", openSettings);
  els.settingsCloseBtn.addEventListener("click", function () { els.settingsPanel.hidden = true; });
  els.settingsSaveBtn.addEventListener("click", function () {
    settings = Core.sanitizeSettings({
      baseUrl: els.settingBaseUrl.value,
      systemPrompt: els.settingSystemPrompt.value,
      temperature: els.settingTemperature.value
    });
    saveSettings();
    els.settingsPanel.hidden = true;
    refreshModels();
  });

  /* ---------------- Init ---------------- */

  function renderAll() {
    renderSidebar();
    renderModelOptions();
    renderMessages();
  }

  if (!activeConversation() && conversations.length) {
    activeId = conversations[0].id;
  }
  renderAll();
  autoGrow();
  refreshModels();
})();
