/*
 * Petal — a soft scrapbook chat studio for Ollama.
 * Vanilla JS, no build step. Talks to your local Ollama server.
 */
(function () {
  "use strict";
  var Core = window.PetalCore;

  var LS_CONVS = "petal.conversations.v1";
  var LS_SETTINGS = "petal.settings.v1";
  var LS_ACTIVE = "petal.activeId.v1";

  var els = {};
  [
    "sidebar", "sidebarClose", "scrim", "menuBtn", "newChatBtn", "searchInput",
    "convList", "statusDot", "statusTitle", "statusSub", "refreshBtn",
    "settingsBtn", "chatTitle", "modelInfo", "modelSelect", "exportBtn",
    "chatScroll", "emptyState", "offlineHelp", "promptCards", "messages",
    "composerInput", "sendBtn", "stopBtn", "hintModel",
    "settingsModal", "settingsClose", "settingsCancel", "settingsSave",
    "setBaseUrl", "setSystem", "setTemp", "tempOut", "toast"
  ].forEach(function (id) { els[id] = document.getElementById(id); });

  var settings = Core.sanitizeSettings(loadJson(LS_SETTINGS));
  var conversations = Core.parseConversations(localStorage.getItem(LS_CONVS));
  var activeId = localStorage.getItem(LS_ACTIVE) || null;
  var models = [];           // entries from /api/tags
  var online = false;
  var streaming = false;
  var abortController = null;
  var toastTimer = null;

  function loadJson(key) {
    try { return JSON.parse(localStorage.getItem(key) || "null"); }
    catch (e) { return null; }
  }
  function saveConversations() {
    localStorage.setItem(LS_CONVS, Core.serializeConversations(conversations));
    if (activeId) { localStorage.setItem(LS_ACTIVE, activeId); }
  }
  function saveSettings() {
    localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
  }
  function activeConv() {
    for (var i = 0; i < conversations.length; i++) {
      if (conversations[i].id === activeId) { return conversations[i]; }
    }
    return null;
  }
  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.hidden = true; }, 2200);
  }
  function copyText(text, doneMsg) {
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); toast(doneMsg); }
      catch (e) { toast("COPY FAILED"); }
      ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(doneMsg); }, fallback);
    } else { fallback(); }
  }

  /* ---------------- Sidebar ---------------- */

  function relativeDay(ts) {
    var d = new Date(ts), now = new Date();
    var sameDay = d.toDateString() === now.toDateString();
    if (sameDay) { return "TODAY"; }
    var yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) { return "YESTERDAY"; }
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }).toUpperCase();
  }

  function renderSidebar() {
    var query = els.searchInput.value;
    var list = Core.filterConversations(
      conversations.slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; }),
      query
    );
    els.convList.innerHTML = "";
    if (!list.length) {
      var empty = document.createElement("div");
      empty.className = "conv-empty";
      empty.textContent = conversations.length
        ? "No conversations match your search."
        : "No chats yet. Your notebook is blank — start one above.";
      els.convList.appendChild(empty);
      return;
    }
    list.forEach(function (conv) {
      var item = document.createElement("div");
      item.className = "conv-item" + (conv.id === activeId ? " active" : "");
      item.setAttribute("role", "button");
      item.setAttribute("tabindex", "0");
      item.setAttribute("aria-label", "Open conversation: " + conv.title);

      var main = document.createElement("div");
      main.className = "conv-main";
      var title = document.createElement("div");
      title.className = "conv-title";
      title.textContent = conv.title;
      var meta = document.createElement("div");
      meta.className = "conv-meta";
      meta.textContent = relativeDay(conv.updatedAt) +
        (conv.model ? " · " + conv.model.toUpperCase() : "") +
        " · " + conv.messages.length + " MSG";
      main.appendChild(title); main.appendChild(meta);

      var actions = document.createElement("div");
      actions.className = "conv-actions";
      var renameBtn = document.createElement("button");
      renameBtn.type = "button"; renameBtn.textContent = "✎";
      renameBtn.title = "Rename"; renameBtn.setAttribute("aria-label", "Rename conversation");
      renameBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        var next = window.prompt("Rename conversation", conv.title);
        if (next && next.trim()) {
          conv.title = next.trim().slice(0, 80);
          saveConversations(); renderSidebar(); renderHeader();
        }
      });
      var delBtn = document.createElement("button");
      delBtn.type = "button"; delBtn.textContent = "×";
      delBtn.title = "Delete"; delBtn.setAttribute("aria-label", "Delete conversation");
      delBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        if (!window.confirm("Delete \"" + conv.title + "\"? This cannot be undone.")) { return; }
        conversations = conversations.filter(function (c) { return c.id !== conv.id; });
        if (activeId === conv.id) {
          activeId = conversations.length ? conversations[0].id : null;
        }
        saveConversations(); renderAll();
      });
      actions.appendChild(renameBtn); actions.appendChild(delBtn);

      item.appendChild(main); item.appendChild(actions);
      item.addEventListener("click", function () { selectConversation(conv.id); });
      item.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); selectConversation(conv.id); }
      });
      els.convList.appendChild(item);
    });
  }

  function selectConversation(id) {
    if (streaming) { stopStreaming(); }
    activeId = id;
    saveConversations();
    renderAll();
    closeSidebarMobile();
  }

  function newConversation() {
    if (streaming) { stopStreaming(); }
    var current = activeConv();
    // Reuse a still-empty conversation instead of stacking blanks.
    if (current && current.messages.length === 0) {
      els.composerInput.focus();
      closeSidebarMobile();
      return;
    }
    var conv = Core.createConversation(els.modelSelect.value || "");
    conversations.unshift(conv);
    activeId = conv.id;
    saveConversations();
    renderAll();
    closeSidebarMobile();
    els.composerInput.focus();
  }

  /* ---------------- Header / models ---------------- */

  function renderHeader() {
    var conv = activeConv();
    els.chatTitle.textContent = conv ? conv.title : "New conversation";
    var modelName = conv && conv.model ? conv.model : els.modelSelect.value;
    var entry = models.filter(function (m) { return m.name === modelName; })[0];
    els.modelInfo.textContent = entry ? Core.modelInfoText(entry).toUpperCase() : "";
    els.hintModel.textContent = modelName ? "MODEL · " + modelName.toUpperCase() : "";
    if (modelName && els.modelSelect.value !== modelName &&
        models.some(function (m) { return m.name === modelName; })) {
      els.modelSelect.value = modelName;
    }
  }

  function renderModelOptions() {
    var conv = activeConv();
    var wanted = (conv && conv.model) || els.modelSelect.value;
    els.modelSelect.innerHTML = "";
    if (!models.length) {
      var opt = document.createElement("option");
      opt.value = ""; opt.textContent = online ? "No models installed" : "Ollama offline";
      els.modelSelect.appendChild(opt);
      return;
    }
    models.forEach(function (m) {
      var opt = document.createElement("option");
      opt.value = m.name; opt.textContent = m.name;
      els.modelSelect.appendChild(opt);
    });
    if (wanted && models.some(function (m) { return m.name === wanted; })) {
      els.modelSelect.value = wanted;
    }
  }

  function setStatus(state, title, sub) {
    els.statusDot.className = "status-dot" + (state ? " " + state : "");
    els.statusTitle.textContent = title;
    els.statusSub.textContent = sub;
  }

  function refreshModels() {
    setStatus("", "Checking Ollama…", settings.baseUrl.replace(/^https?:\/\//, ""));
    return fetch(settings.baseUrl + "/api/tags", { method: "GET" })
      .then(function (res) {
        if (!res.ok) { throw new Error("HTTP " + res.status); }
        return res.json();
      })
      .then(function (data) {
        models = Array.isArray(data.models) ? data.models : [];
        online = true;
        setStatus("on",
          models.length ? "Ollama connected" : "Ollama connected, no models",
          models.length + (models.length === 1 ? " model" : " models") + " · " +
            settings.baseUrl.replace(/^https?:\/\//, ""));
        els.offlineHelp.hidden = true;
        renderModelOptions(); renderHeader();
      })
      .catch(function () {
        models = []; online = false;
        setStatus("off", "Ollama offline", settings.baseUrl.replace(/^https?:\/\//, ""));
        els.offlineHelp.hidden = false;
        renderModelOptions(); renderHeader();
      });
  }

  /* ---------------- Messages ---------------- */

  function scrollToBottom() {
    els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
  }
  function nearBottom() {
    return els.chatScroll.scrollHeight - els.chatScroll.scrollTop - els.chatScroll.clientHeight < 160;
  }

  function messageElement(msg, index, conv) {
    var wrap = document.createElement("div");
    wrap.className = "msg " + msg.role;

    var role = document.createElement("div");
    role.className = "msg-role";
    role.textContent = msg.role === "user" ? "YOU" : (conv.model || "MODEL").toUpperCase();
    wrap.appendChild(role);

    var bubble = document.createElement("div");
    bubble.className = "msg-bubble";
    if (msg.role === "user") {
      bubble.textContent = msg.content;
    } else if (msg.error) {
      bubble.innerHTML = '<div class="msg-error"></div>';
      bubble.firstChild.textContent = msg.content;
    } else {
      bubble.innerHTML = Core.renderMarkdown(msg.content);
    }
    wrap.appendChild(bubble);

    if (msg.role === "assistant" && !msg.error && msg.content) {
      var actions = document.createElement("div");
      actions.className = "msg-actions";
      var copyBtn = document.createElement("button");
      copyBtn.type = "button"; copyBtn.textContent = "COPY";
      copyBtn.addEventListener("click", function () { copyText(msg.content, "REPLY COPIED"); });
      actions.appendChild(copyBtn);
      var isLast = index === conv.messages.length - 1;
      if (isLast && !streaming) {
        var regenBtn = document.createElement("button");
        regenBtn.type = "button"; regenBtn.textContent = "REGENERATE";
        regenBtn.addEventListener("click", regenerate);
        actions.appendChild(regenBtn);
      }
      wrap.appendChild(actions);
    }
    return wrap;
  }

  function renderMessages() {
    var conv = activeConv();
    var has = conv && conv.messages.length > 0;
    els.emptyState.style.display = has ? "none" : "";
    els.messages.innerHTML = "";
    if (!has) { return; }
    conv.messages.forEach(function (msg, i) {
      els.messages.appendChild(messageElement(msg, i, conv));
    });
  }

  function renderAll() {
    renderSidebar();
    renderModelOptions();
    renderHeader();
    renderMessages();
    updateSendState();
  }

  /* ---------------- Sending / streaming ---------------- */

  function updateSendState() {
    var hasText = els.composerInput.value.trim().length > 0;
    els.sendBtn.disabled = streaming || !hasText;
    els.sendBtn.hidden = streaming;
    els.stopBtn.hidden = !streaming;
  }

  function autoGrow() {
    els.composerInput.style.height = "auto";
    els.composerInput.style.height = Math.min(els.composerInput.scrollHeight, 180) + "px";
  }

  function ensureConversation() {
    var conv = activeConv();
    if (!conv) {
      conv = Core.createConversation(els.modelSelect.value || "");
      conversations.unshift(conv);
      activeId = conv.id;
    }
    if (!conv.model && els.modelSelect.value) { conv.model = els.modelSelect.value; }
    return conv;
  }

  function send() {
    var text = els.composerInput.value.trim();
    if (!text || streaming) { return; }
    var conv = ensureConversation();
    if (!conv.model) {
      toast(online ? "PULL A MODEL FIRST: OLLAMA PULL LLAMA3.2" : "OLLAMA IS OFFLINE — CHECK THE HELP CARD");
      refreshModels();
      return;
    }
    conv.model = els.modelSelect.value || conv.model;
    conv.messages.push({ role: "user", content: text, at: Date.now() });
    if (conv.messages.length === 1) { conv.title = Core.autoTitle(text); }
    conv.updatedAt = Date.now();
    els.composerInput.value = "";
    autoGrow();
    saveConversations();
    renderAll();
    scrollToBottom();
    streamReply(conv);
  }

  function regenerate() {
    var conv = activeConv();
    if (!conv || streaming) { return; }
    // Drop trailing assistant replies, then ask again.
    while (conv.messages.length &&
           conv.messages[conv.messages.length - 1].role === "assistant") {
      conv.messages.pop();
    }
    if (!conv.messages.length) { return; }
    conv.updatedAt = Date.now();
    saveConversations();
    renderAll();
    scrollToBottom();
    streamReply(conv);
  }

  function stopStreaming() {
    if (abortController) { abortController.abort(); }
  }

  function streamReply(conv) {
    streaming = true;
    updateSendState();
    abortController = ("AbortController" in window) ? new AbortController() : null;

    var assistantMsg = { role: "assistant", content: "", at: Date.now() };
    conv.messages.push(assistantMsg);
    renderMessages();

    // Live bubble we update in place while tokens arrive.
    var liveWrap = els.messages.lastElementChild;
    var liveBubble = liveWrap.querySelector(".msg-bubble");
    liveBubble.innerHTML = '<span class="typing"><span></span><span></span><span></span></span>';
    scrollToBottom();

    var payload = Core.buildChatPayload(
      { model: conv.model, messages: conv.messages.slice(0, -1) }, settings);
    var parser = new Core.NdjsonParser();
    var gotAny = false;

    function applyDelta(text) {
      if (!text) { return; }
      gotAny = true;
      assistantMsg.content += text;
      var stick = nearBottom();
      liveBubble.innerHTML = Core.renderMarkdown(assistantMsg.content);
      liveBubble.classList.add("cursor-blink");
      if (stick) { scrollToBottom(); }
    }

    function finish(errorText) {
      streaming = false;
      abortController = null;
      liveBubble.classList.remove("cursor-blink");
      if (errorText) {
        if (assistantMsg.content) {
          assistantMsg.content += "\n\n— " + errorText;
        } else {
          assistantMsg.content = errorText;
          assistantMsg.error = true;
        }
      }
      if (!assistantMsg.content) {
        conv.messages = conv.messages.filter(function (m) { return m !== assistantMsg; });
      }
      conv.updatedAt = Date.now();
      saveConversations();
      renderAll();
      scrollToBottom();
      els.composerInput.focus();
    }

    fetch(settings.baseUrl + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: abortController ? abortController.signal : undefined
    }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (body) {
          var detail = "";
          try { detail = JSON.parse(body).error || ""; } catch (e) { detail = body.slice(0, 160); }
          throw new Error("Ollama said HTTP " + res.status + (detail ? ": " + detail : "") +
            (res.status === 404 ? " — is the model pulled? Try: ollama pull " + conv.model : ""));
        });
      }
      if (!res.body || !res.body.getReader) {
        return res.text().then(function (body) {
          parser.push(body).concat(parser.flush()).forEach(function (obj) {
            applyDelta(Core.extractDelta(obj));
          });
        });
      }
      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      function pump() {
        return reader.read().then(function (result) {
          if (result.done) {
            var tail = decoder.decode();
            if (tail) {
              parser.push(tail).forEach(function (obj) { applyDelta(Core.extractDelta(obj)); });
            }
            parser.flush().forEach(function (obj) { applyDelta(Core.extractDelta(obj)); });
            return null;
          }
          var chunk = decoder.decode(result.value, { stream: true });
          parser.push(chunk).forEach(function (obj) { applyDelta(Core.extractDelta(obj)); });
          return pump();
        });
      }
      return pump();
    }).then(function () {
      finish(gotAny ? null : "The model returned an empty reply. Try regenerating.");
    }).catch(function (err) {
      if (err && err.name === "AbortError") {
        finish(assistantMsg.content ? "(stopped)" : null);
        if (!assistantMsg.content) { toast("STOPPED"); }
        return;
      }
      var offline = err instanceof TypeError;
      finish(offline
        ? "Couldn't reach Ollama at " + settings.baseUrl +
          ". Is it running? Start it with `ollama serve`. If the browser blocked the request, restart Ollama with OLLAMA_ORIGINS set to this page's origin — see the help card on a new chat."
        : String(err && err.message || err));
      if (offline) { refreshModels(); }
    });
  }

  /* ---------------- Export ---------------- */

  function exportConversation() {
    var conv = activeConv();
    if (!conv || !conv.messages.length) { toast("NOTHING TO EXPORT YET"); return; }
    var blob = new Blob([Core.conversationToMarkdown(conv)], { type: "text/markdown" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = Core.exportFilename(conv);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast("EXPORTED AS MARKDOWN");
  }

  /* ---------------- Settings ---------------- */

  function openSettings() {
    els.setBaseUrl.value = settings.baseUrl;
    els.setSystem.value = settings.systemPrompt;
    els.setTemp.value = settings.temperature;
    els.tempOut.textContent = Number(settings.temperature).toFixed(1);
    els.settingsModal.hidden = false;
    els.setBaseUrl.focus();
  }
  function closeSettings() { els.settingsModal.hidden = true; }
  function saveSettingsFromForm() {
    settings = Core.sanitizeSettings({
      baseUrl: els.setBaseUrl.value,
      systemPrompt: els.setSystem.value,
      temperature: els.setTemp.value
    });
    saveSettings();
    closeSettings();
    toast("SETTINGS SAVED");
    refreshModels();
  }

  /* ---------------- Mobile sidebar ---------------- */

  function openSidebarMobile() {
    els.sidebar.classList.add("open");
    els.scrim.hidden = false;
  }
  function closeSidebarMobile() {
    els.sidebar.classList.remove("open");
    els.scrim.hidden = true;
  }

  /* ---------------- Wire up ---------------- */

  els.newChatBtn.addEventListener("click", newConversation);
  els.searchInput.addEventListener("input", renderSidebar);
  els.refreshBtn.addEventListener("click", function () { refreshModels(); toast("RECONNECTING…"); });
  els.settingsBtn.addEventListener("click", openSettings);
  els.settingsClose.addEventListener("click", closeSettings);
  els.settingsCancel.addEventListener("click", closeSettings);
  els.settingsSave.addEventListener("click", saveSettingsFromForm);
  els.settingsModal.addEventListener("click", function (ev) {
    if (ev.target === els.settingsModal) { closeSettings(); }
  });
  els.setTemp.addEventListener("input", function () {
    els.tempOut.textContent = Number(els.setTemp.value).toFixed(1);
  });
  els.exportBtn.addEventListener("click", exportConversation);
  els.menuBtn.addEventListener("click", openSidebarMobile);
  els.sidebarClose.addEventListener("click", closeSidebarMobile);
  els.scrim.addEventListener("click", closeSidebarMobile);

  els.modelSelect.addEventListener("change", function () {
    var conv = activeConv();
    if (conv && conv.messages.length === 0) {
      conv.model = els.modelSelect.value;
      saveConversations();
    }
    renderHeader();
  });

  els.sendBtn.addEventListener("click", send);
  els.stopBtn.addEventListener("click", stopStreaming);
  els.composerInput.addEventListener("input", function () { autoGrow(); updateSendState(); });
  els.composerInput.addEventListener("keydown", function (ev) {
    if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      send();
    }
  });

  els.promptCards.addEventListener("click", function (ev) {
    var card = ev.target.closest("[data-prompt]");
    if (!card) { return; }
    els.composerInput.value = card.getAttribute("data-prompt");
    autoGrow(); updateSendState();
    els.composerInput.focus();
  });

  // Copy buttons inside rendered code blocks (event delegation).
  els.messages.addEventListener("click", function (ev) {
    var btn = ev.target.closest(".code-copy-btn");
    if (!btn) { return; }
    var code = "";
    try { code = decodeURIComponent(btn.getAttribute("data-code") || ""); } catch (e) { code = ""; }
    copyText(code, "CODE COPIED");
    btn.textContent = "Copied";
    setTimeout(function () { btn.textContent = "Copy"; }, 1600);
  });

  document.addEventListener("keydown", function (ev) {
    var mod = ev.metaKey || ev.ctrlKey;
    if (mod && ev.key.toLowerCase() === "k") {
      ev.preventDefault();
      newConversation();
    } else if (mod && ev.key === "/") {
      ev.preventDefault();
      els.composerInput.focus();
    } else if (ev.key === "Escape") {
      if (!els.settingsModal.hidden) { closeSettings(); }
      closeSidebarMobile();
    }
  });

  /* ---------------- Boot ---------------- */

  if (!activeConv() && conversations.length) { activeId = conversations[0].id; }
  renderAll();
  autoGrow();
  refreshModels();
})();
