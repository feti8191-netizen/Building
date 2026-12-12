# Majlis

A calm, beautiful chat interface for the [Ollama](https://ollama.com) models
running on your own computer — warm ivory paper, charcoal type, olive and
terracotta accents, editorial serif headings.

No build step, no accounts, no tracking. Plain HTML, CSS, and JavaScript that
talks only to your local Ollama. Conversations are saved in your browser.

## Run it

```bash
git clone https://github.com/feti8191-netizen/Majlis.git
cd Majlis
python3 -m http.server 8001
```

Then open **http://localhost:8001** — the chat is the main page.

(Opening `index.html` directly in a browser also works, but serving it as
above is the reliable way.)

## Set up Ollama

1. Install Ollama from [ollama.com](https://ollama.com).
2. Pull a model, for example:

   ```bash
   ollama pull llama3.1
   ```

3. Make sure Ollama is running:

   ```bash
   ollama serve
   ```

Majlis checks `http://localhost:11434` by default, lists your installed
models in the picker at the top, and streams replies as they are generated.

## If Majlis can't reach Ollama

The app shows a help banner, but the usual fixes are:

- **Ollama isn't running** — start it with `ollama serve`.
- **No models installed** — pull one, e.g. `ollama pull llama3.1`, then hit
  **Refresh** next to the model picker.
- **Browser blocked (CORS)** — restart Ollama allowing web pages to talk to it:

  ```bash
  OLLAMA_ORIGINS="*" ollama serve
  ```

  `"*"` allows any website to reach your Ollama while it runs. To scope it to
  just this app, use the address you serve Majlis from instead, for example:

  ```bash
  OLLAMA_ORIGINS="http://localhost:8001" ollama serve
  ```

- **Ollama is on another address or port** — change it in **Settings** inside
  the app. The default is `http://localhost:11434`.

## Features

- Model picker populated from Ollama's `/api/tags`, switchable per conversation
- Streaming replies via `/api/chat`, with a Stop button
- Sidebar conversation history: new, rename, delete — saved in `localStorage`
- Markdown rendering with code blocks and a Copy button; model output is
  always escaped, so raw HTML in a reply can never run in the page
- Settings: Ollama address, system prompt, temperature
- Enter to send, Shift+Enter for a new line; responsive with a collapsing
  sidebar on mobile

## Project structure

```
index.html      The chat interface (the main page)
css/style.css   All styling
js/core.js      Pure logic: markdown, NDJSON parsing, storage, payloads
js/app.js       Browser UI and Ollama communication
```

## Extending it

`js/core.js` has no DOM access and can be loaded under Node for testing.
`js/app.js` owns all rendering and network calls. Everything is vanilla —
edit a file, refresh the page.
