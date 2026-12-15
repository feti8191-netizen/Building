import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { runVela } from './vela.js';
import { ASSETS } from './assets-data.js';

/* ============ data ============ */
const CROPS = {
  wheat:    { icon:'🌾', name:'Wheat',    grow:5,  thirsty:false, blurb:'Grows anywhere. Your first friend.' },
  carrot:   { icon:'🥕', name:'Carrot',   grow:8, thirsty:true,  blurb:'Loves water. Watered carrots yield double.' },
  berry:    { icon:'🫐', name:'Berry',    grow:11, thirsty:true,  blurb:'Slow, sweet, worth 3.' },
  sunbloom: { icon:'🌻', name:'Sunbloom', grow:13, thirsty:true,  blurb:'Each bloom has petals. Harvest the biggest bloom for a petal bonus.' },
  melon:    { icon:'🍈', name:'Moonmelon',grow:15, thirsty:true,  blurb:'Mature melons touching each other merge: yield = cluster².' },
  reed:     { icon:'🎋', name:'Crystal reed', grow:10, thirsty:false, blurb:'Reeds grow to heights 1–9. Harvest in rising order for chain bonuses.' },
};
const TECH = [
  { id:'carrot',   icon:'🥕', name:'Carrot seeds',   cost:{wheat:10}, desc:'Unlock carrots — and the idea of conditions: water when dry.' },
  { id:'field4',   icon:'▦',  name:'Field 4×4',      cost:{wheat:20}, desc:'A bigger field. Loops start to shine.' },
  { id:'berry',    icon:'🫐', name:'Berry seeds',    cost:{carrot:12}, desc:'Unlock berries. Lists will help you remember the good rows.' },
  { id:'speed1',   icon:'💨', name:'Swift rotors',   cost:{wheat:30,carrot:10}, desc:'Drone actions 60% faster.' },
  { id:'field5',   icon:'▦',  name:'Field 5×5',      cost:{berry:15}, desc:'More land, more loops.' },
  { id:'sunbloom', icon:'🌻', name:'Sunbloom seeds', cost:{berry:20}, desc:'Unlock sunblooms — find the maximum with code.' },
  { id:'melon',    icon:'🍈', name:'Moonmelon seeds',cost:{sunbloom:25}, desc:'Unlock moonmelons — neighbours that merge into giants.' },
  { id:'field6',   icon:'▦',  name:'Field 6×6',      cost:{melon:20}, desc:'A serious farm now.' },
  { id:'reed',     icon:'🎋', name:'Crystal reeds',  cost:{melon:30}, desc:'Unlock reeds — sorting, the farmer way.' },
  { id:'speed2',   icon:'🚀', name:'Turbo rotors',   cost:{reed:40}, desc:'Drone actions twice as fast again.' },
  { id:'field8',   icon:'▦',  name:'Field 8×8',      cost:{reed:80,sunbloom:40}, desc:'The full valley. Automate everything.' },
];
const LESSONS = [
 { id:'l1', title:'First flight', concept:'commands', crop:'wheat', goal:3,
   body:`Your drone understands Vela. Each line is one command. <code>plant("wheat")</code> sows, <code>can_harvest()</code> asks a question, <code>harvest()</code> collects. Wheat needs a few seconds to grow — <code>wait(6)</code> lets time pass.`,
   code:`// Lesson 1 — First flight\nplant("wheat")\nfly_east()\nplant("wheat")\nfly_east()\nplant("wheat")\nwait(6)\nfly_west()\nfly_west()\nharvest()\nfly_east()\nharvest()\nfly_east()\nharvest()\nsay("First harvest done!")\n`,
   hint:'Run the starter code, then make it harvest a second row too.' },
 { id:'l2', title:'Rows with repeat', concept:'loops', crop:'wheat', goal:12,
   body:`Typing every step is for humans. <code>repeat 3 times { }</code> and <code>repeat i from 0 through 2 { }</code> do the boring part. The field wraps around: fly east past the edge and you arrive on the west side.`,
   code:`// Lesson 2 — Rows with repeat\nrepeat 3 times {\n  repeat 3 times {\n    plant("wheat")\n    fly_east()\n  }\n  fly_south()\n}\nwait(6)\nrepeat 3 times {\n  repeat 3 times {\n    harvest()\n    fly_east()\n  }\n  fly_south()\n}\n`,
   hint:'Nested repeats make a grid. Try repeat i from 0 through 2 and say(i).' },
 { id:'l3', title:'Water when dry', concept:'conditions', crop:'carrot', goal:6, needs:'carrot',
   body:`Carrots are thirsty. <code>water_here()</code> returns 0 (dry) to 1 (soaked). Decide with <code>when</code>: <code>when water_here() < 0.5 { water() }</code>. That is a condition — code that chooses.`,
   code:`// Lesson 3 — Water when dry\ntend() ==> {\n  when crop_here() is empty {\n    plant("carrot")\n  }\n  when water_here() < 0.5 {\n    water()\n  }\n  when can_harvest() {\n    harvest()\n  }\n}\nrepeat 40 times {\n  repeat 9 times {\n    tend()\n    fly_east()\n  }\n  fly_south()\n}\n`,
   hint:'Unlock carrot seeds in the Tech tree first (10 wheat).' },
 { id:'l4', title:'Functions are recipes', concept:'functions', crop:'wheat', goal:25,
   body:`<code>name() ==> { }</code> defines a function — a recipe you can reuse. <code>:=</code> binds a value that never changes; <code><-</code> is for values that flow. Give your drone a <code>sweep()</code> recipe and call it forever with <code>loop { }</code>.`,
   code:`// Lesson 4 — Functions are recipes\ncrop := "wheat"\nharvested <- 0\ntile_work() ==> {\n  when can_harvest() {\n    harvest()\n    harvested <- harvested + 1\n  }\n  when crop_here() is empty {\n    plant(crop)\n  }\n}\nsweep() ==> {\n  repeat field_size() times {\n    repeat field_size() times {\n      tile_work()\n      fly_east()\n    }\n    fly_south()\n  }\n}\nrepeat 6 times {\n  sweep()\n  say("harvested so far:", harvested)\n}\n`,
   hint:'Press Stop any time. loop { sweep() } farms forever.' },
 { id:'l5', title:'Lists remember', concept:'lists', crop:'berry', goal:9, needs:'berry',
   body:`A list <code>[1, 2, 3]</code> remembers many values. <code>append(list, value)</code> adds, <code>len(list)</code> counts, <code>repeat x in list { }</code> visits each. Record where berries ripened, then revisit only those tiles.`,
   code:`// Lesson 5 — Lists remember\nripe_rows <- []\nrepeat y from 0 through 2 {\n  repeat 3 times {\n    when crop_here() is empty { plant("berry") }\n    when water_here() < 0.5 { water() }\n    fly_east()\n  }\n  fly_south()\n}\nwait(12)\nrepeat y from 0 through 2 {\n  repeat 3 times {\n    when can_harvest() {\n      append(ripe_rows, y)\n      harvest()\n    }\n    fly_east()\n  }\n  fly_south()\n}\nsay("ripe rows were:", ripe_rows)\nsay("total berries:", len(ripe_rows))\n`,
   hint:'Unlock berry seeds first. Berries take ~14s and love water.' },
 { id:'l6', title:'Find the biggest bloom', concept:'maximum', crop:'sunbloom', goal:30, needs:'sunbloom',
   body:`Every sunbloom grows a different number of petals — <code>petals_here()</code> counts them. Harvesting the field's biggest bloom pays its petals. Scan first, remember the best with <code><-</code>, then go back and take it. That is finding a maximum.`,
   code:`// Lesson 6 — Find the biggest bloom\nbest <- 0\nbest_x <- 0\nbest_y <- 0\nrepeat y from 0 through 2 {\n  repeat x from 0 through 2 {\n    when crop_here() is empty { plant("sunbloom") }\n    when water_here() < 0.5 { water() }\n    fly_east()\n  }\n  fly_south()\n}\nwait(14)\nrepeat y from 0 through 2 {\n  repeat x from 0 through 2 {\n    when petals_here() > best {\n      best <- petals_here()\n      best_x <- x\n      best_y <- y\n    }\n    fly_east()\n  }\n  fly_south()\n}\nsay("biggest bloom:", best, "petals at", best_x, best_y)\n// fly home (wrap-around helps), then to the winner\nrepeat 3 times { fly_south() }\nrepeat best_y times { fly_south() }\nrepeat best_x times { fly_east() }\nharvest()\n`,
   hint:'Scanning before acting is a superpower. petal bonus only for the true maximum.' },
 { id:'l7', title:'Melons that merge', concept:'neighbours', crop:'melon', goal:16, needs:'melon',
   body:`Moonmelons are social: mature melons touching each other merge, and harvesting one pays <b>cluster²</b> — 4 touching melons pay 16. Plant a solid block, water it, wait, then take one melon and collect the whole family.`,
   code:`// Lesson 7 — Melons that merge\nrepeat 3 times {\n  repeat 3 times {\n    when crop_here() is empty { plant("melon") }\n    when water_here() < 0.5 { water() }\n    fly_east()\n  }\n  fly_south()\n}\nwait(16)\nharvest()\nsay("one melon, whole family paid")\n`,
   hint:'A 2×2 block pays 4, 3×3 pays 9, a full 5×5 pays 25. Bigger blocks, bigger squares.' },
 { id:'l8', title:'Sorting reeds', concept:'sorting', crop:'reed', goal:30, needs:'reed',
   body:`Crystal reeds grow to heights 1–9 (<code>height_here()</code>). Harvest them in rising order and each pays its height as a chain bonus; break the order and the chain resets. Scan heights into a list, then repeatedly take the smallest remaining — that is sorting.`,
   code:`// Lesson 8 — Sorting reeds\nrepeat 3 times {\n  repeat 3 times {\n    when crop_here() is empty { plant("reed") }\n    fly_east()\n  }\n  fly_south()\n}\nwait(11)\nheights <- []\nrepeat 3 times {\n  repeat 3 times {\n    append(heights, height_here())\n    fly_east()\n  }\n  fly_south()\n}\nsay("heights:", heights)\nsay("now harvest smallest-first for the chain bonus")\n`,
   hint:'Starter code scans. Extend it: loop 9 times, find min height tile, fly there, harvest.' },
];
const EXAMPLES = {
 'example-forever.vel': `// The forever farmer — press Stop when rich\nwork() ==> {\n  when can_harvest() { harvest() }\n  when crop_here() is empty { plant("wheat") }\n}\nloop {\n  repeat field_size() times {\n    repeat field_size() times {\n      work()\n      fly_east()\n    }\n    fly_south()\n  }\n}\n`,
 'example-smart.vel': `// Smart mixed farm (unlock crops first)\nbest_crop() ==> {\n  when has_crop("berry") { -> "berry" }\n  when has_crop("carrot") { -> "carrot" }\n  -> "wheat"\n}\nloop {\n  repeat field_size() times {\n    repeat field_size() times {\n      when can_harvest() { harvest() }\n      when crop_here() is empty { plant(best_crop()) }\n      when water_here() < 0.4 { water() }\n      fly_east()\n    }\n    fly_south()\n  }\n}\n`,
};

