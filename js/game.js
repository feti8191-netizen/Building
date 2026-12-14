// Dune & Tide — a tiny low-poly island adventure.
// Three.js r160 (vendored, ES modules + importmap, same as Lantern Majlis).
// Blender GLB assets arrive as base64 text in assets/<name>.glb.b64 and are
// decoded -> ArrayBuffer -> GLTFLoader.parse. Any asset that is missing or
// fails to parse falls back to a procedural placeholder so the game never breaks.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dist2d = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
// deterministic RNG so the island decor is the same every visit
let _seed = 1234567;
const rand = () => { _seed = (_seed * 16807) % 2147483647; return (_seed - 1) / 2147483646; };
const randRange = (a, b) => a + rand() * (b - a);

/* ============================== world layout ============================== */
const SPAWN = { x: 0, z: 25 };
const LIGHTHOUSE = { x: -19, z: -19 };
const GATE = { x: -12.3, z: -12.3 };
const RUINS = { x: 19, z: -15 };
const ISLET = { x: -45, z: 0 };
const WATER_Y = -0.35;

// Analytic terrain height — the mesh is built from exactly this function,
// so physics and visuals always agree.
function bump(x, z, cx, cz, r, amp) {
  const d2 = (x - cx) * (x - cx) + (z - cz) * (z - cz);
  const t = 1 - d2 / (r * r);
  return t > 0 ? amp * t : 0;
}
function terrainH(x, z) {
  let h = -1.5;
  h += bump(x, z, 0, 0, 38, 3.4);              // main island
  h += bump(x, z, LIGHTHOUSE.x, LIGHTHOUSE.z, 16, 2.4); // lighthouse hill
  h += bump(x, z, RUINS.x, RUINS.z, 15, 1.7);  // ruins plateau
  h += bump(x, z, -13, 11, 16, 1.3);           // grass hill (south-west)
  h += bump(x, z, ISLET.x, ISLET.z, 9, 2.8);   // golem islet
  h += bump(x, z, 30, -26, 7, 2.0);            // tiny north-east islet (decor)
  const land = clamp((h + 0.4) / 1.6, 0, 1);
  h += 0.1 * Math.sin(x * 0.32) * Math.cos(z * 0.27) * land; // gentle undulation
  return h;
}

/* ============================== renderer / scene ============================== */
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xcfe9e4, 70, 165);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 400);
camera.position.set(0, 16, 42);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// sky dome gradient
{
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x5db9d6) },
      mid: { value: new THREE.Color(0xa8ddda) },
      bot: { value: new THREE.Color(0xfdf0d2) },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 bot;
      void main(){ float t = normalize(vP).y;
        vec3 c = t > 0.18 ? mix(mid, top, smoothstep(0.18, 0.75, t))
                          : mix(bot, mid, smoothstep(-0.12, 0.18, t));
        gl_FragColor = vec4(c, 1.0); }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(220, 24, 16), skyMat));
  // sun disc
  const sun = new THREE.Mesh(new THREE.CircleGeometry(9, 32),
    new THREE.MeshBasicMaterial({ color: 0xfff3c4, fog: false }));
  sun.position.set(90, 78, -150); sun.lookAt(0, 0, 0); scene.add(sun);
}

const hemi = new THREE.HemisphereLight(0xbfe6f2, 0xe8d9ae, 0.95);
scene.add(hemi);
const sunLight = new THREE.DirectionalLight(0xfff1d6, 2.4);
sunLight.position.set(38, 52, -30);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.left = -58; sunLight.shadow.camera.right = 58;
sunLight.shadow.camera.top = 58; sunLight.shadow.camera.bottom = -58;
sunLight.shadow.camera.near = 5; sunLight.shadow.camera.far = 150;
sunLight.shadow.bias = -0.0006;
scene.add(sunLight);

/* ============================== audio (all generated) ============================== */
const AudioSys = {
  ctx: null, master: null, muted: false, padTimer: null, arpTimer: null, chordIdx: 0,
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp); comp.connect(this.ctx.destination);
    this.startMusic();
  },
  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.85;
    return this.muted;
  },
  tone(freq, dur, { type = 'sine', vol = 0.2, slideTo = null, delay = 0 } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  },
  noise(dur, { vol = 0.25, freq = 800, delay = 0 } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t);
  },
  startMusic() {
    // sunny pad progression: C – G – Am – F, soft arpeggio on top
    const chords = [
      [261.6, 329.6, 392.0], [246.9, 293.7, 392.0],
      [220.0, 261.6, 329.6], [174.6, 220.0, 349.2],
    ];
    const penta = [523.3, 587.3, 659.3, 784.0, 880.0, 1046.5];
    const playChord = () => {
      if (!this.ctx) return;
      const ch = chords[this.chordIdx % chords.length]; this.chordIdx++;
      for (const f of ch) {
        const t = this.ctx.currentTime;
        const o = this.ctx.createOscillator(), o2 = this.ctx.createOscillator();
        const g = this.ctx.createGain(), flt = this.ctx.createBiquadFilter();
        o.type = 'triangle'; o.frequency.value = f;
        o2.type = 'sine'; o2.frequency.value = f * 2; o2.detune.value = 4;
        flt.type = 'lowpass'; flt.frequency.value = 900;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.045, t + 1.2);
        g.gain.linearRampToValueAtTime(0.0001, t + 4.6);
        o.connect(flt); o2.connect(flt); flt.connect(g); g.connect(this.master);
        o.start(t); o2.start(t); o.stop(t + 4.7); o2.stop(t + 4.7);
      }
      this.tone(ch[0] / 2, 4.4, { type: 'sine', vol: 0.06 });
    };
    playChord();
    this.padTimer = setInterval(playChord, 4400);
    this.arpTimer = setInterval(() => {
      if (Math.random() < 0.72)
        this.tone(penta[Math.floor(Math.random() * penta.length)], 0.9,
          { type: 'sine', vol: 0.035 });
    }, 620);
  },
  sfx(name) {
    if (!this.ctx) return;
    switch (name) {
      case 'jump': this.tone(320, 0.22, { type: 'sine', vol: 0.16, slideTo: 640 }); break;
      case 'coin': this.tone(988, 0.12, { vol: 0.14 }); this.tone(1319, 0.28, { vol: 0.14, delay: 0.07 }); break;
      case 'key': [659, 784, 988, 1319].forEach((f, i) => this.tone(f, 0.5, { vol: 0.16, delay: i * 0.11 })); break;
      case 'hurt': this.tone(300, 0.3, { type: 'sawtooth', vol: 0.13, slideTo: 110 }); break;
      case 'stomp': this.tone(220, 0.2, { type: 'square', vol: 0.16, slideTo: 60 }); this.noise(0.15, { vol: 0.12, freq: 500 }); break;
      case 'splash': this.noise(0.55, { vol: 0.3, freq: 1100 }); this.tone(500, 0.4, { vol: 0.08, slideTo: 160 }); break;
      case 'checkpoint': this.tone(784, 0.4, { vol: 0.13 }); this.tone(1175, 0.6, { vol: 0.13, delay: 0.12 }); break;
      case 'chest': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.45, { type: 'triangle', vol: 0.17, delay: i * 0.09 })); break;
      case 'gate': this.noise(1.6, { vol: 0.22, freq: 220 }); [196, 262, 392].forEach(f => this.tone(f, 1.8, { type: 'triangle', vol: 0.12 })); break;
      case 'heart': this.tone(659, 0.3, { vol: 0.14 }); this.tone(880, 0.45, { vol: 0.14, delay: 0.1 }); break;
      case 'win': [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) =>
        this.tone(f, 0.7, { type: 'triangle', vol: 0.18, delay: i * 0.16 })); break;
      case 'lose': [392, 330, 262, 196].forEach((f, i) =>
        this.tone(f, 0.6, { type: 'triangle', vol: 0.15, delay: i * 0.22 })); break;
    }
  },
};

/* ============================== materials & placeholder builders ============================== */
const MAT = {};
function mat(name, color, opts = {}) {
  if (!MAT[name]) MAT[name] = new THREE.MeshStandardMaterial(
    { color, roughness: 0.85, metalness: 0.0, flatShading: true, ...opts });
  return MAT[name];
}
function M(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, s = 10) => new THREE.CylinderGeometry(rt, rb, h, s);
const sph = (r, w = 12, h = 9) => new THREE.SphereGeometry(r, w, h);
const cone = (r, h, s = 10) => new THREE.ConeGeometry(r, h, s);

