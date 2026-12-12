"use strict";
/* The Village — a small village-building game inspired by Digital Civilization.
   Vanilla JS, no build step. Game logic is kept separate from the DOM so it
   can be unit-tested under Node (see the module.exports guard at the bottom). */

var COLS = 8;
var ROWS = 6;

/* . grass   F forest   H hill   ~ river (unbuildable) */
var TERRAIN_MAP = [
  "..F..H..",
  ".F...H..",
  "...~~...",
  "..F..~~.",
  ".H...F..",
  "...F...."
];
var TERRAIN_NAMES = { ".": "grass", "F": "forest", "H": "hill", "~": "water" };

var BUILDINGS = {
  house:      { name: "House",       glyph: "⌂", cost: { wood: 20 },                    desc: "Homes for 4 more villagers." },
  farm:       { name: "Farm",        glyph: "🌾", cost: { wood: 15 },                    desc: "+8 food each day." },
  lumber:     { name: "Lumber Camp", glyph: "🪓", cost: { wood: 10 },                    desc: "+6 wood each day (+3 beside a forest)." },
  quarry:     { name: "Quarry",      glyph: "⛏", cost: { wood: 15 },                    desc: "+5 stone each day (+3 beside a hill)." },
  market:     { name: "Market",      glyph: "⚖", cost: { wood: 20, stone: 10 },         desc: "+6 gold each day, uses 2 food." },
  park:       { name: "Park",        glyph: "🌳", cost: { wood: 10 },                    desc: "Raises happiness." },
  well:       { name: "Well",        glyph: "💧", cost: { stone: 10 },                   desc: "Clean water raises happiness." },
  townhall:   { name: "Town Hall",   glyph: "🏛", cost: { wood: 60, stone: 50, gold: 30 }, desc: "The heart of the village. Build one to win.", unique: true }
};

var FOUNDERS = [
  { name: "Mira",   trait: "the curious one",   job: "farm",    idle: "sketching the village in her notebook" },
  { name: "Tomas",  trait: "the steady builder", job: "lumber", idle: "mending tools by the green" },
  { name: "Ingrid", trait: "the careful planner", job: "market", idle: "counting stores and making lists" },
  { name: "Elias",  trait: "the quiet thinker", job: "quarry",  idle: "watching the river, thinking" },
  { name: "Sana",   trait: "the warm host",      job: "park",    idle: "sharing tea with whoever passes" },
  { name: "Jonah",  trait: "the restless explorer", job: "well", idle: "wandering the paths, asking questions" }
];

var NEWCOMER_NAMES = ["Amal", "Rashid", "Layla", "Omar", "Noura", "Khalid", "Mariam", "Yusuf", "Hessa", "Salim", "Aisha", "Tariq", "Reem", "Faris"];

var GOAL = { population: 20, happiness: 70 };

function createInitialState() {
  var tiles = [];
  for (var y = 0; y < ROWS; y++) {
    for (var x = 0; x < COLS; x++) {
      tiles.push({ x: x, y: y, terrain: TERRAIN_NAMES[TERRAIN_MAP[y][x]], building: null });
    }
  }
  return {
    day: 1,
    resources: { wood: 60, stone: 30, food: 40, gold: 20 },
    population: FOUNDERS.length,
    happiness: 60,
    tiles: tiles,
    chronicle: [{ day: 1, text: "Six founders arrive at an empty green and found the village." }],
    won: false
  };
}

function tileAt(state, x, y) {
  if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return null;
  return state.tiles[y * COLS + x];
}

function countBuildings(state, type) {
  return state.tiles.filter(function (t) { return t.building === type; }).length;
}

function housingCapacity(state) {
  return FOUNDERS.length + countBuildings(state, "house") * 4;
}

function canAfford(state, type) {
  var cost = BUILDINGS[type].cost;
  return Object.keys(cost).every(function (r) { return state.resources[r] >= cost[r]; });
}

function costText(type) {
  var cost = BUILDINGS[type].cost;
  return Object.keys(cost).map(function (r) { return cost[r] + " " + r; }).join(", ");
}