/* ============ state ============ */
const SAVE_KEY = 'vela-harvest-v1';
let S = load() || {
  res:{wheat:0,carrot:0,berry:0,sunbloom:0,melon:0,reed:0},
  owned:{}, field:3, files:{'main.vel':LESSONS[0].code, ...EXAMPLES},
  activeFile:'main.vel', lessonDone:{}, stats:{}, sound:true, seenIntro:false,
};
let tiles = [], drone = {x:0,y:0,px:0,py:0}, running=false, stopFlag=false, lastReed=0, lessonBaseline={};
function load(){ try{ return JSON.parse(localStorage.getItem(SAVE_KEY)); }catch{ return null; } }
function save(){ try{ localStorage.setItem(SAVE_KEY, JSON.stringify(S)); }catch{} }
function fieldSize(){ return S.field; }
function makeTiles(){ tiles = Array.from({length:fieldSize()*fieldSize()},()=>({crop:null,growth:0,water:0.4,petals:0,height:0})); }
makeTiles();
const tileAt=(x,y)=>tiles[((y%fieldSize())+fieldSize())%fieldSize()*fieldSize()+(((x%fieldSize())+fieldSize())%fieldSize())];
const here=()=>tileAt(drone.x,drone.y);
function hasCrop(c){ return c==='wheat' || !!S.owned[c]; }