// Each builder returns a Group, origin at ground centre, facing +Z.
const PLACEHOLDERS = {
  hero() {
    const g = new THREE.Group();
    const skin = mat('skin', 0xf2b98a), tunic = mat('coral', 0xef7d63),
      pants = mat('olive', 0x6b7c4a), straw = mat('straw', 0xe9c46a);
    for (const s of [-1, 1]) {
      const leg = new THREE.Group(); leg.position.set(0.11 * s, 0.48, 0);
      leg.add(M(box(0.15, 0.44, 0.17), pants, 0, -0.22, 0));
      leg.add(M(box(0.16, 0.08, 0.24), mat('terra', 0xc96f4a), 0, -0.44, 0.03));
      leg.name = s < 0 ? 'legL' : 'legR'; g.add(leg);
      const arm = new THREE.Group(); arm.position.set(0.31 * s, 0.88, 0);
      arm.add(M(box(0.12, 0.42, 0.13), tunic, 0, -0.2, 0));
      arm.add(M(sph(0.075), skin, 0, -0.44, 0));
      arm.name = s < 0 ? 'armL' : 'armR'; g.add(arm);
    }
    g.add(M(new THREE.CapsuleGeometry(0.27, 0.3, 4, 10), tunic, 0, 0.72, 0));
    g.add(M(cyl(0.28, 0.29, 0.09, 12), mat('belt', 0x8a5a3b), 0, 0.55, 0));
    g.add(M(sph(0.2, 14, 11), skin, 0, 1.08, 0));
    g.add(M(sph(0.035, 8, 6), mat('ink', 0x2e2a22), -0.07, 1.1, 0.18));
    g.add(M(sph(0.035, 8, 6), mat('ink', 0x2e2a22), 0.07, 1.1, 0.18));
    const hat = M(cone(0.34, 0.2, 12), straw, 0, 1.26, 0); hat.rotation.z = 0.08; g.add(hat);
    return g;
  },
  palm() {
    const g = new THREE.Group();
    const trunk = mat('trunk', 0x9a6b4a), leaf = mat('leaf', 0x4e9a51);
    let x = 0, y = 0;
    for (let i = 0; i < 5; i++) {
      const seg = M(cyl(0.13 - i * 0.012, 0.16 - i * 0.012, 0.85, 7), trunk, x, y + 0.42, 0);
      seg.rotation.z = -0.16; g.add(seg); x += 0.14; y += 0.8;
    }
    for (let i = 0; i < 7; i++) {
      const frond = M(cone(0.32, 2.1, 5), leaf, x, y + 0.25, 0);
      frond.scale.set(1, 1, 0.28);
      const pivot = new THREE.Group(); pivot.position.set(x, y + 0.15, 0);
      frond.position.set(0, 0, 0.95); frond.rotation.x = Math.PI / 2 + 0.55;
      pivot.rotation.y = (i / 7) * Math.PI * 2; pivot.add(frond); g.add(pivot);
    }
    g.add(M(sph(0.14, 8, 7), mat('coconut', 0x7a4a2b), x - 0.15, y - 0.05, 0.12));
    g.add(M(sph(0.14, 8, 7), mat('coconut', 0x7a4a2b), x + 0.16, y - 0.08, -0.1));
    return g;
  },
  rock() {
    const g = new THREE.Group();
    const r = M(new THREE.DodecahedronGeometry(0.65, 0), mat('rock', 0x9b958a), 0, 0.42, 0);
    r.scale.set(1.15, 0.8, 0.95); r.rotation.set(0.4, 0.7, 0.2); g.add(r);
    const r2 = M(new THREE.DodecahedronGeometry(0.36, 0), mat('rock2', 0x8a8478), 0.55, 0.22, 0.3);
    r2.rotation.set(1, 0.2, 0.5); g.add(r2);
    return g;
  },
  pillar() {
    const g = new THREE.Group(), stone = mat('stone', 0xd8cdb4);
    g.add(M(box(0.85, 0.22, 0.85), stone, 0, 0.11, 0));
    g.add(M(cyl(0.3, 0.36, 2.4, 10), stone, 0, 1.42, 0));
    g.add(M(box(0.85, 0.24, 0.85), stone, 0, 2.74, 0));
    g.add(M(cyl(0.38, 0.38, 0.14, 10), mat('terra', 0xc96f4a), 0, 2.55, 0));
    return g;
  },
  arch() {
    const g = new THREE.Group(), stone = mat('stone', 0xd8cdb4);
    for (const s of [-1, 1]) {
      g.add(M(box(0.55, 2.9, 0.55), stone, 1.35 * s, 1.45, 0));
      g.add(M(box(0.8, 0.3, 0.8), stone, 1.35 * s, 0.15, 0));
    }
    const top = M(new THREE.TorusGeometry(1.35, 0.3, 8, 14, Math.PI), stone, 0, 2.9, 0);
    g.add(top);
    g.add(M(box(0.5, 0.7, 0.6), mat('terra', 0xc96f4a), 0, 4.25, 0));
    return g;
  },
  chest() {
    const g = new THREE.Group();
    g.add(M(box(0.95, 0.5, 0.62), mat('wood', 0x8a5a3b), 0, 0.25, 0));
    const lid = new THREE.Group(); lid.position.set(0, 0.5, -0.31); lid.name = 'lid';
    lid.add(M(box(0.98, 0.3, 0.64), mat('wood2', 0xa06a42), 0, 0.13, 0.31));
    lid.add(M(box(0.16, 0.34, 0.66), mat('gold', 0xe9a13b, { metalness: 0.55, roughness: 0.35 }), 0, 0.12, 0.31));
    g.add(lid);
    g.add(M(box(0.18, 0.24, 0.08), mat('gold', 0xe9a13b, { metalness: 0.55, roughness: 0.35 }), 0, 0.42, 0.33));
    return g;
  },
  key() {
    const g = new THREE.Group();
    const gold = mat('gold', 0xe9a13b, { metalness: 0.6, roughness: 0.3, emissive: 0x7a4a00, emissiveIntensity: 0.35 });
    const ring = M(new THREE.TorusGeometry(0.2, 0.06, 8, 18), gold, 0, 0.48, 0); g.add(ring);
    g.add(M(cyl(0.05, 0.05, 0.42, 8), gold, 0, 0.12, 0));
    g.add(M(box(0.16, 0.07, 0.07), gold, 0.09, 0.02, 0));
    g.add(M(box(0.13, 0.07, 0.07), gold, 0.075, -0.12, 0));
    const gem = M(new THREE.OctahedronGeometry(0.1), mat('gem', 0xef7d63, { emissive: 0xa8321f, emissiveIntensity: 0.7 }), 0, 0.48, 0);
    g.add(gem);
    return g;
  },
  gate() {
    const g = new THREE.Group(), stone = mat('stone', 0xd8cdb4);
    for (const s of [-1, 1]) {
      g.add(M(box(0.7, 4.0, 0.7), stone, 1.85 * s, 2.0, 0));
      g.add(M(cone(0.62, 0.8, 4), mat('terra', 0xc96f4a), 1.85 * s, 4.4, 0));
      const door = new THREE.Group(); door.position.set(1.5 * s, 0, 0);
      door.name = s < 0 ? 'doorL' : 'doorR';
      const panel = M(box(1.5, 3.1, 0.16), mat('olive', 0x6b7c4a), -0.75 * s, 1.55, 0);
      door.add(panel);
      for (let i = 0; i < 3; i++)
        door.add(M(box(1.5, 0.14, 0.2), mat('gold', 0xe9a13b, { metalness: 0.5, roughness: 0.4 }), -0.75 * s, 0.6 + i * 1.05, 0));
      const sunDisc = M(cyl(0.34, 0.34, 0.1, 16), mat('gold', 0xe9a13b, { metalness: 0.5, roughness: 0.4 }), -0.75 * s, 2.45, 0.12);
      sunDisc.rotation.x = Math.PI / 2; door.add(sunDisc);
      g.add(door);
    }
    g.add(M(box(4.4, 0.55, 0.8), stone, 0, 3.95, 0));
    const crest = M(new THREE.OctahedronGeometry(0.42),
      mat('gem', 0xef7d63, { emissive: 0xa8321f, emissiveIntensity: 0.6 }), 0, 4.55, 0);
    g.add(crest);
    return g;
  },
  lighthouse() {
    const g = new THREE.Group();
    const white = mat('white', 0xf7f1e3), coral = mat('coral', 0xef7d63);
    g.add(M(cyl(1.7, 2.0, 0.7, 14), mat('stone', 0xd8cdb4), 0, 0.35, 0));
    const bands = [white, coral, white, coral, white];
    let y = 0.7;
    bands.forEach((b, i) => {
      const h = 1.15, rB = 1.35 - i * 0.11, rT = 1.35 - (i + 1) * 0.11;
      g.add(M(cyl(rT, rB, h, 14), b, 0, y + h / 2, 0)); y += h;
    });
    g.add(M(cyl(1.05, 1.05, 0.22, 14), mat('ink', 0x2e2a22), 0, y + 0.11, 0));
    const lamp = M(cyl(0.62, 0.62, 0.85, 10),
      mat('lamp', 0xffd97a, { emissive: 0xffb93b, emissiveIntensity: 1.6 }), 0, y + 0.65, 0);
    lamp.name = 'beaconLamp'; g.add(lamp);
    g.add(M(cone(0.95, 0.85, 12), mat('terra', 0xc96f4a), 0, y + 1.5, 0));
    g.add(M(box(0.62, 1.15, 0.12), mat('olive', 0x6b7c4a), 0, 1.25, 1.32));
    return g;
  },
  crab() {
    const g = new THREE.Group(), shell = mat('crab', 0xe4573d), dark = mat('crabD', 0xc23e28);
    const body = M(sph(0.42, 12, 9), shell, 0, 0.34, 0); body.scale.set(1.25, 0.62, 0.95); g.add(body);
    for (const s of [-1, 1]) {
      const claw = M(sph(0.2, 10, 8), dark, 0.52 * s, 0.34, 0.42);
      claw.scale.set(1, 0.85, 1.25); claw.name = s < 0 ? 'clawL' : 'clawR'; g.add(claw);
      g.add(M(cyl(0.035, 0.035, 0.3, 6), dark, 0.14 * s, 0.62, 0.3));
      g.add(M(sph(0.075, 8, 7), mat('white', 0xf7f1e3), 0.14 * s, 0.8, 0.32));
      g.add(M(sph(0.04, 8, 6), mat('ink', 0x2e2a22), 0.14 * s, 0.82, 0.38));
      for (let i = 0; i < 3; i++) {
        const leg = M(cyl(0.035, 0.02, 0.55, 6), dark, 0.52 * s, 0.18, -0.22 + i * 0.22);
        leg.rotation.z = 1.05 * s; g.add(leg);
      }
    }
    return g;
  },
  golem() {
    const g = new THREE.Group(), stone = mat('golem', 0x8f8a7c), moss = mat('moss', 0x6b7c4a);
    for (const s of [-1, 1]) {
      g.add(M(box(0.42, 0.75, 0.48), stone, 0.34 * s, 0.38, 0));
      const arm = new THREE.Group(); arm.position.set(0.78 * s, 1.62, 0);
      arm.name = s < 0 ? 'armL' : 'armR';
      arm.add(M(box(0.4, 1.05, 0.44), stone, 0.08 * s, -0.5, 0));
      arm.add(M(box(0.48, 0.4, 0.5), mat('golemD', 0x767165), 0.1 * s, -1.12, 0));
      g.add(arm);
    }
    const torso = M(box(1.25, 1.0, 0.85), stone, 0, 1.25, 0); torso.rotation.y = 0.05; g.add(torso);
    g.add(M(box(0.9, 0.22, 0.7), moss, 0, 1.82, 0));
    g.add(M(box(0.58, 0.52, 0.55), stone, 0, 2.12, 0));
    const eye = mat('eye', 0xffc94d, { emissive: 0xff9d00, emissiveIntensity: 1.4 });
    g.add(M(sph(0.07, 8, 6), eye, -0.14, 2.18, 0.29));
    g.add(M(sph(0.07, 8, 6), eye, 0.14, 2.18, 0.29));
    const core = M(new THREE.OctahedronGeometry(0.2),
      mat('gem', 0xef7d63, { emissive: 0xa8321f, emissiveIntensity: 0.9 }), 0, 1.3, 0.46);
    g.add(core);
    return g;
  },
  crystal() {
    const g = new THREE.Group();
    const cm = mat('crystal', 0x7fd4d9, { emissive: 0x1f8a8c, emissiveIntensity: 0.55, roughness: 0.25 });
    const main = M(new THREE.OctahedronGeometry(0.42), cm, 0, 0.62, 0);
    main.scale.set(0.7, 1.6, 0.7); main.rotation.z = 0.12; g.add(main);
    const side = M(new THREE.OctahedronGeometry(0.28), cm, 0.34, 0.4, 0.15);
    side.scale.set(0.7, 1.5, 0.7); side.rotation.z = -0.4; g.add(side);
    g.add(M(new THREE.DodecahedronGeometry(0.34, 0), mat('rock', 0x9b958a), 0, 0.16, 0));
    return g;
  },
  boat() {
    const g = new THREE.Group(), wood = mat('wood', 0x8a5a3b);
    const hull = M(box(1.5, 0.65, 3.6), wood, 0, 0.45, 0); hull.scale.set(1, 1, 1); g.add(hull);
    const bow = M(cone(0.75, 1.3, 4), wood, 0, 0.45, 2.3);
    bow.rotation.x = Math.PI / 2; bow.rotation.y = Math.PI / 4; bow.scale.set(1, 1, 0.55); g.add(bow);
    g.add(M(box(1.66, 0.14, 3.7), mat('terra', 0xc96f4a), 0, 0.82, 0));
    g.add(M(cyl(0.06, 0.07, 2.6, 8), mat('trunk', 0x9a6b4a), 0, 2.0, 0.2));
    const sailShape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0, 2.0), new THREE.Vector2(1.25, 0.25)]);
    const sail = M(new THREE.ShapeGeometry(sailShape),
      mat('sail', 0xf7f1e3, { side: THREE.DoubleSide }), 0.05, 1.05, 0.2);
    sail.rotation.y = Math.PI / 2; g.add(sail);
    return g;
  },
  bridge() {
    const g = new THREE.Group(), wood = mat('wood', 0x8a5a3b);
    for (let i = 0; i < 9; i++)
      g.add(M(box(0.52, 0.1, 1.9), i % 2 ? wood : mat('wood2', 0xa06a42), -2.2 + i * 0.55, 0.55 + Math.sin(i / 8 * Math.PI) * 0.22, 0));
    for (const s of [-1, 1]) {
      for (let i = 0; i < 5; i++)
        g.add(M(cyl(0.05, 0.05, 0.75, 6), wood, -2.2 + i * 1.1, 0.95, 0.88 * s));
      const rail = M(cyl(0.045, 0.045, 4.6, 6), wood, 0, 1.32, 0.88 * s);
      rail.rotation.z = Math.PI / 2; g.add(rail);
    }
    return g;
  },
  coin() {
    const g = new THREE.Group();
    const c = M(cyl(0.24, 0.24, 0.07, 18),
      mat('gold', 0xe9a13b, { metalness: 0.6, roughness: 0.3, emissive: 0x7a4a00, emissiveIntensity: 0.3 }), 0, 0.24, 0);
    c.rotation.x = Math.PI / 2; g.add(c);
    const inner = M(cyl(0.15, 0.15, 0.09, 14),
      mat('goldL', 0xf6c453, { metalness: 0.6, roughness: 0.3 }), 0, 0.24, 0);
    inner.rotation.x = Math.PI / 2; g.add(inner);
    return g;
  },
  heart() {
    const g = new THREE.Group();
    const hm = mat('heart', 0xef5d75, { emissive: 0xa81f38, emissiveIntensity: 0.45 });
    g.add(M(sph(0.17, 12, 10), hm, -0.14, 0.42, 0));
    g.add(M(sph(0.17, 12, 10), hm, 0.14, 0.42, 0));
    const tip = M(cone(0.27, 0.45, 12), hm, 0, 0.18, 0);
    tip.rotation.x = Math.PI; tip.scale.set(1, 1, 0.72); g.add(tip);
    return g;
  },
  bush() {
    const g = new THREE.Group(), leaf = mat('leaf', 0x4e9a51), leaf2 = mat('leaf2', 0x6db35f);
    g.add(M(sph(0.5, 10, 8), leaf, 0, 0.42, 0));
    g.add(M(sph(0.38, 10, 8), leaf2, 0.42, 0.34, 0.18));
    g.add(M(sph(0.34, 10, 8), leaf2, -0.4, 0.32, -0.12));
    for (let i = 0; i < 5; i++)
      g.add(M(sph(0.06, 7, 6), mat('flower', 0xf2a7bb), randRange(-0.45, 0.45), randRange(0.55, 0.85), randRange(-0.35, 0.4)));
    return g;
  },
  barrel() {
    const g = new THREE.Group();
    g.add(M(cyl(0.34, 0.34, 0.85, 12), mat('wood', 0x8a5a3b), 0, 0.43, 0));
    for (const y of [0.16, 0.7]) {
      const band = M(new THREE.TorusGeometry(0.35, 0.035, 6, 16), mat('ink', 0x2e2a22), 0, y, 0);
      band.rotation.x = Math.PI / 2; g.add(band);
    }
    return g;
  },
  torch() {
    const g = new THREE.Group();
    g.add(M(cyl(0.05, 0.07, 1.25, 7), mat('trunk', 0x9a6b4a), 0, 0.62, 0));
    g.add(M(cyl(0.16, 0.09, 0.22, 8), mat('ink', 0x2e2a22), 0, 1.32, 0));
    const flame = M(cone(0.17, 0.5, 8),
      mat('flame', 0xffa63b, { emissive: 0xff7b00, emissiveIntensity: 1.8 }), 0, 1.66, 0);
    flame.name = 'flame'; g.add(flame);
    const inner = M(cone(0.09, 0.32, 8),
      mat('flameIn', 0xffe29a, { emissive: 0xffc94d, emissiveIntensity: 2.0 }), 0, 1.62, 0);
    inner.name = 'flame'; g.add(inner);
    return g;
  },
  signpost() {
    const g = new THREE.Group(), wood = mat('wood', 0x8a5a3b);
    g.add(M(cyl(0.06, 0.08, 1.6, 7), wood, 0, 0.8, 0));
    const b1 = M(box(1.05, 0.24, 0.06), mat('wood2', 0xa06a42), 0.32, 1.38, 0); b1.rotation.z = 0.05; g.add(b1);
    const b2 = M(box(0.9, 0.24, 0.06), wood, -0.28, 1.08, 0); b2.rotation.z = -0.06; g.add(b2);
    const tip = M(cone(0.12, 0.24, 4), mat('terra', 0xc96f4a), 0.92, 1.38, 0);
    tip.rotation.z = -Math.PI / 2; g.add(tip);
    return g;
  },
};

