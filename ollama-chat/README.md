# Majlis — a chat UI for your Ollama models

**Majlis** (a gathering place) is a calm, beautiful chat interface for the
[Ollama](https://ollama.com) models running on your own computer — like the
big chatbot apps, but private, local, and in a warm ivory / olive /
terracotta editorial style.

No build step, no dependencies, no CDN: plain HTML, CSS and JavaScript.
Your conversations never leave your browser and your computer.

## Features

- **Model picker** — lists the models you actually have installed
  (`GET /api/tags`), refreshable any time; each conversation remembers
  which model it used.
- **Streaming replies** — tokens render as they arrive from
  `POST /api/chat`, with a working **Stop** button.
- **Conversations** — sidebar history with new / rename / delete,
  auto-titles from your first message, saved in `localStorage`.
- **Markdown** — headings, lists, quotes, links, inline code, and fenced
  code blocks with a **Copy** button. Model output is always escaped, so
  raw HTML from a model is shown as text, never executed.
- **Settings** — Ollama address, system prompt, and temperature, all
  persisted in your browser.
- **Friendly offline state** — if Ollama isn't reachable, Majlis explains
  exactly how to start it and fix browser access (see below).
- Enter to send, Shift+Enter for a new line, auto-growing composer,
  starter prompts, and a sidebar that collapses on mobile.

## Run it

First make sure Ollama is installed and has a model:

```bash
# install from https://ollama.com, then:
ollama pull llama3.1        # or any model you like
ollama serve                # if the Ollama app isn't already running
```

Then clone this repo and open the app:

```bash
git clone https://github.com/feti8191-netizen/Building.git
cd Building/ollama-chat
python3 -m http.server 8000
# then open http://localhost:8000
```

Opening `ollama-chat/index.html` directly in your browser works too —
everything is relative paths. If port 8000 is busy, use another port
(`python3 -m http.server 8001`, then open `http://localhost:8001`).

By default Majlis talks to Ollama at `http://localhost:11434`. If your
Ollama runs somewhere else, change the address in **Settings**.

## Troubleshooting: browser can't reach Ollama

Browsers restrict which web pages may talk to a local service (CORS).
If Majlis says Ollama isn't reachable even though `ollama serve` is
running, allow browser access and restart Ollama:

```bash
OLLAMA_ORIGINS="*" ollama serve
```

That allows any web page to reach your Ollama, which is fine on your own
machine for trying things out, but scoping it is better. For example, if
you serve Majlis at `http://localhost:8000`:

```bash
OLLAMA_ORIGINS="http://localhost:8000,http://127.0.0.1:8000" ollama serve
```

On macOS, if you use the Ollama app instead of `ollama serve`, set the
variable for the app and restart it:

```bash
launchctl setenv OLLAMA_ORIGINS "*"
# then quit and reopen the Ollama app
```

Other things to check:

- `curl http://localhost:11434/api/tags` should list your models. If it
  doesn't, Ollama isn't running or has no models (`ollama pull llama3.1`).
- If you opened Majlis from an `https://` page, the browser may block
  calls to `http://localhost`. Serve it locally or open the file instead.
- The first reply from a model can take a while — Ollama loads the model
  into memory before it starts answering.

## Project structure

```
index.html      page structure
css/style.css   editorial ivory/olive/terracotta styling
js/core.js      pure logic: markdown, NDJSON parsing, conversations (testable under Node)
js/app.js       browser UI: streaming chat, sidebar, settings
```

The logic in `js/core.js` has no DOM access and exports under Node, so
you can experiment in a REPL:

```bash
node -e "const c=require('./js/core.js'); console.log(c.renderMarkdown('Hello **world**'))"
```

## Ideas to make it your own

- Add a dark "evening majlis" theme in `css/style.css`.
- Add image upload for vision models (Ollama accepts base64 images in
  `/api/chat` messages).
- Export a conversation as Markdown from the sidebar.
- Pin favourite conversations, or search across history.