/* ============ audio ============ */
let AC=null, musicTimer=null;
function audio(){ if(!AC) AC=new (window.AudioContext||window.webkitAudioContext)(); if(AC.state==='suspended')AC.resume(); return AC; }
function tone(f,d=0.12,type='sine',g=0.06,when=0){ if(!S.sound)return; try{ const ac=audio(),o=ac.createOscillator(),gn=ac.createGain(); o.type=type;o.frequency.value=f; gn.gain.setValueAtTime(g,ac.currentTime+when); gn.gain.exponentialRampToValueAtTime(0.0001,ac.currentTime+when+d); o.connect(gn).connect(ac.destination); o.start(ac.currentTime+when); o.stop(ac.currentTime+when+d+0.02);}catch{} }
const sfx={ plant:()=>tone(320,.1,'triangle'), water:()=>tone(520,.18,'sine',.04), harvest:()=>{tone(660,.1,'triangle');tone(880,.14,'triangle',.06,.07);}, error:()=>tone(160,.25,'sawtooth',.04), unlock:()=>[523,659,784,1046].forEach((f,i)=>tone(f,.18,'triangle',.06,i*.09)), move:()=>tone(240,.05,'sine',.015) };
function startMusic(){ if(musicTimer||!S.sound)return; const notes=[262,330,392,494,392,330]; let i=0; musicTimer=setInterval(()=>{ if(S.sound) tone(notes[i++%notes.length],1.4,'sine',0.018); },1600); }

/* ============ three scene ============ */
const canvas=document.getElementById('scene');
const renderer=new THREE.WebGLRenderer({canvas,antialias:true});
const scene=new THREE.Scene();
scene.background=new THREE.Color(0xbfe3f2); scene.fog=new THREE.Fog(0xcfe8dd,26,60);
const camera=new THREE.PerspectiveCamera(46,1,0.1,120);
let camAngle=0.7, camDist=13.5, camH=10.5;
const sun=new THREE.DirectionalLight(0xfff2d8,2.6); sun.position.set(8,14,6); sun.castShadow=true;
sun.shadow.mapSize.set(1024,1024); sun.shadow.camera.left=-14;sun.shadow.camera.right=14;sun.shadow.camera.top=14;sun.shadow.camera.bottom=-14;
scene.add(sun, new THREE.HemisphereLight(0xdff2ff,0x8a9a6a,1.1));
renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
const ground=new THREE.Mesh(new THREE.CircleGeometry(30,48), new THREE.MeshStandardMaterial({color:0x9db877,roughness:1}));
ground.rotation.x=-Math.PI/2; ground.position.y=-0.32; ground.receiveShadow=true; scene.add(ground);

