# Lantern Majlis 🏮

A tiny, cozy browser game set in a miniature majlis diorama at dusk.
You are the keeper of light: gather the **12 golden dates**, touch all
**5 lanterns** to light them, and finish before night fully arrives (2 minutes).

The 3D props — sofa, dallah, palm, rug, cushions, hanging and floor lanterns —
were modelled in **Blender** by Muse and exported as GLB assets in `assets/` (base64-encoded `.glb.b64` so the repo stays text-only; the game decodes them at load).
Sound is generated live with WebAudio; there are no audio files.

## How to play

- **W A S D** or **arrow keys** — wander around the majlis
- **Shift** — hurry (sparkle trail included)
- **Touch joystick** on phones/tablets
- Quick pickups in a row build a **combo multiplier**
- Score: date = 100 × combo, lantern = 250 × combo, plus a time bonus for finishing early

## Run it

```bash
git clone https://github.com/feti8191-netizen/Building.git
cd Building
python3 -m http.server 8001
```

Then open <http://localhost:8001> in your browser.

> Everything is in this repo — Three.js is vendored in `js/vendor/`,
> so the game works offline once cloned. (Serve it over http as above;
> opening `index.html` as a file won't load the 3D models.)

## What's inside

- `index.html` — page + HUD + cards
- `css/style.css` — ivory / olive / terracotta editorial UI
- `js/game.js` — Three.js scene, movement, collisions, combo, timer, WebAudio chimes
- `assets/majlis-set.glb.b64` — the diorama (walls, arches, sofa, table, dallah, palm, rug…)
- `assets/lantern.glb.b64` — hanging lantern prop
- `assets/floor-lantern.glb.b64` — floor lantern prop
