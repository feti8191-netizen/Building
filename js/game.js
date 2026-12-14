import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const $ = id => document.getElementById(id);
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a2748);
scene.fog = new THREE.Fog(0x2a2748, 16, 34);

const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
const CAM_HOME = new THREE.Vector3(5.4, 4.6, 7.4);
camera.position.copy(CAM_HOME);

/* ---------- lights: dusk ---------- */
scene.add(new THREE.HemisphereLight(0x8d90c9, 0x4a3a30, 0.75));
const moon = new THREE.DirectionalLight(0xbcc4ff, 0.85);
moon.position.set(-6, 9, 4);
moon.castShadow = true;
moon.shadow.mapSize.set(1024, 1024);
moon.shadow.camera.left = -6; moon.shadow.camera.right = 6;
moon.shadow.camera.top = 6; moon.shadow.camera.bottom = -6;
scene.add(moon);
const warmFill = new THREE.PointLight(0xffb36b, 12, 18, 1.8);
warmFill.position.set(0, 3.4, 2.5);
scene.add(warmFill);

/* ---------- sky: stars + crescent ---------- */
{
  const n = 700, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, e = Math.random() * 0.9 + 0.12, r = 30;
    pos.set([Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xfff3d6, size: 0.09, sizeAttenuation: true, fog: false })));
  const cres = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.15, 40),
    new THREE.MeshBasicMaterial({ color: 0xf7e3b0, fog: false }));
  const bite = new THREE.Mesh(new THREE.CircleGeometry(1.0, 40),
    new THREE.MeshBasicMaterial({ color: 0x2a2748, fog: false }));
  bite.position.set(0.42, 0.22, 0.01);
  cres.add(disc, bite);
  cres.position.set(-9.5, 8.2, -14);
  scene.add(cres);
  // ground disc far below the diorama
  const ground = new THREE.Mesh(new THREE.CircleGeometry(26, 48),
    new THREE.MeshStandardMaterial({ color: 0x35315c, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.34;
  ground.receiveShadow = true;
  scene.add(ground);
}

/* ---------- audio: generated chimes ---------- */
let audio = null, muted = false;
function ensureAudio() {
  if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
  if (audio.state === 'suspended') audio.resume();
}
function tone(freq, t0, dur, vol = 0.16, type = 'sine') {
  if (!audio || muted) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(audio.destination);
  o.start(t0); o.stop(t0 + dur + 0.05);
}
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];
const sfx = {
  date(combo) { if (!audio) return; const t = audio.currentTime; const f = SCALE[Math.min(combo, 7)];
    tone(f, t, 0.5, 0.15); tone(f * 2, t, 0.28, 0.05); },
  lantern() { if (!audio) return; const t = audio.currentTime;
    [392, 523.25, 659.25, 783.99].forEach((f, i) => tone(f, t + i * 0.09, 1.1, 0.13)); },
  win() { if (!audio) return; const t = audio.currentTime;
    [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.51].forEach((f, i) => tone(f, t + i * 0.16, 1.2, 0.14)); },
  lose() { if (!audio) return; const t = audio.currentTime;
    [392, 349.23, 293.66].forEach((f, i) => tone(f, t + i * 0.22, 0.9, 0.12, 'triangle')); },
};

/* ---------- world ---------- */
const loader = new GLTFLoader();
const world = new THREE.Group();
scene.add(world);

// Lantern definitions in Three.js coords (x, z on floor). Blender (x,y) -> three (x,-y).
const LANTERNS = [
  { kind: 'hang', x: 0,     z: -1.05, name: 'the centre lantern' },
  { kind: 'hang', x: -1.75, z: -1.7,  name: 'the left lantern' },
  { kind: 'hang', x: 1.75,  z: -1.7,  name: 'the right lantern' },
  { kind: 'floor', x: -2.05, z: 1.15, name: 'the west floor lantern' },
  { kind: 'floor', x: 2.05,  z: 1.15, name: 'the east floor lantern' },
];
const DATE_SPOTS = [
  [-2.45, 0.25], [-1.5, 1.75], [-0.55, 0.85], [0.75, 1.9], [1.65, 0.7], [2.5, -0.35],
  [-2.5, -1.15], [-0.95, -0.35], [1.05, -0.5], [-0.85, 2.5], [-1.95, 2.35], [2.35, 2.2],
];
const OBSTACLES = [ // x, z, radius
  [0, -0.35, 0.92],      // coffee table
  [-2.15, -0.55, 0.52],  // palm pot
  [2.32, -0.3, 0.38],    // small plant
  [-1.35, 0.55, 0.44],   // floor cushion olive
  [1.4, 0.6, 0.44],      // floor cushion clay
  [-1.95, 1.55, 0.34],   // books
];

const lanternObjs = [], dateObjs = [];
let player, playerLight, playerGlow;
const particles = [];

function makePlayer() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.21, 28, 22),
    new THREE.MeshStandardMaterial({ color: 0xfff3da, emissive: 0xffc978, emissiveIntensity: 0.85, roughness: 0.4 }));
  body.position.y = 0.34; body.castShadow = true;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.24, 24),
    new THREE.MeshStandardMaterial({ color: 0xc05f3c, roughness: 0.7 }));
  cap.position.y = 0.58; cap.rotation.z = 0.14; cap.castShadow = true;
  const sash = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.045, 12, 28),
    new THREE.MeshStandardMaterial({ color: 0x6b7c4f, roughness: 0.8 }));
  sash.rotation.x = Math.PI / 2.25; sash.position.y = 0.3;
  playerGlow = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 18),
    new THREE.MeshBasicMaterial({ color: 0xffcf8a, transparent: true, opacity: 0.16, depthWrite: false }));
  playerGlow.position.y = 0.36;
  playerLight = new THREE.PointLight(0xffc978, 7, 5.5, 1.9);
  playerLight.position.y = 0.55;
  g.add(body, cap, sash, playerGlow, playerLight);
  g.position.set(0, 0, 2.3);
  scene.add(g);
  return g;
}