const models={};
async function loadModels(){
  const loader=new GLTFLoader();
  await Promise.all(Object.entries(ASSETS).map(async([name,b64])=>{
    try{
      const bin=atob(b64); const buf=new Uint8Array(bin.length);
      for(let i=0;i<bin.length;i++)buf[i]=bin.charCodeAt(i);
      const gltf=await loader.parseAsync(buf.buffer,'');
      gltf.scene.traverse(o=>{ if(o.isMesh){o.castShadow=true;o.receiveShadow=true;} });
      models[name]=gltf.scene;
    }catch(e){ console.warn('asset failed',name,e); }
  }));
}
function fallback(color,h=0.8){ const m=new THREE.Mesh(new THREE.ConeGeometry(0.32,h,7),new THREE.MeshStandardMaterial({color,roughness:.8})); m.position.y=h/2;m.castShadow=true; const g=new THREE.Group();g.add(m);return g; }
function cloneModel(name,fallbackColor,h){
  if(models[name]) return models[name].clone(true);
  return fallback(fallbackColor,h);
}
let worldGroup=new THREE.Group(), cropGroup=new THREE.Group(), droneMesh=null, rotorSpin=[];
function tilePos(x,y){ const n=fieldSize(); return [x-(n-1)/2, y-(n-1)/2]; }
function buildWorld(){
  scene.remove(worldGroup,cropGroup); worldGroup=new THREE.Group(); cropGroup=new THREE.Group();
  const n=fieldSize();
  const soilA=new THREE.MeshStandardMaterial({color:0x8a6748,roughness:1});
  const soilB=new THREE.MeshStandardMaterial({color:0x7d5c40,roughness:1});
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const [px,pz]=tilePos(x,y);
    const t=new THREE.Mesh(new THREE.BoxGeometry(0.94,0.3,0.94),(x+y)%2?soilA:soilB);
    t.position.set(px,-0.15,pz); t.receiveShadow=true; t.userData.tile=[x,y];
    worldGroup.add(t);
  }
  // fence ring + props
  const half=n/2+0.6;
  for(let i=-Math.floor(half);i<=Math.floor(half);i++){
    for(const [px,pz,ry] of [[i,-half,0],[i,half,0],[-half,i,Math.PI/2],[half,i,Math.PI/2]]){
      const f=cloneModel('fence',0xa97c50,0.5); f.position.set(px,0,pz); f.rotation.y=ry; worldGroup.add(f);
    }
  }
  const barn=cloneModel('barn',0xc96f4a,2); barn.position.set(-half-2.6,0,-half-1.5); barn.rotation.y=0.5; barn.scale.setScalar(1.5); worldGroup.add(barn);
  const well=cloneModel('well',0x9a938a,0.9); well.position.set(half+1.8,0,-half+0.5); worldGroup.add(well);
  for(const [px,pz,s] of [[half+3.2,half-1,1.0],[-half-2.6,half+1.2,0.9],[half+1.6,half+3,0.8],[-half-3.6,-1,1.1],[2.5,-half-3.6,0.95]]){
    const tr=cloneModel('tree',0x5d7a42,2); tr.position.set(px,0,pz); tr.scale.setScalar(s); worldGroup.add(tr);
  }
  for(let i=0;i<5;i++){ const c=cloneModel('cloud',0xffffff,0.6); c.position.set(-12+i*6,7.5+(i%3),-9+(i%2)*5); c.scale.setScalar(1.6); c.userData.cloud=true; worldGroup.add(c); }
  scene.add(worldGroup,cropGroup);
  if(droneMesh) scene.remove(droneMesh);
  droneMesh=cloneModel('drone',0x6b7f4e,0.6); scene.add(droneMesh);
  rotorSpin=[]; droneMesh.traverse(o=>{ if(/rotor|prop/i.test(o.name)) rotorSpin.push(o); });
  refreshCrops(true);
}
const CROP_MODEL={wheat:'wheat',carrot:'carrot',berry:'berry',sunbloom:'sunbloom',melon:'melon',reed:'reed'};
const CROP_COLOR={wheat:0xe3a72f,carrot:0xe07b39,berry:0x7a5fa8,sunbloom:0xf2c230,melon:0x7fae5a,reed:0x4fa8a0};
let cropMeshes={};
function refreshCrops(force=false){
  const n=fieldSize();
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const t=tileAt(x,y), key=x+','+y, sig=t.crop? t.crop+':'+Math.min(3,Math.floor(t.growth*4)) : '';
    if(!force && cropMeshes[key]?.sig===sig) {
      if(cropMeshes[key]){ const s=0.3+0.7*Math.min(1,t.growth); cropMeshes[key].mesh.scale.setScalar(s); }
      continue;
    }
    if(cropMeshes[key]) cropGroup.remove(cropMeshes[key].mesh);
    delete cropMeshes[key];
    if(!t.crop) continue;
    const mesh = t.growth<0.3 ? cloneModel('sprout',0x7fae5a,0.35) : cloneModel(CROP_MODEL[t.crop],CROP_COLOR[t.crop],0.8);
    const [px,pz]=tilePos(x,y); mesh.position.set(px,0,pz);
    mesh.rotation.y=((x*7+y*13)%10)/10;
    mesh.scale.setScalar(0.3+0.7*Math.min(1,t.growth));
    cropGroup.add(mesh); cropMeshes[key]={mesh,sig};
  }
  // water tint (only when bucket changes)
  worldGroup.children.forEach(m=>{ if(m.userData.tile){ const t=tileAt(...m.userData.tile); const wet=t.water>0.55; if(m.userData.wet!==wet){ m.userData.wet=wet; if(!m.userData.ownMat){m.material=m.material.clone();m.userData.ownMat=true;} m.material.color.setHex(wet?0x5f4630:(m.userData.tile[0]+m.userData.tile[1])%2?0x8a6748:0x7d5c40); } } });
}

/* particles */
const bursts=[];
function burst(x,y,color=0xf2c230){
  const [px,pz]=tilePos(x,y); const N=26, pos=new Float32Array(N*3), vel=[];
  for(let i=0;i<N;i++){ pos.set([px,0.7,pz],i*3); vel.push([(Math.random()-.5)*2.4,Math.random()*2.6+1,(Math.random()-.5)*2.4]); }
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.BufferAttribute(pos,3));
  const p=new THREE.Points(g,new THREE.PointsMaterial({color,size:0.11,transparent:true}));
  scene.add(p); bursts.push({p,vel,life:0});
}

