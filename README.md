# Petal — Ollama chat studio

A soft, scrapbook-style chat app for your own [Ollama](https://ollama.com) models.
Off-white paper, bubblegum pink, mono labels, dotted journal grid — and everything
runs locally. Your conversations never leave your computer.

This app lives at the **root of the `Building` repository**: `index.html` is the
chat interface. There is no separate repo and no subfolder app.

## Run it

You need [Ollama](https://ollama.com) installed with at least one model pulled:

```bash
ollama pull llama3.2
ollama serve
```

Then clone (or update) this repo and serve the folder:

```bash
git clone https://github.com/feti8191-netizen/Building.git
cd Building
python3 -m http.server 8001
```

Already cloned before? Just update:

```bash
cd Building
git pull
python3 -m http.server 8001
```

Open <http://localhost:8001> — Petal is the main page.

## If Ollama won't connect

Browsers block pages from calling Ollama unless the origin is allowed.
Restart Ollama with this page allowed:

```bash
OLLAMA_ORIGINS="http://localhost:8001" ollama serve
```

On Windows, add `OLLAMA_ORIGINS` = `http://localhost:8001` in Environment
Variables, then restart Ollama from the tray.

Also check:

- `ollama list` shows at least one model (pull one if empty)
- The address in Petal **Settings** matches where Ollama listens
  (default `http://localhost:11434`)
- You opened the page via `http://localhost:8001`, not as a `file://` path

## Features

- Model picker from your installed Ollama models, with size/parameter info
  and a live connection status card
- Streaming replies with **Stop**, **Regenerate**, and **Copy**
- Safe Markdown rendering (headings, lists, quotes, links) and code blocks
  with one-tap copy — model output can never inject HTML
- Conversation notebook: search, rename, delete, auto-titles,
  saved in your browser's local storage
- Export any conversation as Markdown
- Settings: Ollama address, system prompt, temperature
- Keyboard: `Enter` send · `Shift+Enter` new line · `Ctrl/⌘+K` new chat ·
  `Ctrl/⌘+/` focus composer · `Esc` close dialogs
- Responsive layout with a slide-in sidebar on phones

## Project layout

```
index.html      the chat interface (repo root)
css/style.css   pink scrapbook design system
js/core.js      pure logic: markdown, NDJSON streaming parser, settings
js/app.js       UI wiring and Ollama API calls
```

No build step, no dependencies. Vanilla HTML/CSS/JS.
