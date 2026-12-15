# Vela Harvest ✦

Teach a drone to farm — by writing real **Vela**, the programming language
built from scratch by Sucker (feti8191-netizen):
https://github.com/feti8191-netizen/Vela

Write Vela code in the editor, press **Run**, and watch your drone plant,
water and harvest. Harvests unlock bigger fields and new crops, and every
crop teaches a new idea:

| Crop | Idea |
|---|---|
| 🌾 Wheat | commands, then `repeat` loops |
| 🥕 Carrot | conditions — `when water_here() < 0.5 { water() }` |
| 🫐 Berry | lists that remember |
| 🌻 Sunbloom | finding the maximum |
| 🍈 Moonmelon | neighbours that merge (yield = cluster²) |
| 🎋 Crystal reed | sorting by height |

Vela syntax in the game is exact Vela: `x := 5` never changes, `x <- 5`
flows, `name() ==> { }` functions, `when / unless / until / repeat`,
`stop / next`, `and / or / not`, pipes `|>`.

## Play

```bash
git clone https://github.com/feti8191-netizen/Building
cd Building
python3 -m http.server 8001
```

Open http://localhost:8001 — works offline after clone (Three.js vendored,
Blender assets embedded). Progress saves in your browser.

Drag the farm to look around, scroll to zoom. Ctrl+Enter runs your code.

Original game, art and code. Genre inspiration: programming-farming games.