/* camera controls */
let dragging=false,lastPX=0,lastPY=0;
canvas.addEventListener('pointerdown',e=>{dragging=true;lastPX=e.clientX;lastPY=e.clientY;});
addEventListener('pointerup',()=>dragging=false);
addEventListener('pointermove',e=>{ if(!dragging)return; camAngle-=(e.clientX-lastPX)*0.006; camH=Math.max(5,Math.min(18,camH+(e.clientY-lastPY)*0.03)); lastPX=e.clientX;lastPY=e.clientY; });
canvas.addEventListener('wheel',e=>{ e.preventDefault(); camDist=Math.max(8,Math.min(26,camDist+e.deltaY*0.02)); },{passive:false});

let dayT=0.25, lastT=performance.now();
function animate(now){
  requestAnimationFrame(animate);
  const dt=Math.min(0.25,(now-lastT)/1000); lastT=now;
  dayT=(dayT+dt/150)%1;
  const ang=dayT*Math.PI*2, elev=Math.sin(ang);
  sun.position.set(Math.cos(ang)*16,Math.max(3,elev*16),7);
  sun.intensity=1.4+Math.max(0,elev)*1.5;
  scene.background.setHSL(0.55,0.55,0.62+Math.max(0,elev)*0.16);
  document.getElementById('hud-season').textContent = elev>0.55?'☀ Midday':elev>0.1?'🌤 Morning':'🌅 Golden hour';
  // growth (game speed scales time itself while a program runs)
  const gdt=dt*(running?speedMult():1);
  let changed=false;
  for(const t of tiles){
    t.water=Math.max(0,t.water-gdt*0.012);
    if(t.crop && t.growth<1){
      const c=CROPS[t.crop];
      const rate=(c.thirsty && t.water<0.3)?0.4:1;
      t.growth=Math.min(1,t.growth+gdt*rate/c.grow); changed=true;
    }
  }
  if(changed) refreshCrops();
  // drone follow
  const [tx,tz]=tilePos(drone.x,drone.y);
  drone.px+=(tx-drone.px)*Math.min(1,dt*7); drone.py+=(tz-drone.py)*Math.min(1,dt*7);
  if(droneMesh){
    droneMesh.position.set(drone.px,1.15+Math.sin(now*0.003)*0.07,drone.py);
    droneMesh.rotation.z=Math.sin(now*0.002)*0.04;
    rotorSpin.forEach((r,i)=>r.rotation.y+=dt*(running?38:14)*(i%2?1:-1));
  }
  worldGroup.children.forEach(m=>{ if(m.userData.cloud){ m.position.x+=dt*0.35; if(m.position.x>16)m.position.x=-16; } });
  for(let i=bursts.length-1;i>=0;i--){ const b=bursts[i]; b.life+=dt;
    const pos=b.p.geometry.attributes.position;
    for(let j=0;j<b.vel.length;j++){ b.vel[j][1]-=dt*5; pos.setXYZ(j,pos.getX(j)+b.vel[j][0]*dt,pos.getY(j)+b.vel[j][1]*dt,pos.getZ(j)+b.vel[j][2]*dt); }
    pos.needsUpdate=true; b.p.material.opacity=1-b.life/0.9;
    if(b.life>0.9){ scene.remove(b.p); bursts.splice(i,1); }
  }
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(canvas.width!==w*devicePixelRatio||canvas.height!==h*devicePixelRatio){ renderer.setSize(w,h,false); renderer.setPixelRatio(Math.min(1.5,devicePixelRatio)); camera.aspect=w/h; camera.updateProjectionMatrix(); }
  camera.position.set(Math.sin(camAngle)*camDist,camH,Math.cos(camAngle)*camDist);
  camera.lookAt(0,0,0);
  renderer.render(scene,camera);
}