/* ============================== asset loading (GLB.b64 -> GLTF) ============================== */
// Target size used to normalise each asset (metres). Contract sizes:
// hero 1.2, palm 4, lighthouse 8, gate 4 — the rest are sensible game sizes.
const ASSET_SIZE = {
  hero: 1.2, palm: 4, rock: 1.3, pillar: 3, arch: 4.2, chest: 0.95, key: 0.85,
  gate: 4.6, lighthouse: 8, crab: 0.75, golem: 2.4, crystal: 1.3, boat: 4.2,
  bridge: 5, coin: 0.5, heart: 0.6, bush: 1.0, barrel: 0.9, torch: 1.7, signpost: 1.7,
};
const ASSET_NAMES = Object.keys(ASSET_SIZE);
// assets measured by longest horizontal extent instead of height
const LENGTH_ASSETS = new Set(['boat', 'bridge']);
const templates = {};      // name -> THREE.Group template (real GLB or placeholder)
const fallbackAssets = []; // names that fell back to placeholders
const loadedAssets = [];


// Blender assets arrive as many small meshes (10-77 each). Merge static
// geometry by material so a palm is ~7 draw calls, not 42 — while keeping
// named moving parts (limbs, doors, lid, flames) as separate nodes.
const KEEP_NODE = /^(armL|armR|legL|legR|doorL|doorR|lid|flame.*)$/;
function mergeStatic(root) {
  // Named moving parts that are themselves meshes (e.g. hero armL) get
  // wrapped in a group with the same name/transform, so merging their
  // geometry cannot delete the pivot node.
  const namedMeshes = [];
  root.traverse(o => { if (o.isMesh && KEEP_NODE.test(o.name || '')) namedMeshes.push(o); });
  for (const o of namedMeshes) {
    const g = new THREE.Group();
    g.name = o.name;
    g.position.copy(o.position); g.rotation.copy(o.rotation); g.scale.copy(o.scale);
    o.parent.add(g);
    o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1);
    o.name = '';
    g.add(o);
  }
  root.updateMatrixWorld(true);
  const buckets = new Map(); // key -> {parent, material, geos:[]}
  const doomed = [];
  root.traverse(o => {
    if (!o.isMesh) return;
    let bucketNode = root, n = o;
    while (n && n !== root) {
      if (KEEP_NODE.test(n.name || '')) { bucketNode = n; break; }
      n = n.parent;
    }
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    // (multi-material meshes are not expected; first material wins)
    const material = mats[0];
    const key = (bucketNode === root ? 'static' : bucketNode.uuid) + '|' + material.uuid;
    if (!buckets.has(key)) buckets.set(key, { parent: bucketNode, material, geos: [] });
    let geo = o.geometry.clone();
    if (geo.index) geo = geo.toNonIndexed();
    for (const attr of Object.keys(geo.attributes))
      if (attr !== 'position' && attr !== 'normal') geo.deleteAttribute(attr);
    const rel = new THREE.Matrix4().copy(bucketNode.matrixWorld).invert()
      .multiply(o.matrixWorld);
    geo.applyMatrix4(rel);
    buckets.get(key).geos.push(geo);
    doomed.push(o);
  });
  for (const o of doomed) o.parent && o.parent.remove(o);
  for (const { parent, material, geos } of buckets.values()) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (!merged) { // fall back to unmerged pieces rather than losing geometry
      for (const g of geos) {
        const m = new THREE.Mesh(g, material);
        m.castShadow = true; m.receiveShadow = true; parent.add(m);
      }
      continue;
    }
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = true; mesh.receiveShadow = true;
    parent.add(mesh);
  }
  return root;
}

function normalise(obj, name) {
  // Wrap so origin sits at ground centre and size matches the contract,
  // regardless of how the source file was authored.
  const wrap = new THREE.Group();
  const bbox = new THREE.Box3().setFromObject(obj);
  const size = bbox.getSize(new THREE.Vector3());
  const centre = bbox.getCenter(new THREE.Vector3());
  const measure = LENGTH_ASSETS.has(name)
    ? Math.max(size.x, size.z) : (size.y > 0.01 ? size.y : Math.max(size.x, size.z));
  const s = measure > 0.01 ? ASSET_SIZE[name] / measure : 1;
  obj.position.set(-centre.x, -bbox.min.y, -centre.z);
  const inner = new THREE.Group();
  inner.add(obj); inner.scale.setScalar(s);
  wrap.add(inner);
  mergeStatic(wrap);
  wrap.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return wrap;
}

async function loadAsset(name, loader) {
  try {
    const res = await fetch(`assets/${name}.glb.b64`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const b64 = (await res.text()).trim();
    if (!b64) throw new Error('empty file');
    const bin = atob(b64);
    const buf = new ArrayBuffer(bin.length);
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const gltf = await new Promise((resolve, reject) =>
      loader.parse(buf, '', resolve, reject));
    templates[name] = normalise(gltf.scene, name);
    loadedAssets.push(name);
  } catch (err) {
    console.warn(`[Dune & Tide] asset "${name}" unavailable (${err.message}); using procedural placeholder.`);
    fallbackAssets.push(name);
    templates[name] = mergeStatic(PLACEHOLDERS[name]());
    templates[name].traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  }
}

function spawnAsset(name, x, y, z, { ry = 0, scale = 1, parent = scene, noCast = false } = {}) {
  const obj = templates[name].clone(true);
  if (noCast) obj.traverse(o => { if (o.isMesh) o.castShadow = false; });
  obj.position.set(x, y, z);
  obj.rotation.y = ry;
  if (scale !== 1) obj.scale.setScalar(scale);
  parent.add(obj);
  return obj;
}
const groundY = (x, z) => terrainH(x, z);
function placeOnGround(name, x, z, opts = {}) {
  return spawnAsset(name, x, groundY(x, z) + (opts.lift || 0), z, opts);
}

/* ============================== terrain, water, sky decor ============================== */
function buildTerrain() {
  const SIZE = 150, SEG = 150;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cSand = new THREE.Color(0xeed9a4), cWet = new THREE.Color(0xdcc08d),
    cGrass = new THREE.Color(0x7fae56), cGrassDry = new THREE.Color(0xa9b968),
    cStone = new THREE.Color(0xcbbfa3), cSeaFloor = new THREE.Color(0x9db98e),
    cRock = new THREE.Color(0x9b958a), tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = terrainH(x, z);
    pos.setY(i, h);
    // slope estimate
    const slope = Math.abs(terrainH(x + 0.8, z) - h) + Math.abs(terrainH(x, z + 0.8) - h);
    const n = 0.92 + 0.14 * ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1 + 1) % 1;
    if (h < WATER_Y - 0.25) tmp.copy(cSeaFloor).lerp(cSand, clamp((h + 1.6) / 1.4, 0, 1) * 0.55);
    else if (h < 0.55) tmp.copy(cWet).lerp(cSand, clamp((h - WATER_Y) / 0.9, 0, 1));
    else if (h < 1.05) tmp.copy(cSand).lerp(cGrassDry, (h - 0.55) / 0.5);
    else tmp.copy(cGrassDry).lerp(cGrass, clamp((h - 1.05) / 1.1, 0, 1));
    // ruins plateau reads as worn stone
    const dRuins = dist2d(x, z, RUINS.x, RUINS.z);
    if (dRuins < 9 && h > 0.8) tmp.lerp(cStone, 0.65 * (1 - dRuins / 9));
    if (slope > 0.55) tmp.lerp(cRock, clamp((slope - 0.55) * 1.1, 0, 0.75));
    tmp.multiplyScalar(n);
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial(
    { vertexColors: true, roughness: 0.95, flatShading: true }));
  mesh.receiveShadow = true;
  scene.add(mesh);
}