function makeDate(x, z, i) {
  const g = new THREE.Group();
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.13),
    new THREE.MeshStandardMaterial({ color: 0xd98a3d, emissive: 0xff9d2e, emissiveIntensity: 0.9, roughness: 0.3, metalness: 0.35 }));
  gem.scale.y = 1.55; gem.castShadow = true;
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.27, 18, 14),
    new THREE.MeshBasicMaterial({ color: 0xffb36b, transparent: true, opacity: 0.14, depthWrite: false }));
  g.add(gem, halo);
  g.position.set(x, 0.42, z);
  scene.add(g);
  return { group: g, gem, x, z, taken: false, phase: i * 1.37 };
}

function burst(x, y, z, color = 0xffcf8a, n = 22) {
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 }));
    m.position.set(x, y, z);
    const a = Math.random() * Math.PI * 2, sp = 0.7 + Math.random() * 1.5;
    particles.push({ m, vx: Math.cos(a) * sp, vy: 1.2 + Math.random() * 1.6, vz: Math.sin(a) * sp, life: 0.85 });
    scene.add(m);
  }
}

async function loadWorld() {
  // GLB props are stored base64-encoded (.glb.b64) so the repo stays text-only;
  // decode to an ArrayBuffer and parse with GLTFLoader.
  const loadGLB = async path => {
    const b64 = (await (await fetch(path)).text()).replace(/\s/g, '');
    const bin = atob(b64), buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return loader.parseAsync(buf.buffer, '');
  };
  const [set, hang, floor] = await Promise.all([
    loadGLB('assets/majlis-set.glb.b64'),
    loadGLB('assets/lantern.glb.b64'),
    loadGLB('assets/floor-lantern.glb.b64'),
  ]);
  set.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  world.add(set.scene);

  // Blender centre lantern sits at three (0, ~2.35, -1.05); floor-left at (-2.05, 0, 1.15).
  const hangOrigin = new THREE.Vector3(0, 0, -1.05);
  const floorOrigin = new THREE.Vector3(-2.05, 0, 1.15);
  for (const L of LANTERNS) {
    const src = L.kind === 'hang' ? hang.scene : floor.scene;
    const origin = L.kind === 'hang' ? hangOrigin : floorOrigin;
    const obj = src.clone(true);
    obj.position.set(L.x - origin.x, 0, L.z - origin.z);
    const glowMats = [];
    obj.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true;
        if (/glow/i.test(o.name)) {
          o.material = new THREE.MeshStandardMaterial({
            color: 0x8a7a5f, emissive: 0xffa63d, emissiveIntensity: 0.04, roughness: 0.5 });
          glowMats.push(o.material);
        }
      }
    });
    const light = new THREE.PointLight(0xffb36b, 0, 6.5, 1.8);
    light.position.set(L.x, L.kind === 'hang' ? 2.3 : 0.45, L.z);
    scene.add(obj, light);
    // soft halo, grows when lit
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.55, 20, 16),
      new THREE.MeshBasicMaterial({ color: 0xffbe78, transparent: true, opacity: 0, depthWrite: false }));
    halo.position.copy(light.position);
    scene.add(halo);
    lanternObjs.push({ ...L, obj, light, halo, glowMats, lit: false, glowT: 0 });
  }
  DATE_SPOTS.forEach(([x, z], i) => dateObjs.push(makeDate(x, z, i)));
  player = makePlayer();
}