/* ============ UI ============ */
const $=id=>document.getElementById(id);
function toast(msg,ms=2600){ const t=$('toast'); t.textContent=msg; t.classList.remove('hidden'); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.add('hidden'),ms); }
function log(msg,cls=''){ const c=$('console'); const d=document.createElement('div'); d.className=cls; d.textContent=msg; c.appendChild(d); c.scrollTop=c.scrollHeight; while(c.children.length>120)c.firstChild.remove(); }
function renderResources(){
  $('resources').innerHTML=Object.entries(CROPS).map(([k,c])=>`<span class="res" title="${c.name}">${c.icon} ${S.res[k]||0}</span>`).join('');
  $('hud-field').textContent=`Field ${fieldSize()}×${fieldSize()}`;
  $('hud-pos').textContent=`Drone ${drone.x},${drone.y}`;
  const t=here();
  $('hud-tile').textContent=t.crop?`${CROPS[t.crop].icon} ${t.crop} ${Math.floor(t.growth*100)}% · 💧${Math.round(t.water*100)}%`:`soil · 💧${Math.round(t.water*100)}%`;
}
function costText(cost){ return Object.entries(cost).map(([k,v])=>`${CROPS[k].icon}${v}`).join(' '); }
function canAfford(cost){ return Object.entries(cost).every(([k,v])=>(S.res[k]||0)>=v); }
function renderTech(){
  $('tech-list').innerHTML='';
  for(const t of TECH){
    const owned=!!S.owned[t.id];
    const d=document.createElement('div'); d.className='tech'+(owned?' owned':'');
    d.innerHTML=`<div class="ic">${t.icon}</div><div><h3>${t.name}</h3><p>${t.desc}</p></div>`;
    const b=document.createElement('button'); b.className='buy';
    b.innerHTML=owned?'Owned ✓':`<span class="cost">${costText(t.cost)}</span>`;
    b.disabled=owned||!canAfford(t.cost);
    b.onclick=()=>buyTech(t);
    d.appendChild(b); $('tech-list').appendChild(d);
  }
}
function buyTech(t){
  if(!canAfford(t.cost)||S.owned[t.id])return;
  for(const [k,v] of Object.entries(t.cost)) S.res[k]-=v;
  S.owned[t.id]=true;
  if(t.id.startsWith('field')){ S.field=parseInt(t.id.slice(5)); makeTiles(); drone.x=0;drone.y=0; buildWorld(); }
  sfx.unlock(); toast(`Unlocked: ${t.name}`); log(`✦ Unlocked ${t.name}`,'ok');
  save(); renderAll();
}
function renderLessons(){
  $('lesson-list').innerHTML='';
  LESSONS.forEach((l,i)=>{
    const locked=l.needs && !S.owned[l.needs];
    const b=document.createElement('button'); b.className='lesson'+(S.lessonDone[l.id]?' done':'');
    b.innerHTML=`<div class="n">${S.lessonDone[l.id]?'✓':i+1}</div><div><h3>${l.title}</h3><p>${l.concept} · goal: harvest ${l.goal} ${CROPS[l.crop].icon}</p></div><span class="tag">${locked?'🔒 tech':S.lessonDone[l.id]?'done':''}</span>`;
    b.onclick=()=>showLesson(l);
    $('lesson-list').appendChild(b);
  });
}
let currentLesson=LESSONS[0];
function showLesson(l){
  currentLesson=l;
  $('lesson-detail').innerHTML=`<h2>${l.title}</h2><p>${l.body}</p>
    <div class="goal">🎯 Goal: harvest ${l.goal} ${CROPS[l.crop].icon} ${l.crop} ${S.lessonDone[l.id]?'— done ✓':''}</div>
    <p><b>Hint:</b> ${l.hint}</p>
    <pre>${escapeHtml(l.code)}</pre>
    <button class="primary" id="lesson-load">Load starter code & run</button>`;
  $('lesson-load').onclick=()=>{
    S.files['lesson.vel']=l.code; S.activeFile='lesson.vel';
    lessonBaseline[l.id]=S.stats[l.crop]||0;
    save(); renderFiles(); setEditor(l.code); switchPane('code'); document.body.dataset.tab='code';
    toast('Starter code loaded — press Run ▶');
  };
}
function escapeHtml(s){ return s.replace(/&/g,'&amp;').replace(/</g,'&lt;'); }

/* editor */
const editor=$('editor'), highlight=$('highlight'), gutter=$('gutter');
let currentLine=0;
function setEditor(code){ editor.value=code; paintEditor(); }
function paintEditor(){
  const code=editor.value;
  const lines=code.split('\n');
  gutter.innerHTML=lines.map((_,i)=>i+1===currentLine?`<span class="cur">${i+1}</span>`:i+1).join('\n');
  highlight.innerHTML=lines.map((ln,i)=>{
    const ci=ln.indexOf('//');
    const codePart=ci>=0?ln.slice(0,ci):ln, comPart=ci>=0?ln.slice(ci):'';
    let h=escapeHtml(codePart)
      .replace(/(&quot;[^&]*?&quot;|"[^"]*")/g,'<span class="str">$1</span>')
      .replace(/\b(when|else|unless|until|loop|repeat|from|through|to|times|in|is|and|or|not|stop|next|true|false|nil|empty)\b/g,'<span class="kw">$1</span>')
      .replace(/\b(\d+\.?\d*)\b/g,'<span class="num">$1</span>')
      .replace(/\b([a-z_][a-z0-9_]*)(?=\()/g,'<span class="fn">$1</span>')
      + (comPart?`<span class="com">${escapeHtml(comPart)}</span>`:'');
    return i+1===currentLine?`<span class="curline">${h||' '}</span>`:h;
  }).join('\n')+'\n';
  highlight.scrollTop=editor.scrollTop; highlight.scrollLeft=editor.scrollLeft; gutter.scrollTop=editor.scrollTop;
}
editor.addEventListener('input',()=>{ S.files[S.activeFile]=editor.value; save(); paintEditor(); });
editor.addEventListener('scroll',paintEditor);
editor.addEventListener('keydown',e=>{
  if(e.key==='Tab'){ e.preventDefault(); const s=editor.selectionStart; editor.setRangeText('  ',s,editor.selectionEnd,'end'); editor.dispatchEvent(new Event('input')); }
  if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){ e.preventDefault(); runCode(); }
});
function renderFiles(){
  const ft=$('file-tabs'); ft.innerHTML='';
  for(const name of Object.keys(S.files)){
    const b=document.createElement('button'); b.textContent=name; b.className=name===S.activeFile?'active':'';
    b.onclick=()=>{ S.activeFile=name; save(); renderFiles(); setEditor(S.files[name]); };
    ft.appendChild(b);
  }
  const add=document.createElement('button'); add.textContent='+ file';
  add.onclick=()=>{ let n=Object.keys(S.files).length+1, name=`farm-${n}.vel`; while(S.files[name])name=`farm-${++n}.vel`;
    S.files[name]='// new Vela program\nsay("hello, farm")\n'; S.activeFile=name; save(); renderFiles(); setEditor(S.files[name]); };
  ft.appendChild(add);
}
function switchPane(name){
  document.querySelectorAll('#panel-tabs button').forEach(b=>b.classList.toggle('active',b.dataset.pane===name));
  document.querySelectorAll('.pane').forEach(p=>p.classList.toggle('active',p.id==='pane-'+name));
}
document.querySelectorAll('#panel-tabs button').forEach(b=>b.onclick=()=>switchPane(b.dataset.pane));
document.querySelectorAll('#mobile-tabs button').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('#mobile-tabs button').forEach(x=>x.classList.toggle('active',x===b));
  document.body.dataset.tab=b.dataset.tab;
  if(b.dataset.tab==='learn')switchPane('learn');
  if(b.dataset.tab==='code')switchPane('code');
});