/* Returns {ok:true} or {ok:false, reason:"..."}; mutates state only on success. */
function placeBuilding(state, x, y, type) {
  var def = BUILDINGS[type];
  if (!def) return { ok: false, reason: "Unknown building." };
  var tile = tileAt(state, x, y);
  if (!tile) return { ok: false, reason: "Outside the village." };
  if (tile.terrain === "water") return { ok: false, reason: "You cannot build in the river." };
  if (tile.building) return { ok: false, reason: "That tile is already occupied." };
  if (def.unique && countBuildings(state, type) > 0) return { ok: false, reason: "The village already has a " + def.name + "." };
  if (!canAfford(state, type)) return { ok: false, reason: "Not enough resources — a " + def.name + " costs " + costText(type) + "." };
  Object.keys(def.cost).forEach(function (r) { state.resources[r] -= def.cost[r]; });
  tile.building = type;
  log(state, "A " + def.name.toLowerCase() + " is raised " + placePhrase(tile) + ".");
  updateHappiness(state);
  checkWin(state);
  return { ok: true };
}

function demolishBuilding(state, x, y) {
  var tile = tileAt(state, x, y);
  if (!tile || !tile.building) return { ok: false, reason: "Nothing to demolish there." };
  var def = BUILDINGS[tile.building];
  Object.keys(def.cost).forEach(function (r) { state.resources[r] += Math.floor(def.cost[r] / 2); });
  log(state, "The " + def.name.toLowerCase() + " " + placePhrase(tile) + " is taken down; half its materials are recovered.");
  tile.building = null;
  updateHappiness(state);
  return { ok: true };
}

function placePhrase(tile) {
  var ns = tile.y < ROWS / 2 ? "north" : "south";
  var ew = tile.x < COLS / 2 ? "west" : "east";
  return "on the " + ns + "-" + ew + " side of the village";
}

function hasNeighbourTerrain(state, tile, terrain) {
  var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  return dirs.some(function (d) {
    var n = tileAt(state, tile.x + d[0], tile.y + d[1]);
    return n && n.terrain === terrain;
  });
}

/* Daily production before food consumption. */
function dailyProduction(state) {
  var prod = { wood: 0, stone: 0, food: 0, gold: 0 };
  state.tiles.forEach(function (tile) {
    switch (tile.building) {
      case "farm":   prod.food += 8; break;
      case "lumber": prod.wood += 6 + (hasNeighbourTerrain(state, tile, "forest") ? 3 : 0); break;
      case "quarry": prod.stone += 5 + (hasNeighbourTerrain(state, tile, "hill") ? 3 : 0); break;
      case "market": prod.gold += 6; prod.food -= 2; break;
    }
  });
  return prod;
}

function computeHappiness(state, starving) {
  var h = 50;
  h += countBuildings(state, "park") * 4;
  h += countBuildings(state, "well") * 3;
  h += countBuildings(state, "market") * 2;
  if (countBuildings(state, "townhall")) h += 5;
  if (state.resources.food > state.population * 2) h += 5;      // well-fed
  if (state.population > housingCapacity(state)) h -= 15;      // overcrowded
  if (starving) h -= 20;
  return Math.max(0, Math.min(100, h));
}

function updateHappiness(state) {
  state.happiness = computeHappiness(state, false);
}

function checkWin(state) {
  if (!state.won &&
      countBuildings(state, "townhall") >= 1 &&
      state.population >= GOAL.population &&
      state.happiness >= GOAL.happiness) {
    state.won = true;
    log(state, "The village has flourished — town hall standing, " + state.population + " souls, and content. The founders' gamble paid off.");
    return true;
  }
  return false;
}

var EVENTS = [
  { text: "A travelling trader passes through and leaves 10 gold for supplies.", apply: function (s) { s.resources.gold += 10; } },
  { text: "A generous harvest — the stores gain 12 food.", apply: function (s) { s.resources.food += 12; } },
  { text: "A storm rattles the roofs; 8 wood goes to repairs.", apply: function (s) { s.resources.wood = Math.max(0, s.resources.wood - 8); } },
  { text: "Sana organises an evening gathering on the green. Spirits lift.", apply: function (s) { s.happiness = Math.min(100, s.happiness + 4); } },
  { text: "Jonah finds a cache of cut stone near the hills (+8 stone).", apply: function (s) { s.resources.stone += 8; } },
  { text: "Mira notices something odd about the bench by the river, then shrugs and gets back to work.", apply: function () {} }
];