/* ---------- game state ---------- */
const S = {
  mode: 'menu', // menu | play | win | lose
  score: 0, dates: 0, lanterns: 0, timeLeft: 120, elapsed: 0,
  combo: 0, comboTimer: 0, bestCombo: 1,
};
const keys = {};
let joyVec = { x: 0, y: 0 };
const vel = new THREE.Vector3();

function fmt(t) { t = Math.max(0, Math.ceil(t)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; }
function hud() {
  $('hud-lanterns').textContent = `${S.lanterns} / 5`;
  $('hud-dates').textContent = `${S.dates} / 12`;
  $('hud-score').textContent = S.score;
  $('hud-time').textContent = fmt(S.timeLeft);
  $('chip-time').classList.toggle('urgent', S.timeLeft <= 20 && S.mode === 'play');
}
let toastTimer = 0;
function toast(msg) {
  const el = $('toast'); el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
}
function bumpCombo() {
  S.combo = S.comboTimer > 0 ? S.combo + 1 : 1;
  S.comboTimer = 4;
  S.bestCombo = Math.max(S.bestCombo, S.combo);
  if (S.combo >= 2) {
    const el = $('combo');
    el.textContent = `combo ×${S.combo} ✦`;
    el.classList.remove('hidden');
  }
  return S.combo;
}

function reset() {
  S.score = 0; S.dates = 0; S.lanterns = 0; S.timeLeft = 120; S.elapsed = 0;
  S.combo = 0; S.comboTimer = 0; S.bestCombo = 1;
  player.position.set(0, 0, 2.3); vel.set(0, 0, 0);
  for (const d of dateObjs) { d.taken = false; d.group.visible = true; }
  for (const L of lanternObjs) {
    L.lit = false; L.glowT = 0; L.light.intensity = 0; L.halo.material.opacity = 0;
    L.glowMats.forEach(m => m.emissiveIntensity = 0.04);
  }
  $('combo').classList.add('hidden');
  hud();
}
function start() {
  ensureAudio();
  reset();
  S.mode = 'play';
  $('card').classList.add('hidden');
  $('endcard').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if (matchMedia('(pointer: coarse)').matches) $('joy').classList.remove('hidden');
  toast('Gather the golden dates ✦ light every lantern');
}
function end(win) {
  S.mode = win ? 'win' : 'lose';
  if (win) { S.score += Math.ceil(S.timeLeft) * 10; sfx.win();
    lanternObjs.forEach(L => burst(L.x, L.kind === 'hang' ? 2.3 : 0.5, L.z, 0xffd9a0, 26));
  } else sfx.lose();
  hud();
  $('end-eyebrow').textContent = win ? 'The majlis glows' : 'Night has fallen';
  $('end-title').textContent = win ? 'Every lantern lit ✦' : 'So close, keeper…';
  $('end-text').textContent = win
    ? `Dates gathered, lanterns burning, gahwa still warm. You finished with ${fmt(S.timeLeft)} of dusk to spare (+${Math.ceil(S.timeLeft) * 10} time bonus).`
    : `You lit ${S.lanterns} of 5 lanterns and gathered ${S.dates} of 12 dates. The majlis believes in you — try again.`;
  $('end-score').textContent = S.score;
  $('end-time').textContent = fmt(S.elapsed);
  $('end-combo').textContent = `×${S.bestCombo}`;
  setTimeout(() => $('endcard').classList.remove('hidden'), win ? 900 : 350);
}
function checkWin() { if (S.lanterns === 5 && S.dates === 12) end(true); }

/* ---------- input ---------- */
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'Enter' && S.mode !== 'play') start();
});
addEventListener('keyup', e => keys[e.code] = false);