/* docs */
$('docs').innerHTML=`
<h2>Drone commands</h2>
<table>
<tr><td><code>fly_north()</code> <code>fly_south()</code><br><code>fly_east()</code> <code>fly_west()</code></td><td>Move one tile. The field wraps around the edges.</td></tr>
<tr><td><code>plant("wheat")</code></td><td>Sow a crop you have unlocked: wheat, carrot, berry, sunbloom, melon, reed.</td></tr>
<tr><td><code>water()</code></td><td>Soak this tile. Thirsty crops grow slowly when dry.</td></tr>
<tr><td><code>harvest()</code></td><td>Collect a mature crop. Returns how much you got.</td></tr>
<tr><td><code>can_harvest()</code></td><td>true when the crop here is mature.</td></tr>
<tr><td><code>crop_here()</code></td><td>Crop name here, or nil when empty. Test: <code>crop_here() is empty</code></td></tr>
<tr><td><code>water_here()</code></td><td>0 dry … 1 soaked.</td></tr>
<tr><td><code>petals_here()</code> / <code>height_here()</code></td><td>Sunbloom petals / reed height on this tile.</td></tr>
<tr><td><code>pos_x()</code> <code>pos_y()</code> <code>field_size()</code></td><td>Where am I? How big is the field?</td></tr>
<tr><td><code>has_crop("berry")</code></td><td>Have I unlocked this crop?</td></tr>
<tr><td><code>wait(seconds)</code></td><td>Let time pass (crops keep growing).</td></tr>
<tr><td><code>say(...)</code></td><td>Print to the console.</td></tr>
</table>
<h2>Vela in one page</h2>
<table>
<tr><td><code>x := 5</code></td><td>Bind forever — x never changes.</td></tr>
<tr><td><code>x &lt;- 5</code></td><td>Mutable — x can flow: <code>x &lt;- x + 1</code></td></tr>
<tr><td><code>add(a, b) ==&gt; a + b</code></td><td>A function. Blocks use <code>-&gt; value</code> to return.</td></tr>
<tr><td><code>when cond { } else { }</code></td><td>Choose. Also <code>unless</code>.</td></tr>
<tr><td><code>repeat 3 times { }</code><br><code>repeat i from 0 through 2 { }</code><br><code>repeat x in list { }</code></td><td>Loops. <code>until cond { }</code> and <code>loop { }</code> too. <code>stop</code> breaks, <code>next</code> skips.</td></tr>
<tr><td><code>and or not</code> · <code>x in list</code> · <code>e is empty</code></td><td>Logic, Vela style.</td></tr>
<tr><td><code>[1, 2, 3]</code> <code>len(xs)</code> <code>append(xs, 4)</code> <code>xs[0]</code></td><td>Lists.</td></tr>
<tr><td><code>value |&gt; f()</code></td><td>Pipe a value into a function.</td></tr>
</table>
<p>Every program you write here is real Vela — the same syntax as the language itself. Ctrl+Enter runs.</p>`;

/* ============ farming logic ============ */
function speedMult(){ return (S.owned.speed2?3.2:S.owned.speed1?1.6:1) * (Number($('speed').value)/4); }
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function act(ms=260){ await delay(ms/speedMult()); if(stopFlag) throw new Error('__stopped__'); }
function clusterSize(x,y,crop,seen=new Set()){
  const key=x+','+y; if(seen.has(key))return 0; seen.add(key);
  const t=tileAt(x,y); if(t.crop!==crop||t.growth<1)return 0;
  return 1+clusterSize(x+1,y,crop,seen)+clusterSize(x-1,y,crop,seen)+clusterSize(x,y+1,crop,seen)+clusterSize(x,y-1,crop,seen);
}
function doHarvest(){
  const t=here(); if(!t.crop||t.growth<1)return 0;
  const crop=t.crop; let yield_=1;
  if(crop==='carrot') yield_=t.water>0.3?2:1;
  if(crop==='berry') yield_=3;
  if(crop==='sunbloom'){
    const max=Math.max(...tiles.filter(u=>u.crop==='sunbloom'&&u.growth>=1).map(u=>u.petals),0);
    yield_=t.petals>=max&&max>0?t.petals:1;
  }
  if(crop==='melon'){ const c=clusterSize(drone.x,drone.y,'melon'); yield_=c*c; }
  if(crop==='reed'){
    if(t.height>=lastReed){ yield_=1+t.height; lastReed=t.height; }
    else { yield_=1; lastReed=t.height; }
  }
  S.res[crop]=(S.res[crop]||0)+yield_;
  S.stats[crop]=(S.stats[crop]||0)+yield_;
  burst(drone.x,drone.y,CROP_COLOR[crop]); sfx.harvest();
  t.crop=null;t.growth=0;t.petals=0;t.height=0;
  refreshCrops(true); renderResources(); renderTech(); checkLessons(); save();
  return yield_;
}
function checkLessons(){
  for(const l of LESSONS){
    if(S.lessonDone[l.id])continue;
    const base=lessonBaseline[l.id]??0;
    if((S.stats[l.crop]||0)-base>=l.goal && lessonBaseline[l.id]!==undefined){
      S.lessonDone[l.id]=true; sfx.unlock();
      toast(`🎓 Lesson complete: ${l.title}!`); log(`🎓 Lesson complete: ${l.title}`,'ok');
      renderLessons(); save();
    }
  }
}
const builtins={
  fly_north:async()=>{ drone.y=(drone.y-1+fieldSize())%fieldSize(); sfx.move(); renderResources(); await act(); },
  fly_south:async()=>{ drone.y=(drone.y+1)%fieldSize(); sfx.move(); renderResources(); await act(); },
  fly_east: async()=>{ drone.x=(drone.x+1)%fieldSize(); sfx.move(); renderResources(); await act(); },
  fly_west: async()=>{ drone.x=(drone.x-1+fieldSize())%fieldSize(); sfx.move(); renderResources(); await act(); },
  plant:async(crop)=>{
    if(!CROPS[crop]) throw new Error(`unknown crop "${crop}" — try "wheat"`);
    if(!hasCrop(crop)) throw new Error(`"${crop}" is locked — unlock it in the Tech tree`);
    const t=here();
    if(!t.crop){ t.crop=crop;t.growth=0.01;t.petals=5+Math.floor(Math.random()*11);t.height=1+Math.floor(Math.random()*9); sfx.plant(); refreshCrops(true); }
    renderResources(); await act(200); return true;
  },
  water:async()=>{ here().water=1; sfx.water(); burst(drone.x,drone.y,0x6db3e8); refreshCrops(true); renderResources(); await act(220); return true; },
  harvest:async()=>{ const y=doHarvest(); await act(240); return y; },
  can_harvest:async()=>{ const t=here(); return !!t.crop&&t.growth>=1; },
  crop_here:async()=>here().crop,
  water_here:async()=>Math.round(here().water*100)/100,
  petals_here:async()=>here().crop==='sunbloom'?here().petals:0,
  height_here:async()=>here().crop==='reed'?here().height:0,
  pos_x:async()=>drone.x, pos_y:async()=>drone.y, field_size:async()=>fieldSize(),
  has_crop:async(c)=>hasCrop(c),
  wait:async(s=1)=>{ await act(Math.min(30,Math.max(0,s))*1000); return true; },
};