/* Advance one day. rng is injectable for tests (defaults to Math.random). */
function advanceDay(state, rng) {
  rng = rng || Math.random;
  state.day += 1;

  var prod = dailyProduction(state);
  Object.keys(prod).forEach(function (r) { state.resources[r] += prod[r]; });

  var eaten = state.population;
  state.resources.food -= eaten;
  var starving = state.resources.food < 0;
  if (starving) {
    state.resources.food = 0;
    log(state, "The stores ran empty — the village goes hungry today.");
  }

  state.happiness = computeHappiness(state, starving);

  /* Population change */
  var capacity = housingCapacity(state);
  if (!starving && state.happiness >= 55 && state.population < capacity && state.resources.food > state.population) {
    var arrivals = state.happiness >= 75 && capacity - state.population >= 2 ? 2 : 1;
    for (var i = 0; i < arrivals; i++) {
      var name = NEWCOMER_NAMES[(state.population - FOUNDERS.length) % NEWCOMER_NAMES.length];
      state.population += 1;
      log(state, name + " arrives and settles in the village. Population " + state.population + ".");
    }
  } else if ((starving || state.happiness < 30) && state.population > FOUNDERS.length) {
    state.population -= 1;
    log(state, "Unhappy with village life, one resident packs up and leaves. Population " + state.population + ".");
  }

  /* A chance of a small event */
  if (rng() < 0.35) {
    var ev = EVENTS[Math.floor(rng() * EVENTS.length)];
    ev.apply(state);
    log(state, ev.text);
  }

  /* Keep resources sane */
  Object.keys(state.resources).forEach(function (r) {
    state.resources[r] = Math.max(0, Math.round(state.resources[r]));
  });

  checkWin(state);
  return state;
}

function log(state, text) {
  state.chronicle.unshift({ day: state.day, text: text });
  if (state.chronicle.length > 200) state.chronicle.length = 200;
}

/* What each founder is up to, based on what exists in the village. */
function villagerStatus(state, founder) {
  var mood = state.happiness >= 70 ? "content" : state.happiness >= 45 ? "steady" : "uneasy";
  var activity;
  if (countBuildings(state, founder.job) > 0) {
    activity = {
      farm: "tending the farm",
      lumber: "working at the lumber camp",
      market: "keeping the market accounts",
      quarry: "cutting stone at the quarry",
      park: "looking after the park",
      well: "drawing water and chatting at the well"
    }[founder.job];
  } else {
    activity = founder.idle;
  }
  return { name: founder.name, trait: founder.trait, activity: activity, mood: mood };
}

/* ---------------- Browser UI ---------------- */

var SAVE_KEY = "the-village-save-v1";