const joy = $('joy'), knob = $('joy-knob');
let joyId = null;
function joyMove(e) {
  const r = joy.getBoundingClientRect();
  let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const len = Math.hypot(dx, dy), max = r.width / 2 - 8;
  if (len > max) { dx *= max / len; dy *= max / len; }
  knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  joyVec = { x: dx / max, y: dy / max };
}
joy.addEventListener('pointerdown', e => { joyId = e.pointerId; joy.setPointerCapture(joyId); joyMove(e); });
joy.addEventListener('pointermove', e => { if (e.pointerId === joyId) joyMove(e); });
const joyEnd = () => { joyId = null; joyVec = { x: 0, y: 0 }; knob.style.transform = 'translate(-50%,-50%)'; };
joy.addEventListener('pointerup', joyEnd); joy.addEventListener('pointercancel', joyEnd);

$('btn-start').onclick = start;
$('btn-again').onclick = start;
$('btn-restart').onclick = () => { if (S.mode === 'play') start(); };
$('btn-mute').onclick = e => { muted = !muted; e.currentTarget.classList.toggle('off', muted); };

/* ---------- movement + collisions ---------- */
function stepPlayer(dt, t) {
  let ix = joyVec.x, iz = joyVec.y;
  if (keys.KeyA || keys.ArrowLeft) ix -= 1;
  if (keys.KeyD || keys.ArrowRight) ix += 1;
  if (keys.KeyW || keys.ArrowUp) iz -= 1;
  if (keys.KeyS || keys.ArrowDown) iz += 1;
  const len = Math.hypot(ix, iz);
  if (len > 1) { ix /= len; iz /= len; }
  const speed = (keys.ShiftLeft || keys.ShiftRight) ? 3.6 : 2.45;
  // camera-relative: screen up = away from camera (toward back wall)
  const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
  const wish = new THREE.Vector3()
    .addScaledVector(right, ix).addScaledVector(fwd, -iz).multiplyScalar(speed);
  vel.lerp(wish, 1 - Math.exp(-dt * 9));
  player.position.addScaledVector(vel, dt);

  const p = player.position;
  // round base bounds
  const r = Math.hypot(p.x, p.z);
  if (r > 2.82) { p.x *= 2.82 / r; p.z *= 2.82 / r; }
  // sofa block (back centre)
  if (p.z < -0.92 && Math.abs(p.x) < 1.85) p.z = -0.92;
  // round obstacles
  for (const [ox, oz, orad] of OBSTACLES) {
    const dx = p.x - ox, dz = p.z - oz, d = Math.hypot(dx, dz), min = orad + 0.2;
    if (d > 0.0001 && d < min) { p.x = ox + dx / d * min; p.z = oz + dz / d * min; }
  }
  // bob + face travel
  const moving = vel.length();
  p.y = Math.abs(Math.sin(t * (moving > 0.3 ? 9 : 2.2))) * (moving > 0.3 ? 0.07 : 0.03);
  if (moving > 0.25) {
    const target = Math.atan2(vel.x, vel.z);
    let diff = target - player.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    player.rotation.y += diff * Math.min(1, dt * 10);
  }
  playerGlow.scale.setScalar(1 + Math.sin(t * 3.2) * 0.08);
  // sparkle trail while hurrying
  if (moving > 2.6 && Math.random() < 0.5) burst(p.x, 0.25, p.z, 0xffd9a0, 1);
}