let waterMat;
function buildWater() {
  waterMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: {
      uTime: { value: 0 },
      cDeep: { value: new THREE.Color(0x14707e) },
      cShallow: { value: new THREE.Color(0x3fc1bd) },
      cFoam: { value: new THREE.Color(0xf4fbfa) },
    },
    vertexShader: `varying vec2 vXZ; varying float vWave; uniform float uTime;
      void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vXZ = wp.xz;
        float w = sin(wp.x*0.35 + uTime*1.3) * cos(wp.z*0.3 + uTime*1.1);
        vWave = w; wp.y += w * 0.07;
        gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `varying vec2 vXZ; varying float vWave; uniform float uTime;
      uniform vec3 cDeep; uniform vec3 cShallow; uniform vec3 cFoam;
      void main(){
        float d = length(vXZ);
        float sparkle = sin(vXZ.x*1.7 + uTime*2.0) * sin(vXZ.y*1.9 - uTime*1.6);
        vec3 col = mix(cShallow, cDeep, smoothstep(18.0, 75.0, d));
        col += sparkle * 0.045 + vWave * 0.05;
        float foamBand = smoothstep(2.6, 0.0, abs(d - 31.5 + sin(uTime*0.9)*0.7));
        float foamBand2 = smoothstep(1.8, 0.0, abs(distance(vXZ, vec2(-45.0,0.0)) - 7.2 + sin(uTime*0.9+2.0)*0.5));
        col = mix(col, cFoam, max(foamBand, foamBand2) * 0.55);
        gl_FragColor = vec4(col, 0.88);
      }`,
  });
  const water = new THREE.Mesh(new THREE.CircleGeometry(160, 64), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER_Y;
  scene.add(water);
}

const clouds = [];
function buildClouds() {
  const cm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, transparent: true, opacity: 0.92 });
  for (let i = 0; i < 11; i++) {
    const g = new THREE.Group();
    const puffs = 3 + Math.floor(rand() * 3);
    for (let j = 0; j < puffs; j++) {
      const p = new THREE.Mesh(sph(randRange(1.6, 3.2), 9, 7), cm);
      p.position.set(j * randRange(1.6, 2.4) - puffs, randRange(-0.3, 0.5), randRange(-0.8, 0.8));
      p.scale.y = 0.55; g.add(p);
    }
    const a = rand() * Math.PI * 2, r = randRange(25, 85);
    g.position.set(Math.cos(a) * r, randRange(24, 38), Math.sin(a) * r);
    g.userData.speed = randRange(0.35, 0.8);
    clouds.push(g); scene.add(g);
  }
}

/* ============================== collision registries ============================== */
const platforms = [];   // {x,z,hw,hd,top,mesh?,moving?,...}
const circleColliders = []; // {x,z,r,top,enabled}
function addPlatform(x, z, w, d, top, mesh = null) {
  const p = { x, z, hw: w / 2, hd: d / 2, top, mesh, dx: 0, dy: 0, dz: 0 };
  platforms.push(p); return p;
}
function addCollider(x, z, r, top = 99) {
  const c = { x, z, r, top, enabled: true };
  circleColliders.push(c); return c;
}
function groundHeightAt(x, z, feetY) {
  let g = terrainH(x, z);
  let standing = null;
  for (const p of platforms) {
    if (Math.abs(x - p.x) <= p.hw && Math.abs(z - p.z) <= p.hd && p.top <= feetY + 0.62) {
      if (p.top > g) { g = p.top; standing = p; }
    }
  }
  return { y: g, platform: standing };
}

/* ============================== particles ============================== */
const PMAX = 700;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(PMAX * 3), pCol = new Float32Array(PMAX * 3);
const pVel = new Float32Array(PMAX * 3), pLife = new Float32Array(PMAX);
pPos.fill(9999);
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const points = new THREE.Points(pGeo, new THREE.PointsMaterial(
  { size: 0.2, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
points.frustumCulled = false;
scene.add(points);
let pCursor = 0;
function burst(x, y, z, colorHex, count = 18, speed = 3.2, up = 3.4) {
  const c = new THREE.Color(colorHex);
  for (let n = 0; n < count; n++) {
    const i = pCursor; pCursor = (pCursor + 1) % PMAX;
    pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z;
    const a = Math.random() * Math.PI * 2, r = Math.random() * speed;
    pVel[i * 3] = Math.cos(a) * r;
    pVel[i * 3 + 1] = Math.random() * up;
    pVel[i * 3 + 2] = Math.sin(a) * r;
    const v = 0.8 + Math.random() * 0.4;
    pCol[i * 3] = c.r * v; pCol[i * 3 + 1] = c.g * v; pCol[i * 3 + 2] = c.b * v;
    pLife[i] = 0.7 + Math.random() * 0.6;
  }
}
function updateParticles(dt) {
  for (let i = 0; i < PMAX; i++) {
    if (pLife[i] <= 0) continue;
    pLife[i] -= dt;
    if (pLife[i] <= 0) { pPos[i * 3 + 1] = 9999; continue; }
    pVel[i * 3 + 1] -= 7.5 * dt;
    pPos[i * 3] += pVel[i * 3] * dt;
    pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt;
    pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
  }
  pGeo.attributes.position.needsUpdate = true;
  pGeo.attributes.color.needsUpdate = true;
}

/* ============================== game state & entities ============================== */
const state = {
  mode: 'loading', // loading | menu | playing | paused | won | lost
  keys: 0, coins: 0, hearts: 3, score: 0, stomps: 0, chests: 0,
  time: 0, gateOpen: false, gateProgress: 0,
  checkpoint: { x: SPAWN.x, z: SPAWN.z },
  ready: false,
};
const player = {
  pos: new THREE.Vector3(SPAWN.x, 2, SPAWN.z),
  vel: new THREE.Vector3(), yaw: Math.PI, grounded: false,
  coyote: 0, jumpBuffer: 0, iframes: 0, squash: 0, runPhase: 0,
  standingOn: null, mesh: null, limbs: {},
};
let heroGroup = null;
const keyItems = [], coinItems = [], heartItems = [], enemies = [],
  chestItems = [], checkpoints = [], movingPlatforms = [], swayers = [],
  flames = [];
let gateGroup = null, gateDoors = [], gateCollider = null, beaconBeam = null,
  beaconLight = null, boatMesh = null;

function makeSlab(x, z, w, d, top, withPillar = true) {
  const g = new THREE.Group();
  const slab = M(box(w, 0.42, d), mat('stone', 0xd8cdb4), 0, -0.21, 0);
  g.add(slab);
  const trim = M(box(w + 0.12, 0.12, d + 0.12), mat('terra', 0xc96f4a), 0, -0.06, 0);
  g.add(trim);
  const gy = terrainH(x, z);
  if (withPillar && top - gy > 0.7) {
    const pillar = templates.pillar.clone(true);
    const ph = top - 0.4 - gy;
    pillar.scale.set(1.15, ph / ASSET_SIZE.pillar, 1.15);
    pillar.position.set(0, -(top - gy), 0);
    g.add(pillar);
    addCollider(x, z, 0.55, top - 0.35);
  }
  g.position.set(x, top, z);
  scene.add(g);
  return addPlatform(x, z, w, d, top, g);
}

function addMovingPlatform({ from, to, w = 2.6, d = 2.6, period = 7, phase = 0 }) {
  const g = new THREE.Group();
  g.add(M(box(w, 0.4, d), mat('wood', 0x8a5a3b), 0, -0.2, 0));
  g.add(M(box(w + 0.14, 0.13, d + 0.14), mat('olive', 0x6b7c4a), 0, -0.05, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    g.add(M(cyl(0.06, 0.06, 0.5, 6), mat('gold', 0xe9a13b, { metalness: 0.5, roughness: 0.4 }),
      sx * (w / 2 - 0.18), 0.22, sz * (d / 2 - 0.18)));
  const crystal = templates.crystal.clone(true);
  crystal.scale.setScalar(0.55); crystal.position.set(0, -1.15, 0);
  crystal.rotation.x = Math.PI; g.add(crystal);
  scene.add(g);
  const p = addPlatform(from.x, from.z, w, d, from.y, g);
  Object.assign(p, { from, to, period, phase, moving: true });
  movingPlatforms.push(p);
  return p;
}

function addKey(id, x, y, z, label) {
  const g = new THREE.Group();
  const mesh = templates.key.clone(true);
  mesh.traverse(o => { if (o.isMesh) o.castShadow = false; });
  g.add(mesh);
  const glow = new THREE.PointLight(0xffc94d, 6, 7, 1.8);
  glow.position.y = 0.5; g.add(glow);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.045, 8, 28),
    new THREE.MeshBasicMaterial({ color: 0xffd97a, transparent: true, opacity: 0.85 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = -0.55; g.add(ring);
  g.position.set(x, y, z);
  scene.add(g);
  const item = { id, label, x, y, z, group: g, taken: false, baseY: y };
  keyItems.push(item);
  return item;
}
function addCoin(x, y, z) {
  const mesh = templates.coin.clone(true);
  mesh.traverse(o => { if (o.isMesh) o.castShadow = false; });
  mesh.position.set(x, y, z);
  scene.add(mesh);
  coinItems.push({ x, y: y + 0.25, z, mesh, taken: false, baseY: y });
}
function coinArc(cx, cz, radius, a0, a1, n, lift = 0.75) {
  for (let i = 0; i < n; i++) {
    const a = lerp(a0, a1, n === 1 ? 0 : i / (n - 1));
    const x = cx + Math.cos(a) * radius, z = cz + Math.sin(a) * radius;
    addCoin(x, terrainH(x, z) + lift + Math.sin(i / (n - 1) * Math.PI) * 0.35, z);
  }
}
function coinLine(x0, z0, x1, z1, n, lift = 0.75) {
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1);
    const x = lerp(x0, x1, t), z = lerp(z0, z1, t);
    addCoin(x, terrainH(x, z) + lift, z);
  }
}
function addHeart(x, z) {
  const y = terrainH(x, z) + 0.55;
  const mesh = templates.heart.clone(true);
  mesh.traverse(o => { if (o.isMesh) o.castShadow = false; });
  mesh.position.set(x, y, z);
  scene.add(mesh);
  heartItems.push({ x, y: y + 0.3, z, mesh, taken: false, baseY: y });
}
function addChest(x, z, ry, yOverride = null) {
  const y = yOverride !== null ? yOverride : terrainH(x, z);
  const mesh = spawnAsset('chest', x, y, z, { ry });
  let lid = null;
  mesh.traverse(o => { if (/lid/i.test(o.name)) lid = o; });
  chestItems.push({ x, y, z, mesh, lid, opened: false, openT: 0 });
  addCollider(x, z, 0.62, y + 0.75);
}
function addCheckpoint(x, z, label) {
  const y = terrainH(x, z);
  const torch = placeOnGround('torch', x, z, { noCast: true });
  const flag = new THREE.Group();
  flag.add(M(cyl(0.04, 0.05, 2.3, 7), mat('trunk', 0x9a6b4a), 0, 1.15, 0));
  const cloth = M(box(0.85, 0.5, 0.04), mat('flagOff', 0xb8ad94), 0.45, 1.98, 0);
  flag.add(cloth);
  flag.position.set(x + 0.85, y, z + 0.3);
  scene.add(flag);
  const light = new THREE.PointLight(0xffa63b, 5, 9, 1.9);
  light.position.set(x, y + 1.8, z); scene.add(light);
  torch.traverse(o => { if (/^flame/.test(o.name || '')) flames.push(o); });
  checkpoints.push({ x, z, y, label, cloth, active: false, light });
}
function addEnemy(kind, ax, az, bx, bz, speed) {
  const mesh = templates[kind].clone(true);
  // clone materials so hit-flash doesn't affect other enemies
  mesh.traverse(o => { if (o.isMesh) o.material = o.material.clone(); });
  scene.add(mesh);
  const e = {
    kind, mesh, a: { x: ax, z: az }, b: { x: bx, z: bz }, t: rand(),
    dir: 1, speed, alive: true, hp: kind === 'golem' ? 2 : 1,
    radius: kind === 'golem' ? 0.95 : 0.62, height: kind === 'golem' ? 2.4 : 0.8,
    x: ax, z: az, y: terrainH(ax, az), flash: 0, squashT: 0, phase: rand() * 9,
  };
  enemies.push(e);
  return e;
}

function buildWorld() {
  buildTerrain();
  buildWater();
  buildClouds();

  // hero
  heroGroup = new THREE.Group();
  player.mesh = templates.hero.clone(true);
  heroGroup.add(player.mesh);
  scene.add(heroGroup);
  player.mesh.traverse(o => {
    if (/^(armL|armR|legL|legR)$/.test(o.name)) player.limbs[o.name] = o;
  });

  // lighthouse + beacon
  placeOnGround('lighthouse', LIGHTHOUSE.x, LIGHTHOUSE.z, { ry: Math.PI / 4 });
  addCollider(LIGHTHOUSE.x, LIGHTHOUSE.z, 1.9);
  beaconLight = new THREE.PointLight(0xffd97a, 30, 30, 1.6);
  beaconLight.position.set(LIGHTHOUSE.x, terrainH(LIGHTHOUSE.x, LIGHTHOUSE.z) + 7.4, LIGHTHOUSE.z);
  scene.add(beaconLight);
  beaconBeam = new THREE.Group();
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe9a8, transparent: true, opacity: 0.32,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  for (const s of [0, Math.PI]) {
    const beam = new THREE.Mesh(new THREE.ConeGeometry(1.7, 17, 14, 1, true), beamMat);
    beam.rotation.z = Math.PI / 2 - 0.1;
    beam.position.x = 8.5;
    const holder = new THREE.Group(); holder.rotation.y = s; holder.add(beam);
    beaconBeam.add(holder);
  }
  beaconBeam.position.copy(beaconLight.position);
  scene.add(beaconBeam);
  // win ring at lighthouse base
  const winRing = new THREE.Mesh(new THREE.TorusGeometry(2.9, 0.07, 8, 40),
    new THREE.MeshBasicMaterial({ color: 0xffd97a, transparent: true, opacity: 0.75 }));
  winRing.rotation.x = Math.PI / 2;
  winRing.position.set(LIGHTHOUSE.x, terrainH(LIGHTHOUSE.x, LIGHTHOUSE.z) + 0.18, LIGHTHOUSE.z);
  scene.add(winRing);

  // Sun Gate + rock ring around lighthouse hill (gap only at the gate)
  gateGroup = placeOnGround('gate', GATE.x, GATE.z, { ry: Math.PI / 4 });
  gateGroup.traverse(o => { if (/door/i.test(o.name)) { o.userData.homeX = o.position.x; gateDoors.push(o); } });
  gateCollider = addCollider(GATE.x, GATE.z, 1.95, terrainH(GATE.x, GATE.z) + 3.4);
  const gapAngle = Math.atan2(GATE.z - LIGHTHOUSE.z, GATE.x - LIGHTHOUSE.x);
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    let da = Math.abs(((a - gapAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    if (da < 0.24) continue; // the gate opening
    const x = LIGHTHOUSE.x + Math.cos(a) * 9.5, z = LIGHTHOUSE.z + Math.sin(a) * 9.5;
    if (i % 5 === 0) {
      placeOnGround('pillar', x, z, { ry: rand() * 3, scale: randRange(0.75, 0.95) });
    } else {
      placeOnGround('rock', x, z, { ry: rand() * 6.28, scale: randRange(1.15, 1.6) });
    }
    addCollider(x, z, 0.95);
  }

  // ---- ruins (north-east): arch, pillars, platforming to the key ----
  placeOnGround('arch', 11.5, -7.5, { ry: -0.7, scale: 1.05 });
  addCollider(11.5 - Math.cos(-0.7) * 1.35, -7.5 + Math.sin(-0.7) * 1.35, 0.5);
  addCollider(11.5 + Math.cos(-0.7) * 1.35, -7.5 - Math.sin(-0.7) * 1.35, 0.5);
  const ruinsPillars = [[15, -19.5, 1], [23.5, -19, 0.85], [24.5, -11.5, 0.7], [14.5, -11, 0.55]];
  for (const [x, z, s] of ruinsPillars) {
    placeOnGround('pillar', x, z, { scale: s, ry: rand() * 3 });
    addCollider(x, z, 0.5, terrainH(x, z) + 3 * s);
  }
  const fallen = placeOnGround('pillar', 17.5, -20.5, { ry: 0.8 });
  fallen.rotation.z = Math.PI / 2 - 0.06; fallen.position.y += 0.35;
  placeOnGround('crystal', 22.8, -17.8, { scale: 1.1 });
  placeOnGround('crystal', 15.8, -13.2, { scale: 0.75, ry: 2 });
  // platforming route: slab -> moving platform -> slab -> slab -> key slab
  makeSlab(13.8, -15, 2.5, 2.5, 2.95);
  addMovingPlatform({
    from: { x: 16.2, y: 3.75, z: -10.6 }, to: { x: 20.4, y: 3.75, z: -10.6 },
    period: 6.5, phase: 0.2,
  });
  makeSlab(23, -11.2, 2.5, 2.5, 4.55);
  makeSlab(23.2, -15.6, 2.5, 2.5, 5.35);
  makeSlab(RUINS.x, RUINS.z, 3.4, 3.4, 5.95);
  addKey('ruins', RUINS.x, 6.75, RUINS.z, 'Ruins Sun Key');
  addChest(20.5, -19.8, 2.6);
  addHeart(16.5, -18.5);

  // ---- beach key (east), guarded by a crab ----
  addKey('beach', 21, terrainH(21, 14) + 1.05, 14, 'Beach Sun Key');
  placeOnGround('palm', 24.5, 17.5, { ry: 1.2 });
  placeOnGround('rock', 18.2, 11.8, { scale: 1.2 });

  // ---- golem islet (west): moving-platform crossing ----
  addMovingPlatform({
    from: { x: -30.5, y: 0.95, z: 0 }, to: { x: -37.8, y: 0.95, z: 0 },
    w: 2.9, d: 2.9, period: 8, phase: 0,
  });
  addMovingPlatform({
    from: { x: -43.6, y: 1.7, z: 4.6 }, to: { x: -43.6, y: 3.9, z: 4.6 },
    w: 2.3, d: 2.3, period: 6, phase: 0.5,
  });
  makeSlab(-43.6, 7.4, 3.0, 2.6, 4.5, false);
  // perch support pillar rising from the shallows
  const perchPillar = spawnAsset('pillar', -43.6, -0.45, 7.4, { scale: 1.7 });
  perchPillar.scale.y = 1.68;
  addKey('golem', -46.6, terrainH(-46.6, -2.6) + 1.05, -2.6, 'Golem Sun Key');
  addChest(-43.6, 7.4, Math.PI, 4.5);
  addHeart(-41.8, -3.4);
  placeOnGround('crystal', -47.8, 2.8, { scale: 1.25, ry: 1 });
  placeOnGround('palm', -42.6, -4.6, { ry: 2.6, scale: 0.85 });
  // west dock
  for (let i = 0; i < 5; i++)
    scene.add(M(box(0.9, 0.14, 2.2), mat('wood', 0x8a5a3b), -27.6 - i * 0.92, 0.32, 0));
  addPlatform(-29.4, 0, 4.6, 2.2, 0.4);
  addCollider(-27.8, 1.6, 0.45, 1.1); // dock post-ish barrel below
  placeOnGround('barrel', -27.8, 1.9);
  placeOnGround('barrel', -26.9, 2.3, { scale: 0.9 });

  // ---- village heart (centre) ----
  addChest(4.2, 4.6, -0.6);
  placeOnGround('barrel', 5.4, 3.6); placeOnGround('barrel', 5.9, 4.4, { scale: 0.9 });
  addCollider(5.4, 3.6, 0.45, terrainH(5.4, 3.6) + 0.9);
  placeOnGround('bush', -3.5, 3, { scale: 1.2, noCast: true });
  placeOnGround('crystal', -5.5, -3.5, { scale: 0.9, noCast: true });
  // bridge over the dip east of centre (walkable deck)
  const bridgeY = terrainH(9.5, 8.5);
  spawnAsset('bridge', 9.5, bridgeY - 0.15, 8.5, { ry: 0.5 });
  addPlatform(9.5, 8.5, 4.4, 2.0, bridgeY + 0.62);
  // boat bobbing off the south beach
  boatMesh = spawnAsset('boat', 14.5, WATER_Y - 0.12, 29.5, { ry: 0.7, noCast: true });

  // signposts
  placeOnGround('signpost', 2.1, 23.6, { ry: -0.4, noCast: true });
  placeOnGround('signpost', -25.8, 3.4, { ry: 1.4, noCast: true });
  placeOnGround('signpost', -8.6, -8.2, { ry: 2.4, noCast: true });
  placeOnGround('signpost', 10.2, -5.6, { ry: -1.1, noCast: true });

  // checkpoints (torch + flag)
  addCheckpoint(2.6, 22.8, 'South Beach');
  addCheckpoint(10.4, -6.2, 'Ruins Gate');
  addCheckpoint(-25.6, 1.8, 'West Dock');
  addCheckpoint(-8.8, -9.4, 'Sun Gate');

  // enemies: 3 crabs + the golem
  addEnemy('crab', 17.8, 17.2, 24.2, 10.8, 0.14);   // guards beach key
  addEnemy('crab', -16.5, 14.5, -9.5, 6.5, 0.11);   // grass hill
  addEnemy('crab', 7.5, 1.5, 13.5, -4.5, 0.12);     // centre-east
  addEnemy('golem', -42.6, 1.6, -47.4, 1.6, 0.07);  // golem islet

  // coins: paths, arcs and platform trails
  coinLine(0, 21, 0, 14, 5);
  coinLine(2.5, 11, 7, 6.5, 4);
  coinArc(21, 14, 3.4, 0.4, 2.6, 6);
  coinArc(-13, 11, 4.2, 0, Math.PI * 1.3, 7);
  coinLine(10, -4, 13, -8.5, 4);
  coinLine(-14, 16, -22, 8, 5);
  coinLine(-22, 4, -27, 0.5, 4);
  addCoin(13.8, 3.7, -15); addCoin(18.3, 4.5, -10.6); addCoin(23, 5.3, -11.2);
  addCoin(23.2, 6.1, -15.6);
  addCoin(-34, 1.75, 0); addCoin(-43.6, 4.6, 4.6);
  coinArc(-45, 0, 4.6, 2.4, 4.4, 5);
  coinLine(-6, -6, -10.5, -10.5, 4);
  addHeart(-13, 11);

  // scattered decor (seeded) — kept off key spots by simple radius checks
  const keepClear = [
    [SPAWN.x, SPAWN.z, 4], [21, 14, 4], [RUINS.x, RUINS.z, 6], [GATE.x, GATE.z, 4.5],
    [LIGHTHOUSE.x, LIGHTHOUSE.z, 11], [0, 0, 5], [-28, 0, 4], [9.5, 8.5, 4],
  ];
  const clearOf = (x, z) => keepClear.every(([cx, cz, r]) => dist2d(x, z, cx, cz) > r);
  let placed = 0, guard = 0;
  while (placed < 15 && guard++ < 300) { // palms on beaches & grass
    const a = rand() * Math.PI * 2, r = randRange(13, 29);
    const x = Math.cos(a) * r, z = Math.sin(a) * r, h = terrainH(x, z);
    if (h < 0.25 || h > 2.6 || !clearOf(x, z)) continue;
    const palm = placeOnGround('palm', x, z, { ry: rand() * 6.28, scale: randRange(0.8, 1.15) });
    swayers.push({ obj: palm, phase: rand() * 9, base: palm.rotation.z });
    addCollider(x, z, 0.38, h + 2.2);
    placed++;
  }
  placed = 0; guard = 0;
  while (placed < 16 && guard++ < 300) { // rocks
    const a = rand() * Math.PI * 2, r = randRange(8, 31);
    const x = Math.cos(a) * r, z = Math.sin(a) * r, h = terrainH(x, z);
    if (h < 0.1 || !clearOf(x, z)) continue;
    const s = randRange(0.6, 1.5);
    placeOnGround('rock', x, z, { ry: rand() * 6.28, scale: s });
    addCollider(x, z, 0.62 * s, h + 0.95 * s);
    placed++;
  }
  placed = 0; guard = 0;
  while (placed < 18 && guard++ < 300) { // bushes & flowers
    const a = rand() * Math.PI * 2, r = randRange(6, 27);
    const x = Math.cos(a) * r, z = Math.sin(a) * r, h = terrainH(x, z);
    if (h < 0.75 || !clearOf(x, z)) continue;
    placeOnGround('bush', x, z, { ry: rand() * 6.28, scale: randRange(0.75, 1.3), noCast: true });
    placed++;
  }
  // a few shore rocks in the shallows
  for (const [x, z, s] of [[26, 22, 1.6], [-24, 24, 1.3], [30, -8, 1.8], [-8, -30, 1.4], [12, -27, 1.2]])
    spawnAsset('rock', x, WATER_Y - 0.25, z, { ry: rand() * 6.28, scale: s, noCast: true });
  placeOnGround('palm', 30, -26, { scale: 0.9, ry: 2 }); // NE islet
  placeOnGround('crystal', 29, -24.8, { scale: 0.8 });
}

/* ============================== HUD ============================== */
let toastTimer = null;
function toast(msg, ms = 2600) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function currentObjective() {
  const remaining = keyItems.filter(k => !k.taken);
  if (remaining.length) {
    remaining.sort((a, b) =>
      dist2d(player.pos.x, player.pos.z, a.x, a.z) - dist2d(player.pos.x, player.pos.z, b.x, b.z));
    const k = remaining[0];
    return { x: k.x, z: k.z, label: 'Sun Key' };
  }
  if (!state.gateOpen) return { x: GATE.x, z: GATE.z, label: 'Sun Gate' };
  return { x: LIGHTHOUSE.x, z: LIGHTHOUSE.z, label: 'Lighthouse' };
}
function updateHUD() {
  $('hud-hearts').textContent = '♥'.repeat(state.hearts) + '♡'.repeat(Math.max(0, 3 - state.hearts));
  $('hud-keys').textContent = `🗝 ${state.keys}/3`;
  $('hud-coins').textContent = `● ${state.coins}`;
  $('hud-time').textContent = fmtTime(state.time);
  $('quest').textContent =
    state.keys < 3 ? `Find the Sun Keys · ${state.keys}/3` :
    !state.gateOpen ? 'Open the Sun Gate' : 'Light the lighthouse beacon!';
}

/* ============================== input ============================== */
const keysDown = new Set();
let camYaw = 0, camPitch = 0.42, camDist = 11.5;
const camTarget = new THREE.Vector3(SPAWN.x, 2, SPAWN.z);
let dragging = false, lastPX = 0, lastPY = 0;
const joyVec = { x: 0, y: 0 };

addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keysDown.add(e.code);
  if (e.code === 'Space') player.jumpBuffer = 0.13;
  if (e.code === 'KeyM') toggleMute();
  if ((e.code === 'KeyP' || e.code === 'Escape')) {
    if (state.mode === 'playing') pauseGame();
    else if (state.mode === 'paused') resumeGame();
  }
  if (e.code === 'Enter' && state.mode === 'menu' && state.ready) startGame();
});
addEventListener('keyup', e => keysDown.delete(e.code));

canvas.addEventListener('pointerdown', e => {
  if (e.pointerType === 'touch') return;
  dragging = true; lastPX = e.clientX; lastPY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  if (!dragging) return;
  camYaw -= (e.clientX - lastPX) * 0.0052;
  camPitch = clamp(camPitch + (e.clientY - lastPY) * 0.004, 0.07, 1.18);
  lastPX = e.clientX; lastPY = e.clientY;
});
canvas.addEventListener('pointerup', () => dragging = false);
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  camDist = clamp(camDist + e.deltaY * 0.012, 6, 18);
}, { passive: false });

// touch: joystick + jump + camera drag on the right half
const joyEl = $('joy'), knobEl = $('joy-knob'), jumpBtn = $('btn-jump');
let joyPointer = null, camPointer = null, camLast = { x: 0, y: 0 };
function showTouchUI() {
  if (state.mode === 'playing') { joyEl.classList.remove('hidden'); jumpBtn.classList.remove('hidden'); }
}
addEventListener('touchstart', showTouchUI, { once: true, passive: true });
if (matchMedia('(pointer: coarse)').matches) showTouchUI();
joyEl.addEventListener('pointerdown', e => { joyPointer = e.pointerId; joyEl.setPointerCapture(e.pointerId); moveJoy(e); });
joyEl.addEventListener('pointermove', e => { if (e.pointerId === joyPointer) moveJoy(e); });
const endJoy = e => {
  if (e.pointerId !== joyPointer) return;
  joyPointer = null; joyVec.x = 0; joyVec.y = 0;
  knobEl.style.transform = 'translate(-50%,-50%)';
};
joyEl.addEventListener('pointerup', endJoy);
joyEl.addEventListener('pointercancel', endJoy);
function moveJoy(e) {
  const r = joyEl.getBoundingClientRect();
  let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
  let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
  const len = Math.hypot(dx, dy);
  if (len > 1) { dx /= len; dy /= len; }
  joyVec.x = dx; joyVec.y = dy;
  knobEl.style.transform = `translate(calc(-50% + ${dx * 36}px), calc(-50% + ${dy * 36}px))`;
}
jumpBtn.addEventListener('pointerdown', e => { e.preventDefault(); player.jumpBuffer = 0.13; });
canvas.addEventListener('touchstart', e => {
  const t = e.changedTouches[0];
  if (t.clientX > innerWidth * 0.42) { camPointer = t.identifier; camLast = { x: t.clientX, y: t.clientY }; }
}, { passive: true });
canvas.addEventListener('touchmove', e => {
  for (const t of e.changedTouches) {
    if (t.identifier !== camPointer) continue;
    camYaw -= (t.clientX - camLast.x) * 0.006;
    camPitch = clamp(camPitch + (t.clientY - camLast.y) * 0.0045, 0.07, 1.18);
    camLast = { x: t.clientX, y: t.clientY };
  }
}, { passive: true });
canvas.addEventListener('touchend', e => {
  for (const t of e.changedTouches) if (t.identifier === camPointer) camPointer = null;
});

/* ============================== gameplay ============================== */
function respawnAtCheckpoint() {
  const { x, z } = state.checkpoint;
  player.pos.set(x, terrainH(x, z) + 0.15, z);
  player.vel.set(0, 0, 0);
  player.iframes = Math.max(player.iframes, 1.2);
  camTarget.set(x, player.pos.y + 1.5, z);
}
function loseHeart(reason) {
  state.hearts--;
  updateHUD();
  $('vignette').style.opacity = 1;
  setTimeout(() => $('vignette').style.opacity = 0, 260);
  if (state.hearts <= 0) { gameOver(); return true; }
  if (reason === 'water') toast(`The tide got you! ${state.hearts} ${state.hearts === 1 ? 'heart' : 'hearts'} left`);
  return false;
}
function hurtPlayer(fromX, fromZ) {
  if (player.iframes > 0 || state.mode !== 'playing') return;
  AudioSys.sfx('hurt');
  burst(player.pos.x, player.pos.y + 0.8, player.pos.z, 0xef5d75, 16, 2.6, 3);
  const dx = player.pos.x - fromX, dz = player.pos.z - fromZ;
  const len = Math.hypot(dx, dz) || 1;
  player.vel.x = (dx / len) * 7.5;
  player.vel.z = (dz / len) * 7.5;
  player.vel.y = 5.2;
  player.grounded = false;
  player.iframes = 1.6;
  if (!loseHeart('enemy')) toast('Ouch! Stomp enemies from above');
}
function collectKey(item) {
  if (item.taken) return;
  item.taken = true;
  item.group.visible = false;
  state.keys++;
  state.score += 100;
  AudioSys.sfx('key');
  burst(item.x, item.y + 0.4, item.z, 0xffd97a, 42, 3.6, 4.6);
  burst(item.x, item.y + 0.4, item.z, 0xef7d63, 22, 2.6, 3.6);
  toast(state.keys >= 3
    ? 'All 3 Sun Keys! Head to the Sun Gate by the lighthouse ☀'
    : `${item.label} found! ${state.keys}/3`, 3400);
  updateHUD();
}
function openGate() {
  if (state.gateOpen) return;
  state.gateOpen = true;
  gateCollider.enabled = false;
  AudioSys.sfx('gate');
  burst(GATE.x, terrainH(GATE.x, GATE.z) + 2.2, GATE.z, 0xffd97a, 55, 4.2, 5);
  toast('The Sun Gate swings open! To the lighthouse! ☀', 3600);
  updateHUD();
}
function winGame() {
  if (state.mode !== 'playing') return;
  state.mode = 'won';
  state.score += state.hearts * 50 + Math.max(0, 300 - Math.floor(state.time)) ;
  AudioSys.sfx('win');
  for (let i = 0; i < 5; i++)
    setTimeout(() => burst(
      LIGHTHOUSE.x + randRange(-3, 3), terrainH(LIGHTHOUSE.x, LIGHTHOUSE.z) + randRange(3, 7),
      LIGHTHOUSE.z + randRange(-3, 3),
      [0xffd97a, 0xef7d63, 0x7fd4d9, 0xa9b968][i % 4], 46, 4.4, 4.5), i * 220);
  $('end-eyebrow').textContent = 'The beacon is lit';
  $('end-title').innerHTML = 'Sun over<br>Dune &amp; Tide ✦';
  $('end-text').textContent =
    `Every ship on the horizon can find its way home now. ` +
    `You gathered ${state.coins} coin${state.coins === 1 ? '' : 's'}, stomped ${state.stomps} critter${state.stomps === 1 ? '' : 's'} and opened ${state.chests} chest${state.chests === 1 ? '' : 's'}.`;
  $('end-time').textContent = fmtTime(state.time);
  $('end-coins').textContent = state.coins;
  $('end-score').textContent = state.score;
  setTimeout(() => { $('endcard').classList.remove('hidden'); $('hud').classList.add('hidden'); hideTouchUI(); }, 900);
}
function gameOver() {
  state.mode = 'lost';
  AudioSys.sfx('lose');
  $('end-eyebrow').textContent = 'Washed ashore';
  $('end-title').innerHTML = 'The tide<br>wins… for now';
  $('end-text').textContent =
    `You found ${state.keys} of 3 Sun Keys and ${state.coins} coins. ` +
    `The island believes in you — shake off the sand and try again.`;
  $('end-time').textContent = fmtTime(state.time);
  $('end-coins').textContent = state.coins;
  $('end-score').textContent = state.score;
  $('endcard').classList.remove('hidden');
  $('hud').classList.add('hidden');
  hideTouchUI();
}
function hideTouchUI() { joyEl.classList.add('hidden'); jumpBtn.classList.add('hidden'); }

function resetGame() {
  state.keys = 0; state.coins = 0; state.hearts = 3; state.score = 0;
  state.stomps = 0; state.chests = 0; state.time = 0;
  state.gateOpen = false; state.gateProgress = 0;
  state.checkpoint = { x: SPAWN.x, z: SPAWN.z };
  if (gateCollider) gateCollider.enabled = true;
  if (gateGroup) { gateGroup.position.y = terrainH(GATE.x, GATE.z); gateGroup.visible = true; }
  for (const d of gateDoors) d.position.x = d.userData.homeX ?? 0;
  for (const k of keyItems) { k.taken = false; k.group.visible = true; }
  for (const c of coinItems) { c.taken = false; c.mesh.visible = true; }
  for (const h of heartItems) { h.taken = false; h.mesh.visible = true; }
  for (const e of enemies) {
    e.alive = true; e.hp = e.kind === 'golem' ? 2 : 1; e.mesh.visible = true;
    e.mesh.scale.setScalar(1);
  }
  for (const c of chestItems) {
    c.opened = false; c.openT = 0;
    if (c.lid) c.lid.rotation.x = 0;
    c.mesh.scale.setScalar(1);
  }
  for (const cp of checkpoints) {
    cp.active = false;
    cp.cloth.material = mat('flagOff', 0xb8ad94);
  }
  player.pos.set(SPAWN.x, terrainH(SPAWN.x, SPAWN.z) + 0.15, SPAWN.z);
  player.vel.set(0, 0, 0);
  player.yaw = Math.PI; player.iframes = 0; player.grounded = false;
  camYaw = 0; camPitch = 0.42; camDist = 11.5;
  camTarget.set(SPAWN.x, player.pos.y + 1.5, SPAWN.z);
  updateHUD();
}

function startGame() {
  AudioSys.init();
  resetGame();
  state.mode = 'playing';
  $('card').classList.add('hidden');
  $('endcard').classList.add('hidden');
  $('pausecard').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if (matchMedia('(pointer: coarse)').matches) showTouchUI();
  toast('Find the 3 Sun Keys — follow the compass ☀', 3400);
}
function pauseGame() {
  state.mode = 'paused';
  $('pausecard').classList.remove('hidden');
}
function resumeGame() {
  state.mode = 'playing';
  $('pausecard').classList.add('hidden');
}
function toggleMute() {
  const muted = AudioSys.toggleMute();
  $('btn-mute').classList.toggle('off', muted);
  toast(muted ? 'Sound off' : 'Sound on', 1200);
}
$('btn-start').addEventListener('click', startGame);
$('btn-again').addEventListener('click', startGame);
$('btn-resume').addEventListener('click', resumeGame);
$('btn-restart').addEventListener('click', () => { if (state.ready) startGame(); });
$('btn-restart2').addEventListener('click', startGame);
$('btn-pause').addEventListener('click', () => {
  if (state.mode === 'playing') pauseGame();
  else if (state.mode === 'paused') resumeGame();
});
$('btn-mute').addEventListener('click', () => { AudioSys.init(); toggleMute(); });

let gateHintCooldown = 0;
function updatePlayer(dt) {
  // camera-relative input
  let ix = 0, iz = 0;
  if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) iz += 1;
  if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) iz -= 1;
  if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) ix += 1;
  if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) ix -= 1;
  ix += joyVec.x; iz -= joyVec.y;
  const inputLen = Math.hypot(ix, iz);
  const sprint = keysDown.has('ShiftLeft') || keysDown.has('ShiftRight');
  const speed = sprint ? 9.6 : 7.0;
  // forward = away from camera, right = camera right
  const fwd = { x: -Math.sin(camYaw), z: -Math.cos(camYaw) };
  const right = { x: Math.cos(camYaw), z: -Math.sin(camYaw) };
  let wishX = 0, wishZ = 0;
  if (inputLen > 0.08) {
    const n = Math.min(1, inputLen);
    const nx = ix / (inputLen || 1), nz = iz / (inputLen || 1);
    wishX = (fwd.x * nz + right.x * nx) * speed * n;
    wishZ = (fwd.z * nz + right.z * nx) * speed * n;
    const targetYaw = Math.atan2(wishX, wishZ);
    let dy = ((targetYaw - player.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    player.yaw += dy * Math.min(1, dt * 14);
  }
  const accel = player.grounded ? 14 : 5.5;
  player.vel.x = lerp(player.vel.x, wishX, Math.min(1, dt * accel));
  player.vel.z = lerp(player.vel.z, wishZ, Math.min(1, dt * accel));

  // moving platform carry
  if (player.standingOn && player.standingOn.moving) {
    player.pos.x += player.standingOn.dx;
    player.pos.z += player.standingOn.dz;
    player.pos.y += player.standingOn.dy;
  }

  // jump (coyote time + input buffer)
  player.coyote -= dt; player.jumpBuffer -= dt;
  if (player.grounded) player.coyote = 0.13;
  if (player.jumpBuffer > 0 && (player.grounded || player.coyote > 0)) {
    player.vel.y = 9.4;
    player.grounded = false; player.coyote = 0; player.jumpBuffer = 0;
    player.squash = -0.35; // stretch
    AudioSys.sfx('jump');
    burst(player.pos.x, player.pos.y + 0.1, player.pos.z, 0xeed9a4, 8, 1.4, 1.2);
  }
  player.vel.y -= 24 * dt;
  player.vel.y = Math.max(player.vel.y, -26);

  player.pos.x += player.vel.x * dt;
  player.pos.z += player.vel.z * dt;
  player.pos.y += player.vel.y * dt;
  // keep the hero on the map
  const rr = Math.hypot(player.pos.x, player.pos.z);
  if (rr > 78) { player.pos.x *= 78 / rr; player.pos.z *= 78 / rr; }

  // circle colliders (pillars, rocks, gate, ring…)
  for (const c of circleColliders) {
    if (!c.enabled) continue;
    if (player.pos.y > c.top - 0.25) continue; // standing above it
    const dx = player.pos.x - c.x, dz = player.pos.z - c.z;
    const d = Math.hypot(dx, dz), min = c.r + 0.34;
    if (d < min && d > 0.0001) {
      player.pos.x = c.x + (dx / d) * min;
      player.pos.z = c.z + (dz / d) * min;
    }
  }

  // ground
  const wasGrounded = player.grounded;
  const fallSpeed = player.vel.y;
  const g = groundHeightAt(player.pos.x, player.pos.z, player.pos.y);
  if (player.pos.y <= g.y + 0.02 && player.vel.y <= 0.5) {
    if (!wasGrounded && fallSpeed < -6) {
      player.squash = 0.42;
      burst(player.pos.x, g.y + 0.12, player.pos.z, 0xeed9a4, 10, 1.8, 1.4);
    }
    player.pos.y = g.y;
    player.vel.y = 0;
    player.grounded = true;
    player.standingOn = g.platform;
  } else {
    player.grounded = false;
    player.standingOn = null;
  }

  // water = lose a heart, back to checkpoint
  if (player.pos.y < WATER_Y + 0.28 && terrainH(player.pos.x, player.pos.z) < WATER_Y + 0.1) {
    AudioSys.sfx('splash');
    burst(player.pos.x, WATER_Y + 0.25, player.pos.z, 0x7fd4d9, 34, 2.8, 4.2);
    player.iframes = 1.6;
    if (!loseHeart('water')) respawnAtCheckpoint();
    return;
  }

  // hero mesh: position, facing, squash & limb swing
  heroGroup.position.copy(player.pos);
  heroGroup.rotation.y = player.yaw;
  const hSpeed = Math.hypot(player.vel.x, player.vel.z);
  if (player.grounded && hSpeed > 0.6) player.runPhase += dt * hSpeed * 1.55;
  const swing = player.grounded ? Math.sin(player.runPhase) * clamp(hSpeed / 7, 0, 1.25) * 0.75 : 0.55;
  const L = player.limbs;
  if (L.armL) L.armL.rotation.x = swing;
  if (L.armR) L.armR.rotation.x = -swing;
  if (L.legL) L.legL.rotation.x = -swing;
  if (L.legR) L.legR.rotation.x = swing;
  player.squash = lerp(player.squash, 0, Math.min(1, dt * 11));
  const stretch = player.grounded ? 0 : clamp(player.vel.y * 0.012, -0.12, 0.16);
  const sy = 1 - player.squash * 0.45 + stretch;
  heroGroup.scale.set(1 + player.squash * 0.3, sy, 1 + player.squash * 0.3);
  // bob while running
  player.mesh.position.y = player.grounded && hSpeed > 0.6
    ? Math.abs(Math.sin(player.runPhase)) * 0.07 : 0;
  // i-frame blink
  player.iframes -= dt;
  heroGroup.visible = player.iframes > 0 ? (Math.floor(performance.now() / 90) % 2 === 0) : true;

  // ---- pickups & interactions ----
  const px = player.pos.x, pz = player.pos.z, py = player.pos.y + 0.65;
  for (const k of keyItems) {
    if (!k.taken && dist2d(px, pz, k.x, k.z) < 1.25 && Math.abs(py - k.y) < 1.6)
      collectKey(k);
  }
  for (const c of coinItems) {
    if (!c.taken && dist2d(px, pz, c.x, c.z) < 0.95 && Math.abs(py - c.y) < 1.35) {
      c.taken = true; c.mesh.visible = false;
      state.coins++; state.score += 10;
      AudioSys.sfx('coin');
      burst(c.x, c.y, c.z, 0xf6c453, 10, 1.7, 2.4);
      updateHUD();
    }
  }
  for (const h of heartItems) {
    if (!h.taken && dist2d(px, pz, h.x, h.z) < 1.0 && Math.abs(py - h.y) < 1.4) {
      h.taken = true; h.mesh.visible = false;
      if (state.hearts < 3) { state.hearts++; toast('Heart restored ♥'); }
      else { state.score += 40; toast('Full hearts — bonus +40'); }
      AudioSys.sfx('heart');
      burst(h.x, h.y, h.z, 0xef5d75, 18, 2, 3);
      updateHUD();
    }
  }
  for (const c of chestItems) {
    if (!c.opened && dist2d(px, pz, c.x, c.z) < 1.45 && Math.abs(player.pos.y - c.y) < 1.6) {
      c.opened = true; state.chests++; state.score += 60; state.coins += 5;
      AudioSys.sfx('chest');
      burst(c.x, c.y + 0.9, c.z, 0xf6c453, 36, 3, 4.4);
      toast('Treasure! +5 coins, +60 score ✦');
      updateHUD();
    }
  }
  for (const cp of checkpoints) {
    if (dist2d(px, pz, cp.x, cp.z) < 2.3 && Math.abs(player.pos.y - cp.y) < 2.2) {
      if (!cp.active || state.checkpoint.x !== cp.x) {
        const firstTime = !cp.active;
        cp.active = true;
        state.checkpoint = { x: cp.x + 0.9, z: cp.z + 0.9 };
        cp.cloth.material = mat('flagOn', 0xef7d63);
        if (firstTime) {
          AudioSys.sfx('checkpoint');
          burst(cp.x, cp.y + 1.9, cp.z, 0xffa63b, 20, 2, 3);
          toast(`Checkpoint — ${cp.label} 🔥`);
        }
      }
    }
  }
  // Sun Gate
  gateHintCooldown -= dt;
  if (!state.gateOpen && dist2d(px, pz, GATE.x, GATE.z) < 4.6) {
    if (state.keys >= 3) openGate();
    else if (gateHintCooldown <= 0) {
      gateHintCooldown = 5;
      toast(`The Sun Gate needs 3 Sun Keys — you have ${state.keys}/3`);
    }
  }
  // win: reach the lighthouse beacon
  if (state.gateOpen && dist2d(px, pz, LIGHTHOUSE.x, LIGHTHOUSE.z) < 3.1 &&
      Math.abs(player.pos.y - terrainH(LIGHTHOUSE.x, LIGHTHOUSE.z)) < 3) {
    winGame();
  }
}

function updateEnemies(dt, t) {
  for (const e of enemies) {
    if (!e.alive) continue;
    e.t += e.dir * e.speed * dt;
    if (e.t > 1) { e.t = 1; e.dir = -1; }
    if (e.t < 0) { e.t = 0; e.dir = 1; }
    const ease = e.t; // steady patrol, turn at the ends
    e.x = lerp(e.a.x, e.b.x, ease);
    e.z = lerp(e.a.z, e.b.z, ease);
    e.y = terrainH(e.x, e.z);
    const vx = (e.b.x - e.a.x) * e.dir, vz = (e.b.z - e.a.z) * e.dir;
    e.mesh.position.set(e.x, e.y + Math.abs(Math.sin(t * (e.kind === 'golem' ? 3.2 : 7) + e.phase)) * (e.kind === 'golem' ? 0.06 : 0.05), e.z);
    e.mesh.rotation.y = Math.atan2(vx, vz) + (e.kind === 'crab' ? Math.PI / 2 : 0);
    // golem arm swing / crab scuttle wobble
    e.mesh.rotation.z = Math.sin(t * (e.kind === 'golem' ? 3.2 : 9) + e.phase) * 0.045;
    e.flash -= dt;
    e.mesh.traverse(o => {
      if (o.isMesh && o.material.emissive) {
        if (e.flash > 0) { o.material.emissive.setHex(0xffffff); o.material.emissiveIntensity = 0.75; }
        else if (o.material.userData._e !== undefined) {
          o.material.emissive.setHex(o.material.userData._e);
          o.material.emissiveIntensity = o.material.userData._ei;
        }
      }
    });

    if (state.mode !== 'playing') continue;
    const d = dist2d(player.pos.x, player.pos.z, e.x, e.z);
    if (d < e.radius + 0.36) {
      const feetAbove = player.pos.y - e.y;
      if (player.vel.y < -1.2 && feetAbove > e.height * 0.45) {
        // stomp!
        e.hp--;
        player.vel.y = 8.6;
        player.grounded = false;
        AudioSys.sfx('stomp');
        burst(e.x, e.y + e.height * 0.7, e.z, e.kind === 'golem' ? 0x9b958a : 0xe4573d, 26, 3, 3.6);
        if (e.hp <= 0) {
          e.alive = false; e.mesh.visible = false;
          state.stomps++; state.score += e.kind === 'golem' ? 100 : 25;
          toast(e.kind === 'golem' ? 'The golem crumbles! +100' : 'Crab stomped! +25', 1800);
          if (e.kind === 'crab' && Math.random() < 0.5) {
            // crabs sometimes drop a heart where they fell
            const y = terrainH(e.x, e.z) + 0.55;
            const mesh = templates.heart.clone(true);
            mesh.position.set(e.x, y, e.z); scene.add(mesh);
            heartItems.push({ x: e.x, y: y + 0.3, z: e.z, mesh, taken: false, baseY: y });
          }
          updateHUD();
        } else {
          e.flash = 0.25;
          e.mesh.scale.setScalar(0.88);
          toast('The golem cracks — stomp it once more!', 2000);
        }
      } else if (feetAbove < e.height * 0.85) {
        hurtPlayer(e.x, e.z);
      }
    }
  }
}

function updateWorld(dt, t) {
  if (waterMat) waterMat.uniforms.uTime.value = t;
  for (const c of clouds) {
    c.position.x += c.userData.speed * dt;
    if (c.position.x > 110) c.position.x = -110;
  }
  for (const s of swayers) s.obj.rotation.z = s.base + Math.sin(t * 0.9 + s.phase) * 0.022;
  for (const f of flames) {
    const s = 1 + Math.sin(t * 11 + f.position.x * 7) * 0.16;
    f.scale.set(s, 1 + Math.sin(t * 13) * 0.22, s);
  }
  if (boatMesh) {
    boatMesh.position.y = WATER_Y - 0.12 + Math.sin(t * 1.1) * 0.09;
    boatMesh.rotation.z = Math.sin(t * 0.9) * 0.045;
    boatMesh.rotation.x = Math.cos(t * 0.7) * 0.03;
  }
  if (beaconBeam) beaconBeam.rotation.y = t * (state.mode === 'won' ? 1.6 : 0.55);
  if (beaconLight) beaconLight.intensity = 26 + Math.sin(t * 2.2) * 7;

  // moving platforms (ping-pong with eased ends, pauses via sine)
  for (const p of movingPlatforms) {
    const ph = ((t / p.period + p.phase) % 1 + 1) % 1;
    const k = 0.5 - 0.5 * Math.cos(ph * Math.PI * 2);
    const nx = lerp(p.from.x, p.to.x, k);
    const ny = lerp(p.from.y, p.to.y, k);
    const nz = lerp(p.from.z, p.to.z, k);
    p.dx = nx - p.x; p.dy = ny - p.top; p.dz = nz - p.z;
    p.x = nx; p.z = nz; p.top = ny;
    p.mesh.position.set(nx, ny, nz);
  }

  // keys / coins / hearts spin & bob
  for (const k of keyItems) {
    if (k.taken) continue;
    k.group.position.y = k.baseY + Math.sin(t * 2.1 + k.x) * 0.14;
    k.group.rotation.y = t * 1.8;
  }
  for (const c of coinItems) {
    if (c.taken) continue;
    c.mesh.rotation.y = t * 3 + c.x;
    c.mesh.position.y = c.baseY + Math.sin(t * 2.6 + c.x * 1.7 + c.z) * 0.07;
  }
  for (const h of heartItems) {
    if (h.taken) continue;
    h.mesh.rotation.y = t * 2.2;
    h.mesh.position.y = h.baseY + Math.sin(t * 2.4 + h.x) * 0.09;
  }
  // chest lids
  for (const c of chestItems) {
    if (c.opened && c.openT < 1) {
      c.openT = Math.min(1, c.openT + dt * 2.4);
      const e = 1 - Math.pow(1 - c.openT, 3);
      if (c.lid) c.lid.rotation.x = -1.85 * e;
      else c.mesh.scale.setScalar(1 + Math.sin(e * Math.PI) * 0.12);
    }
  }
  // Sun Gate opening animation: doors slide apart (or whole gate sinks)
  if (state.gateOpen && state.gateProgress < 1) {
    state.gateProgress = Math.min(1, state.gateProgress + dt * 0.55);
    const e = state.gateProgress;
    if (gateDoors.length >= 2) {
      for (const d of gateDoors) {
        const side = d.name.toLowerCase().includes('l') ? -1 : 1;
        d.position.x = (d.userData.homeX ?? side * 1.5) + side * e * 1.45;
      }
    } else if (gateGroup) {
      gateGroup.position.y = terrainH(GATE.x, GATE.z) - e * 3.4;
    }
    if (Math.random() < 0.35)
      burst(GATE.x + randRange(-1.6, 1.6), terrainH(GATE.x, GATE.z) + randRange(0.4, 2.6),
        GATE.z + randRange(-1.6, 1.6), 0xffd97a, 3, 1.2, 1.6);
  }
  updateParticles(dt);
}

function updateCamera(dt, t) {
  if (state.mode === 'menu' || state.mode === 'loading') {
    const a = t * 0.055;
    camera.position.set(Math.cos(a) * 37, 15.5 + Math.sin(t * 0.13) * 2.2, Math.sin(a) * 37);
    camera.lookAt(-4, 2.2, -2);
    return;
  }
  const desired = new THREE.Vector3(
    player.pos.x, player.pos.y + 1.55, player.pos.z);
  camTarget.lerp(desired, Math.min(1, dt * 7));
  const cx = camTarget.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist;
  const cz = camTarget.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist;
  let cy = camTarget.y + Math.sin(camPitch) * camDist;
  cy = Math.max(cy, terrainH(cx, cz) + 0.7, WATER_Y + 0.9);
  const pos = new THREE.Vector3(cx, cy, cz);
  camera.position.lerp(pos, Math.min(1, dt * 6.5));
  camera.lookAt(camTarget);
}

function updateCompass() {
  const o = currentObjective();
  const dx = o.x - player.pos.x, dz = o.z - player.pos.z;
  const d = Math.hypot(dx, dz);
  const fwd = { x: -Math.sin(camYaw), z: -Math.cos(camYaw) };
  const right = { x: Math.cos(camYaw), z: -Math.sin(camYaw) };
  const ang = Math.atan2((dx * right.x + dz * right.z) / (d || 1),
                         (dx * fwd.x + dz * fwd.z) / (d || 1));
  $('compass-arrow').style.transform = `rotate(${ang}rad)`;
  $('compass-label').textContent = o.label;
  $('compass-dist').textContent = `${Math.round(d)} m`;
}

/* ============================== main loop ============================== */
const clock = new THREE.Clock();
let elapsed = 0;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (state.mode !== 'paused') {
    elapsed += dt;
    if (state.mode === 'playing') {
      state.time += dt;
      updatePlayer(dt);
      $('hud-time').textContent = fmtTime(state.time);
      updateCompass();
    }
    if (state.mode === 'playing' || state.mode === 'menu' ||
        state.mode === 'won' || state.mode === 'lost' || state.mode === 'loading') {
      updateEnemies(state.mode === 'playing' ? dt : dt * 0.6, elapsed);
      updateWorld(dt, elapsed);
      if (heroGroup && state.mode !== 'playing') {
        heroGroup.position.copy(player.pos);
        heroGroup.rotation.y = player.yaw;
        heroGroup.visible = true;
      }
    }
    updateCamera(dt, elapsed);
  }
  renderer.render(scene, camera);
}

/* ============================== test hooks ============================== */
window.__game = {
  state, player, enemies, renderer, scene, camera,
  get ready() { return state.ready; },
  assets: { loaded: loadedAssets, fallbacks: fallbackAssets },
  snapshot() {
    return {
      mode: state.mode, keys: state.keys, coins: state.coins,
      hearts: state.hearts, score: state.score, gateOpen: state.gateOpen,
      time: Math.round(state.time * 10) / 10,
      player: { x: +player.pos.x.toFixed(2), y: +player.pos.y.toFixed(2), z: +player.pos.z.toFixed(2) },
      objective: currentObjective().label,
    };
  },
  start() { if (state.ready) startGame(); },
  teleport(x, z) {
    player.pos.set(x, Math.max(terrainH(x, z), WATER_Y) + 0.2, z);
    player.vel.set(0, 0, 0);
    camTarget.set(x, player.pos.y + 1.5, z);
    camera.position.set(x + Math.sin(camYaw) * 10, player.pos.y + 5, z + Math.cos(camYaw) * 10);
  },
  giveKey() {
    const next = keyItems.find(k => !k.taken);
    if (next) collectKey(next);
    return state.keys;
  },
  openGate() { state.keys = 3; updateHUD(); openGate(); },
  win() { if (state.mode === 'playing') { openGate(); winGame(); } },
  hurt() { player.iframes = 0; hurtPlayer(player.pos.x + 1, player.pos.z); },
  terrainH,
};

/* ============================== boot ============================== */
(async function boot() {
  const loader = new GLTFLoader();
  let done = 0;
  await Promise.all(ASSET_NAMES.map(async name => {
    await loadAsset(name, loader);
    done++;
    $('load-note').textContent = `Loading island treasures… ${done}/${ASSET_NAMES.length}`;
  }));
  // remember original emissive for enemy hit-flash restore
  buildWorld();
  for (const e of enemies) e.mesh.traverse(o => {
    if (o.isMesh && o.material.emissive) {
      o.material.userData._e = o.material.emissive.getHex();
      o.material.userData._ei = o.material.emissiveIntensity;
    }
  });
  resetGame();
  state.mode = 'menu';
  state.ready = true;
  $('loading').classList.add('hidden');
  const btn = $('btn-start');
  btn.disabled = false;
  btn.textContent = 'Set sail →';
  $('load-note').textContent = fallbackAssets.length
    ? '3D props modelled in Blender by Muse · sound generated live, no files'
    : 'All Blender props loaded · sound generated live, no files';
  console.info(`[Dune & Tide] ready. GLB assets: ${loadedAssets.length}, placeholders: ${fallbackAssets.length}` +
    (fallbackAssets.length ? ` (${fallbackAssets.join(', ')})` : ''));
})();
animate();