function initUI() {
  var state = load() || createInitialState();
  var selected = null;      // building type selected in the menu
  var demolishing = false;

  var gridEl = document.getElementById("grid");
  var menuEl = document.getElementById("build-menu");
  var hintEl = document.getElementById("build-hint");

  function load() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.tiles) || parsed.tiles.length !== COLS * ROWS) return null;
      return parsed;
    } catch (e) { return null; }
  }

  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch (e) { /* storage unavailable */ }
  }

  function render() {
    document.getElementById("res-day").textContent = state.day;
    ["wood", "stone", "food", "gold"].forEach(function (r) {
      var el = document.getElementById("res-" + r);
      el.textContent = state.resources[r];
      el.classList.toggle("low", state.resources[r] < 10);
    });
    document.getElementById("res-pop").textContent = state.population + " / " + housingCapacity(state);
    document.getElementById("res-happy").textContent = state.happiness + "%";
    document.getElementById("win-banner").hidden = !state.won;

    /* Grid */
    gridEl.innerHTML = "";
    state.tiles.forEach(function (tile) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tile terrain-" + tile.terrain + (tile.building ? " built" : "");
      btn.setAttribute("role", "gridcell");
      var glyph = tile.building ? BUILDINGS[tile.building].glyph
        : tile.terrain === "forest" ? "🌲" : tile.terrain === "hill" ? "⛰" : tile.terrain === "water" ? "≈" : "";
      var label = tile.building ? BUILDINGS[tile.building].name : tile.terrain === "grass" ? "" : tile.terrain;
      btn.innerHTML = '<span class="glyph">' + glyph + '</span><span class="t-label">' + label + "</span>";
      btn.title = tile.building ? BUILDINGS[tile.building].name : tile.terrain;
      btn.addEventListener("click", function () { onTile(tile); });
      gridEl.appendChild(btn);
    });

    /* Build menu */
    menuEl.innerHTML = "";
    Object.keys(BUILDINGS).forEach(function (type) {
      var def = BUILDINGS[type];
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "build-btn" + (selected === type ? " selected" : "");
      var alreadyBuilt = def.unique && countBuildings(state, type) > 0;
      btn.disabled = !canAfford(state, type) || alreadyBuilt;
      btn.innerHTML = '<span class="b-name">' + def.glyph + " " + def.name + '</span>' +
        '<span class="b-cost">' + (alreadyBuilt ? "built" : costText(type)) + "</span>" +
        '<span class="b-desc">' + def.desc + "</span>";
      btn.addEventListener("click", function () {
        selected = selected === type ? null : type;
        demolishing = false;
        render();
      });
      menuEl.appendChild(btn);
    });

    var demoBtn = document.getElementById("demolish-mode");
    demoBtn.classList.toggle("active", demolishing);

    hintEl.textContent = demolishing
      ? "Demolish mode: click a building to take it down and recover half its materials."
      : selected
        ? "Placing a " + BUILDINGS[selected].name + " (" + costText(selected) + ") — click a tile, or click the building again to cancel."
        : "Choose a building, then click a tile to place it. Advance the day to gather resources.";

    /* Goal */
    var goals = [
      { done: countBuildings(state, "townhall") >= 1, text: "Build the Town Hall" },
      { done: state.population >= GOAL.population, text: "Reach a population of " + GOAL.population + " (now " + state.population + ")" },
      { done: state.happiness >= GOAL.happiness, text: "Reach " + GOAL.happiness + "% happiness (now " + state.happiness + "%)" }
    ];
    document.getElementById("goal-list").innerHTML = goals.map(function (g) {
      return '<li class="' + (g.done ? "done" : "") + '">' + g.text + "</li>";
    }).join("");

    /* Villagers */
    document.getElementById("villagers").innerHTML = FOUNDERS.map(function (f) {
      var v = villagerStatus(state, f);
      return '<li><span class="v-name">' + v.name + '</span> — ' + v.trait +
        '<span class="v-status">Today: ' + v.activity + " · feeling " + v.mood + "</span></li>";
    }).join("");

    /* Chronicle */
    document.getElementById("chronicle").innerHTML = state.chronicle.slice(0, 40).map(function (entry) {
      return '<li><span class="c-day">Day ' + entry.day + "</span>" + entry.text + "</li>";
    }).join("");
  }

  function onTile(tile) {
    var result;
    if (demolishing) {
      result = demolishBuilding(state, tile.x, tile.y);
    } else if (selected) {
      result = placeBuilding(state, tile.x, tile.y, selected);
      if (result.ok && !canAfford(state, selected)) selected = null;
    } else {
      hintEl.textContent = tile.building
        ? BUILDINGS[tile.building].name + " — " + BUILDINGS[tile.building].desc
        : "Empty " + tile.terrain + ". Choose a building to place here.";
      return;
    }
    if (!result.ok) {
      hintEl.textContent = result.reason;
      return;
    }
    save();
    render();
  }

  document.getElementById("advance-day").addEventListener("click", function () {
    advanceDay(state);
    save();
    render();
  });

  document.getElementById("demolish-mode").addEventListener("click", function () {
    demolishing = !demolishing;
    selected = null;
    render();
  });

  document.getElementById("reset-game").addEventListener("click", function () {
    if (window.confirm("Start over? The village, its buildings and its chronicle will be cleared.")) {
      state = createInitialState();
      selected = null;
      demolishing = false;
      save();
      render();
    }
  });

  render();
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", initUI);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    BUILDINGS: BUILDINGS, FOUNDERS: FOUNDERS, GOAL: GOAL,
    createInitialState: createInitialState, placeBuilding: placeBuilding,
    demolishBuilding: demolishBuilding, advanceDay: advanceDay,
    dailyProduction: dailyProduction, housingCapacity: housingCapacity,
    computeHappiness: computeHappiness, canAfford: canAfford,
    countBuildings: countBuildings, villagerStatus: villagerStatus, tileAt: tileAt
  };
}
