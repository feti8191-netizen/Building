# Dune & Tide

A colorful low-poly island adventure platformer in the browser.
Find the **3 Sun Keys** (ruins platforming, crab-guarded beach, golem islet
across the moving platforms), open the **Sun Gate**, and light the lighthouse
beacon.

## Play

Clone (or update) the repo, then serve the folder over HTTP
(ES modules + asset fetch need it — opening the file directly won't work):

```sh
git clone https://github.com/feti8191-netizen/Building.git
cd Building
# already cloned? update instead with: git pull
python3 -m http.server 8001
# open http://localhost:8001
```

## Controls

- **WASD / arrows** — run (camera-relative) · **Shift** — sprint
- **Space** — jump (coyote time + input buffer; stomp enemies from above)
- **Drag** — orbit camera · **Wheel** — zoom
- **P / Esc** — pause · **M** — mute
- Touch: left joystick, Jump button, drag right half to orbit

## Tech

- Three.js r160, vendored in `js/vendor/` (ES modules + importmap).
- Blender GLB props ship as base64 text in `assets/<name>.glb.b64`;
  the game decodes them to an `ArrayBuffer` and parses with `GLTFLoader`.
  Any missing/broken asset falls back to a procedural placeholder
  (console warning), so the game never breaks.
- Static geometry is merged by material per asset (named moving parts —
  hero limbs, gate doors, chest lid, torch flames — stay separate).
- Terrain is an analytic height function shared by mesh + physics.
- Music and SFX are generated live with WebAudio — no audio files.
- Test hooks: `window.__game` (`snapshot()`, `teleport(x,z)`, `giveKey()`,
  `openGate()`, `win()`, `hurt()`, `assets`, `state`, `player`, `enemies`).
