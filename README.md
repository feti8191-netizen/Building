# The Village

A small village-building game for the browser, inspired by the Digital
Civilization Space. Six founders — Mira, Tomas, Ingrid, Elias, Sana and
Jonah — have arrived at an empty green. Build them a village worth living in.

No build step, no dependencies: plain HTML, CSS and JavaScript.

## Also in this repo: Majlis

[`ollama-chat/`](ollama-chat/) contains **Majlis**, a calm, beautiful chat
interface for your local [Ollama](https://ollama.com) models — streaming
replies, conversation history, and the same ivory/olive/terracotta style.
See [`ollama-chat/README.md`](ollama-chat/README.md) to run it.

## How to play

- **Build**: choose a building from the Build menu, then click a tile on the
  village map to place it. Houses raise your population cap; farms, lumber
  camps, quarries and markets produce resources; parks and wells keep people
  happy. Lumber camps beside a forest and quarries beside a hill produce more.
- **Advance Day**: each day your buildings produce, your villagers eat
  (1 food each), and happy, well-housed villages attract newcomers. Watch the
  Chronicle — traders, storms and small oddities happen.
- **Demolish**: take a building down and recover half its materials.
- **Goal**: build the **Town Hall**, reach a **population of 20**, and hold
  **happiness at 70% or above**. Then keep playing as long as you like.

Progress saves automatically in your browser's local storage. The Reset
button starts a fresh village.

## Run it locally

Clone the repo, then either open `index.html` directly in your browser, or
serve the folder with a tiny static server:

```bash
git clone https://github.com/feti8191-netizen/Building.git
cd Building
python3 -m http.server 8000
# then open http://localhost:8000
```

Opening `index.html` as a file works too — everything is relative paths.

## Project structure

```
index.html      page structure
css/style.css   editorial ivory/olive/terracotta styling
js/game.js      game logic (testable under Node) + browser UI
```

The game logic in `js/game.js` is separate from the DOM and exports its
functions under Node, so you can experiment in a REPL:

```bash
node -e "const g=require('./js/game.js'); const s=g.createInitialState(); g.placeBuilding(s,0,0,'farm'); g.advanceDay(s,()=>0.99); console.log(s.resources)"
```

## Ideas to make it your own

- Add a building (a school? a lighthouse by the river?) in `BUILDINGS`.
- Change the terrain layout in `TERRAIN_MAP`.
- Give the founders new daily activities, or add chronicle events.
- Raise the goal in `GOAL` once 20 villagers feels too easy.