function interactions() {
  const p = player.position;
  for (const d of dateObjs) {
    if (!d.taken && Math.hypot(p.x - d.x, p.z - d.z) < 0.46) {
      d.taken = true; d.group.visible = false; S.dates++;
      const c = bumpCombo();
      S.score += 100 * c;
      sfx.date(c);
      burst(d.x, 0.55, d.z, 0xffb36b, 18);
      toast(S.dates === 12 ? 'All 12 dates gathered ✦' : `Golden date ${S.dates} of 12`);
      hud(); checkWin();
    }
  }
  for (const L of lanternObjs) {
    if (!L.lit && Math.hypot(p.x - L.x, p.z - L.z) < 1.25) {
      L.lit = true; S.lanterns++;
      const c = bumpCombo();
      S.score += 250 * c;
      sfx.lantern();
      burst(L.x, L.kind === 'hang' ? 2.3 : 0.5, L.z, 0xffcf8a, 30);
      toast(S.lanterns === 5 ? 'Every lantern is lit ✦' : `You lit ${L.name} (${S.lanterns} of 5)`);
      hud(); checkWin();
    }
  }
}

/* ---------- main loop ---------- */
const clock = new THREE.Clock();
let camAngle = 0;
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  if (S.mode === 'menu') {
    camAngle += dt * 0.07;
    camera.position.set(Math.sin(camAngle) * 8.6, 4.4, Math.cos(camAngle) * 8.6);
    camera.lookAt(0, 0.9, -0.2);
  } else {
    // gentle follow: lean toward player, keep diorama framed
    const px = player ? player.position.x * 0.32 : 0;
    const pz = player ? player.position.z * 0.18 : 0;
    camera.position.lerp(new THREE.Vector3(CAM_HOME.x + px, CAM_HOME.y, CAM_HOME.z + pz), 1 - Math.exp(-dt * 2.5));
    camera.lookAt(px * 0.7, 0.85, -0.25 + pz * 0.5);
  }

  if (S.mode === 'play') {
    S.elapsed += dt; S.timeLeft -= dt;
    if (S.comboTimer > 0) { S.comboTimer -= dt; if (S.comboTimer <= 0) { S.combo = 0; $('combo').classList.add('hidden'); } }
    stepPlayer(dt, t);
    interactions();
    hud();
    if (S.timeLeft <= 0) { S.timeLeft = 0; end(false); }
  } else if (player) {
    player.position.y = Math.abs(Math.sin(t * 2.2)) * 0.03;
  }

  // dates idle animation
  for (const d of dateObjs) {
    if (d.taken) continue;
    d.group.position.y = 0.42 + Math.sin(t * 2.4 + d.phase) * 0.07;
    d.gem.rotation.y = t * 1.8 + d.phase;
  }
  // lantern glow ease-in + flicker
  for (const L of lanternObjs) {
    if (L.lit && L.glowT < 1) L.glowT = Math.min(1, L.glowT + dt * 1.6);
    const flick = 1 + Math.sin(t * 11 + L.x * 7) * 0.05 + Math.sin(t * 23 + L.z * 5) * 0.03;
    L.light.intensity = 16 * L.glowT * flick;
    L.halo.material.opacity = 0.15 * L.glowT;
    L.glowMats.forEach(m => m.emissiveIntensity = 0.04 + 2.4 * L.glowT);
  }
  // particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const q = particles[i];
    q.life -= dt;
    q.vy -= 2.6 * dt;
    q.m.position.x += q.vx * dt; q.m.position.y += q.vy * dt; q.m.position.z += q.vz * dt;
    q.m.material.opacity = Math.max(0, q.life / 0.85);
    if (q.life <= 0) { scene.remove(q.m); particles.splice(i, 1); }
  }
  renderer.render(scene, camera);
}

loadWorld()
  .then(() => { $('loading').classList.add('hidden'); hud(); animate(); })
  .catch(err => { $('loading').textContent = 'The majlis could not load — check your connection and refresh.'; console.error(err); });

/* test hooks (used by automated play-testing) */
window.__game = {
  state: () => ({ mode: S.mode, score: S.score, dates: S.dates, lanterns: S.lanterns,
    timeLeft: S.timeLeft, combo: S.combo, bestCombo: S.bestCombo,
    player: player ? [player.position.x, player.position.z] : null, lit: lanternObjs.map(l=>l.lit) }),
  start,
  teleport: (x, z) => { if (player) player.position.set(x, 0, z); },
  spots: { dates: DATE_SPOTS, lanterns: LANTERNS.map(l => [l.x, l.z]) },
};