async function runCode(){
  if(running)return;
  running=true; stopFlag=false; lastReed=0;
  $('btn-run').disabled=true; $('btn-stop').disabled=false;
  audio(); startMusic();
  log('▶ Running '+S.activeFile+' …');
  try{
    await runVela(editor.value, builtins, {
      onLine:(ln)=>{ currentLine=ln; paintEditor(); },
      onSay:(txt)=>log(txt,'say'),
      shouldStop:()=>stopFlag,
    });
    log('✓ Done','ok');
  }catch(e){
    if(e.message==='__stopped__'||stopFlag) log('■ Stopped by farmer');
    else { sfx.error(); log(`✕ ${e.line?`line ${e.line}: `:''}${e.message}`,'err');
      if(e.line){ currentLine=e.line; paintEditor(); }
      log('  Tip: check the Vela guide tab — exact syntax matters, beautifully.','err'); }
  }
  currentLine=0; paintEditor();
  running=false; $('btn-run').disabled=false; $('btn-stop').disabled=true;
  save(); renderAll();
}
$('btn-run').onclick=runCode;
$('btn-stop').onclick=()=>{ stopFlag=true; };
$('speed').oninput=e=>$('speed-label').textContent=e.target.value+'×';
$('btn-clear-field').onclick=()=>{ makeTiles(); refreshCrops(true); renderResources(); toast('Field cleared'); };
$('btn-sound').onclick=()=>{ S.sound=!S.sound; save(); $('btn-sound').textContent=S.sound?'♪':'∅'; if(S.sound){audio();startMusic();} };
$('btn-reset').onclick=()=>{ if(confirm('Reset all Vela Harvest progress?')){ localStorage.removeItem(SAVE_KEY); location.reload(); } };
$('btn-help').onclick=()=>showIntro();
$('modal-close').onclick=()=>$('modal').classList.add('hidden');
function showIntro(){
  $('modal-body').innerHTML=`<h2>Vela <em>Harvest</em> ✦</h2>
  <p>Somewhere in the valley, a little drone woke up speaking one language: <b>Vela</b>.</p>
  <p>Write Vela code, press <b>Run</b>, and watch it farm. Harvests unlock bigger fields and new crops — and every crop teaches a new idea: conditions, loops, functions, lists, maximums, merging, sorting.</p>
  <p><code>x := 5</code> never changes · <code>x &lt;- 5</code> flows · <code>when</code> chooses · <code>repeat</code> works.</p>
  <p>Start with <b>Lesson 1</b> in the Lessons tab. Drag the farm to look around.</p>
  <button class="primary" onclick="document.getElementById('modal').classList.add('hidden')">Start farming</button>`;
  $('modal').classList.remove('hidden');
}
function renderAll(){ renderResources(); renderTech(); renderLessons(); }
document.body.dataset.tab='farm';
renderFiles(); setEditor(S.files[S.activeFile]||''); showLesson(currentLesson); renderAll();
$('btn-sound').textContent=S.sound?'♪':'∅';
loadModels().then(()=>{ buildWorld(); renderResources(); });
buildWorld();
requestAnimationFrame(animate);
setInterval(renderResources,1200);
if(!S.seenIntro){ S.seenIntro=true; save(); showIntro(); }
log('✦ Vela Harvest ready. Lesson 1 starter code is loaded — press Run.');
window.__velaHarvest={get S(){return S},tiles:()=>tiles,drone:()=>drone,runCode,builtins};
