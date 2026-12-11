// Núcleo do jogo: mundo, física, colisões, geração procedural com pooling
import * as THREE from 'three';
import {
  TH, CAR, RAMP, LOW_H, HIGH_BOT, HIGH_TOP, VB, disposeGroup, setGlowLevel,
  buildTrain, buildRamp, buildLowBarrier, buildHighBarrier, buildCoin,
  buildBuilding, buildStall, buildLamp, buildCharacter, animateCharacter,
} from './models.js';

export const LANES = [-2.6, 0, 2.6];
const PW = 0.42, PD = 0.35, PH = 2.0, PH_SLIDE = 0.9, OW = 1.15, COIN_R = 0.28;
const GRAV = 58, JUMP_V = 21, LANE_SPEED = 19;
const START_SPEED = 16, MAX_SPEED = 42, ACCEL = 0.22;
const ALERT_TIME = 4.5, SLIDE_TIME = 0.72;
const DLEN = 300, SLEEPER_SP = 2.8;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = (a) => a[(Math.random() * a.length) | 0];

class Pool {
  constructor(make) { this.make = make; this.free = new Array(); this.all = new Array(); }
  get() { let o = this.free.pop(); if (!o) { o = this.make(); this.all.push(o); } o.visible = true; return o; }
  put(o) { o.visible = false; this.free.push(o); }
  dispose() { this.all.forEach(disposeGroup); this.all = new Array(); this.free = new Array(); }
}

export class Game {
  constructor(canvas, hooks = {}) {
    this.hooks = hooks;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 320);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x777788, 1.1);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.8);
    this.sun.position.set(8, 24, 10);
    this.sun.target.position.set(0, 0, -14);
    const sc = this.sun.shadow.camera;
    sc.left = -22; sc.right = 22; sc.top = 34; sc.bottom = -34; sc.near = 1; sc.far = 80;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0008;
    this.scene.add(this.hemi, this.sun, this.sun.target);

    this.dyn = new THREE.Group();
    this.scene.add(this.dyn);

    this.quality = 'medio';
    this.weather = 'sol';
    this.state = 'menu';
    this.time = 0;
    this.shake = 0;
    this.obs = new Array(); this.coins = new Array(); this.decor = new Array(); this.peds = new Array();
    this.pools = {};
    this.coinPool = new Pool(() => { const m = buildCoin(); this.dyn.add(m); return m; });
    this.chaser = buildCharacter('guarda');
    this.chaser.visible = false;
    this.scene.add(this.chaser);
    this.chaserZ = 20;
    this.jetpackAuto = false;
    this.jetpackAvailT = 0;
    this.jetpackT = 0;
    this.makeSnow();
    this.p = {};
    this.resetPlayer();
    this.camPos = new THREE.Vector3(0, 8, 10);
    this.camLook = new THREE.Vector3(0, 1, -8);
  }

  setMap(theme) {
    this.theme = theme;
    this.clearRun();
    Object.values(this.pools).forEach((p) => p.dispose());
    this.pools = {};
    if (this.track) disposeGroup(this.track);
    if (this.scroll) { this.scroll.children.forEach((m) => m.geometry.dispose()); this.scroll.removeFromParent(); }
    this.decor.forEach((d) => disposeGroup(d.obj));
    this.decor = new Array();
    this.peds.forEach((pd) => disposeGroup(pd.obj));
    this.peds = new Array();
    this.buildTrack();
    this.buildDecor();
    this.buildPedestrians();
    this.applyAtmosphere();
    this.applyShadows();
  }

  setSkin(id) {
    if (this.player) disposeGroupKeepMats(this.player);
    this.skin = id;
    this.player = buildCharacter(id);
    this.player.scale.setScalar(1.08);
    this.jetpackMesh = new VB()
      .box(0.24, 0.65, 0.24, 0xd90429, -0.15, 1.15, 0.28)
      .box(0.24, 0.65, 0.24, 0xd90429, 0.15, 1.15, 0.28)
      .box(0.46, 0.18, 0.16, 0x2b2d42, 0, 1.2, 0.22)
      .box(0.16, 0.25, 0.16, 0xffbe0b, -0.15, 0.72, 0.28, true)
      .box(0.16, 0.25, 0.16, 0xffbe0b, 0.15, 0.72, 0.28, true)
      .build();
    this.jetpackMesh.visible = false;
    this.player.add(this.jetpackMesh);
    this.scene.add(this.player);
    this.applyShadows();
  }

  setWeather(w) { this.weather = w; if (this.theme) this.applyAtmosphere(); }

  setQuality(q) {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(q === 'baixo' ? Math.min(dpr, 1) * 0.6 : q === 'medio' ? Math.min(dpr, 1.25) : Math.min(dpr, 2));
    this.spawnDist = q === 'baixo' ? 140 : q === 'medio' ? 175 : 210;
    this.applyShadows();
    if (this.theme) {
      this.applyAtmosphere();
      this.decor.forEach((d) => { d.obj.visible = !(d.opt && q === 'baixo'); });
      this.peds.forEach((pd) => { pd.obj.visible = q !== 'baixo'; });
    }
    this.snowCount = q === 'baixo' ? 500 : q === 'medio' ? 1100 : 2000;
    this.snow.geometry.setDrawRange(0, this.snowCount);
  }

  applyShadows() {
    const on = this.quality === 'alto';
    if (this.renderer.shadowMap.enabled !== on) {
      this.renderer.shadowMap.enabled = on;
      this.scene.traverse((o) => { if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => (m.needsUpdate = true)); } });
    }
    this.sun.castShadow = on;
  }

  resize(w, h) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 72 : w / h < 1.2 ? 66 : 60;
    this.camera.updateProjectionMatrix();
  }

  applyAtmosphere() {
    const m = this.theme;
    const sky = new THREE.Color(m.sky), fog = new THREE.Color(m.fog);
    let hemi = 1.15, sun = 1.9, glow = 0.85, sunCol = 0xfff2dd;
    if (m.night) { hemi = 0.7; sun = 0.7; glow = 1; sunCol = 0xb9a8ff; }
    switch (this.weather) {
      case 'nublado': sky.lerp(new THREE.Color(0x8e98a4), 0.7); fog.lerp(new THREE.Color(0x9aa3ad), 0.7); hemi *= 0.8; sun *= 0.35; break;
      case 'neve': sky.lerp(new THREE.Color(0xd5dde6), 0.7); fog.lerp(new THREE.Color(0xe2e8ee), 0.75); hemi *= 0.95; sun *= 0.45; break;
      case 'noite': sky.lerp(new THREE.Color(0x070b22), 0.9); fog.lerp(new THREE.Color(0x0c1230), 0.9); hemi = 0.42; sun = 0.35; sunCol = 0x9fb4ff; glow = 1; break;
    }
    this.scene.background = sky;
    const far = this.quality === 'baixo' ? 130 : this.quality === 'medio' ? 175 : 220;
    this.scene.fog = new THREE.Fog(fog, far * 0.35, far);
    this.camera.far = far + 20; this.camera.updateProjectionMatrix();
    this.hemi.intensity = hemi * 1.3; this.hemi.color.set(0xffffff); this.hemi.groundColor.set(this.weather === 'noite' ? 0x222233 : 0x777788);
    this.sun.intensity = sun * 1.1; this.sun.color.set(sunCol);
    setGlowLevel(glow);
    this.snow.visible = this.weather === 'neve' || !!m.forceSnow;
  }

  buildTrack() {
    const m = this.theme;
    const vb = new VB();
    const L = 340, zc = -130;
    vb.box(240, 0.1, L, m.ground, 0, -0.08, zc);
    vb.box(8.6, 0.1, L, m.bed, 0, -0.01, zc);
    for (const s of [-1, 1]) {
      vb.box(3.7, 0.36, L, m.sidewalk, s * 6.15, 0.18, zc);
      vb.box(0.3, 0.42, L, m.curb, s * 4.35, 0.2, zc);
    }
    for (const x of LANES) for (const o of [-0.72, 0.72]) vb.box(0.13, 0.17, L, m.rail, x + o, 0.15, zc, !!m.railGlow);
    this.track = vb.build(false);
    this.track.children.forEach((c) => (c.receiveShadow = true));
    this.scene.add(this.track);

    this.scroll = new THREE.Group();
    const n = Math.ceil(240 / SLEEPER_SP);
    const sl = new THREE.InstancedMesh(new THREE.BoxGeometry(2.1, 0.1, 0.45), new THREE.MeshLambertMaterial({ color: m.sleeper }), n * 3);
    const tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(3.6, 0.03, 0.1), new THREE.MeshLambertMaterial({ color: new THREE.Color(m.sidewalk).multiplyScalar(0.78) }), n * 2);
    const mt = new THREE.Matrix4();
    let k = 0, j = 0;
    for (let i = 0; i < n; i++) {
      const z = 40 - i * SLEEPER_SP;
      for (const x of LANES) { mt.makeTranslation(x, 0.05, z); sl.setMatrixAt(k++, mt); }
      for (const s of [-1, 1]) { mt.makeTranslation(s * 6.15, 0.37, z); tiles.setMatrixAt(j++, mt); }
    }
    sl.receiveShadow = true;
    this.scroll.add(sl, tiles);
    this.scene.add(this.scroll);
  }

  buildDecor() {
    const m = this.theme;
    const add = (obj, x, s0, opt = false) => {
      obj.position.x = x;
      this.scene.add(obj);
      this.decor.push({ obj, s0, s: s0, opt });
      obj.visible = !(opt && this.quality === 'baixo');
    };
    for (const side of [-1, 1]) {
      for (let s = -30 + Math.random() * 3; s < DLEN - 30; s += 9.4) {
        const b = buildBuilding(m, side);
        const d = b.userData.d || 6;
        add(b, side * (8.4 + d / 2), s);
      }
      let i = 0;
      for (let s = -30 + (side > 0 ? 7 : 0); s < DLEN - 30; s += 15, i++) {
        const st = m.extraStall && i % 2 ? buildStall({ ...m, stall: m.extraStall }, side) : buildStall(m, side);
        add(st, side * 6.2, s, i % 2 === 1);
      }
      const ex = m.extra;
      const sp = ex === 'lamp' ? 20 : ex === 'palm' ? 13 : 12;
      for (let s = -26 + (side > 0 ? 5 : 0); s < DLEN - 30; s += sp) {
        const o = ex === 'lamp' ? buildLamp(m, side) : buildStall({ ...m, stall: ex }, side);
        add(o, side * (ex === 'lamp' ? 4.7 : 7.6), s, true);
      }
    }
  }
  buildPedestrians() {
    const skins = ['classico', 'ninja', 'samurai', 'robo', 'noel'];
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const skinId = this.theme.id === 'natal' ? 'noel' : pick(skins);
        const obj = buildCharacter(skinId);
        obj.scale.setScalar(0.95);
        const dir = i % 2 === 0 ? 1 : -1;
        obj.rotation.y = dir > 0 ? 0 : Math.PI;
        const x = side * (5.1 + (i % 3) * 0.7);
        const s0 = -10 + i * 48;
        obj.position.set(x, 0.36, -s0);
        obj.visible = this.quality !== 'baixo';
        this.scene.add(obj);
        this.peds.push({ obj, s: s0, dir, speed: 2.2 + (i % 3) * 0.6, phase: i * 1.3 });
      }
    }
  }

  makeSnow() {
    const N = 2000;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 60;
      pos[i * 3 + 1] = Math.random() * 26;
      pos[i * 3 + 2] = 20 - Math.random() * 110;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const x = c.getContext('2d');
    const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
    const mat = new THREE.PointsMaterial({ size: 0.32, map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, fog: true });
    this.snow = new THREE.Points(geo, mat);
    this.snow.frustumCulled = false;
    this.snow.visible = false;
    this.scene.add(this.snow);
  }

  resetPlayer() {
    Object.assign(this.p, {
      lane: 1, prevLane: 1, x: 0, prevX: 0, y: 0, prevY: 0, vy: 0, grounded: true,
      sliding: false, slideT: 0, airT: 0, jumpBuf: 0, slideBuf: false,
    });
  }

  clearRun() {
    for (const o of this.obs) this.pools[o.key].put(o.mesh);
    for (const c of this.coins) this.coinPool.put(c.mesh);
    this.obs = new Array(); this.coins = new Array();
  }

  start() {
    this.clearRun();
    this.resetPlayer();
    this.dist = 0; this.elapsed = 0; this.speed = START_SPEED;
    this.genS = 42;
    this.laneTail = new Array(3).fill(0);
    this.safeLane = 1; this.safeRows = new Array();
    this.alertT = 0; this.caught = false; this.deathReason = '';
    this.chaserZ = 20;
    this.jetpackT = 0;
    this.jetpackAvailT = 8;
    if (this.jetpackMesh) this.jetpackMesh.visible = false;
    this.decor.forEach((d) => (d.s = d.s0));
    if (this.player) { this.player.rotation.set(0, 0, 0); }
    this.state = 'playing';
    this.generate();
    if (this.jetpackAuto) this.activateJetpack();
  }

  activateJetpack() {
    if (this.state !== 'playing' || this.jetpackT > 0 || this.jetpackAvailT <= 0) return;
    this.jetpackAvailT = 0;
    this.jetpackT = 7.0;
    this.p.sliding = false;
    this.p.grounded = false;
    if (this.jetpackMesh) this.jetpackMesh.visible = true;
    this.hooks.sfx?.('jump');
    this.hooks.onJetpack?.(true);
  }

  toMenu() {
    this.clearRun();
    this.resetPlayer();
    this.state = 'menu';
    this.alertT = 0;
    this.jetpackT = 0;
    this.jetpackAvailT = 0;
    if (this.jetpackMesh) this.jetpackMesh.visible = false;
    if (this.player) this.player.rotation.set(0, 0, 0);
  }

  changeLane(d) {
    if (this.state !== 'playing') return;
    const p = this.p;
    const n = p.lane + d;
    if (n < 0 || n > 2) { this.hooks.sfx?.('bump'); this.shake = Math.max(this.shake, 0.12); return; }
    p.prevLane = p.lane; p.lane = n;
    this.hooks.sfx?.('lane');
  }
  jump() { if (this.state === 'playing' && this.jetpackT <= 0) this.p.jumpBuf = 0.18; }
  slide() {
    if (this.state !== 'playing' || this.jetpackT > 0) return;
    const p = this.p;
    if (p.grounded) { this.startSlide(); }
    else { p.vy = Math.min(p.vy, -34); p.slideBuf = true; }
  }
  startSlide() {
    const p = this.p;
    if (!p.sliding) this.hooks.sfx?.('slide');
    p.sliding = true; p.slideT = SLIDE_TIME; p.slideBuf = false;
  }

  getPool(key, factory) {
    if (!this.pools[key]) this.pools[key] = new Pool(() => { const g = factory(); this.dyn.add(g); return g; });
    return this.pools[key];
  }
  addObs(type, lane, s, len, opt = {}) {
    let key, factory;
    const th = this.theme;
    if (type === 'train') { key = 'train' + opt.cars; factory = () => buildTrain(th, opt.cars, false); }
    else if (type === 'ramp') { key = 'ramp'; factory = () => buildRamp(th); }
    else if (type === 'low') { key = 'low'; factory = () => buildLowBarrier(th); }
    else { key = 'high'; factory = () => buildHighBarrier(th); }
    const mesh = this.getPool(key, factory).get();
    mesh.position.set(LANES[lane], 0, this.dist - s);
    if (type === 'train') { const l = mesh.getObjectByName('lights'); if (l) l.visible = !!opt.v; }
    const o = { type, lane, s, len, v: opt.v || 0, mesh, key, ignore: false };
    this.obs.push(o);
    return o;
  }
  addCoin(lane, s, y, v = 0) {
    const mesh = this.coinPool.get();
    mesh.rotation.y = Math.random() * Math.PI;
    this.coins.push({ lane, s, y, v, mesh });
  }
  coinSpacing() { return clamp(this.speed * 0.17, 3.2, 5.2); }
  placeCoins(lane, s, n, y = 0.85) {
    const sp = this.coinSpacing();
    for (let k = 0; k < n; k++) this.addCoin(lane, s + k * sp, y);
    this.laneTail[lane] = Math.max(this.laneTail[lane], s + (n - 1) * sp + 3.5);
  }
  placeDiagonalCoins(startLane, dir, s, n) {
    const sp = this.coinSpacing();
    let cur = startLane;
    for (let k = 0; k < n; k++) {
      this.addCoin(cur, s + k * sp, 0.85);
      this.laneTail[cur] = Math.max(this.laneTail[cur], s + k * sp + 3.5);
      if (k === 1 || k === 3) {
        const next = cur + dir;
        if (next >= 0 && next <= 2) cur = next;
      }
    }
  }
  placeTrain(lane, s, cars, ramp, v) {
    let start = s;
    if (ramp) { this.addObs('ramp', lane, s, RAMP, { v }); start = s + RAMP; }
    const len = cars * CAR;
    this.addObs('train', lane, start, len, { cars, v });
    this.laneTail[lane] = start + len + 4;

    const coinChance = ramp ? 0.52 : 0.36;
    if (Math.random() < coinChance) {
      const sp = this.coinSpacing();
      if (ramp && Math.random() < 0.5) {
        for (let z = s + 1.5; z < start + 1; z += sp) {
          const h = TH * clamp((z - s) / RAMP, 0, 1);
          this.addCoin(lane, z, h + 0.85, v);
        }
      }
      const roofStart = start + 2.2;
      const roofEnd = start + len - 2.0;
      for (let z = roofStart; z <= roofEnd; z += sp) {
        this.addCoin(lane, z, TH + 0.85, v);
      }
    }
  }
  placeBarrier(lane, s) {
    this.addObs(Math.random() < 0.5 ? 'low' : 'high', lane, s, 0.3);
    this.laneTail[lane] = Math.max(this.laneTail[lane], s + 3);
  }

  generate() {
    while (this.genS < this.dist + this.spawnDist) {
      this.spawnRow(this.genS);
      this.genS += this.speed * (0.85 + Math.random() * 0.4) + 4.5;
    }
  }
   spawnRow(s) {
    const d = clamp(this.elapsed / 120, 0, 1);
    const tail = this.laneTail;
    const lanes = new Array(3).fill(0).map((_, idx) => idx);
    const free = lanes.filter((i) => tail[i] < s - 0.5);
    if (!free.length) return;
    if (free.length === 3 && this.elapsed > 3 && Math.random() < 0.22 + d * 0.12) {
      const count = 3 + ((Math.random() * 2) | 0);
      for (let lane = 0; lane < 3; lane++) this.placeCoins(lane, s, count, 0.85);
      return;
    }
    const P = this.safeLane, reach = this.speed * 0.55 + 3.5;
    const cands = free.filter((i) => i === P || (Math.abs(i - P) === 1 && tail[i] < s - reach));
    let safe = P;
    if (cands.length) safe = cands.includes(P) && Math.random() < 0.5 ? P : pick(cands);
    else if (!free.includes(P)) safe = free.at(0);
    this.safeLane = safe; this.safeRows.push({ s, lane: safe });
    if (this.safeRows.length > 40) this.safeRows.shift();

    const r = Math.random();
    if (this.elapsed > 1.5 && r < 0.24 + d * 0.14) this.placeBarrier(safe, s);
    else if (this.elapsed > 4 && r < 0.48 + d * 0.16) this.placeCoins(safe, s, 3 + ((Math.random() * 2) | 0));

    const trainSpeed = 8 + d * 8;
    for (const i of free) {
      if (i === safe) continue;
      const q = Math.random();
      if (q < 0.14) continue;
      if (q < 0.54) {
        const T = (s - this.dist) / (this.speed + trainSpeed), sweep = trainSpeed * T + 10;
        const ok = tail[i] < s - sweep && !this.safeRows.some((r2) => r2.lane === i && r2.s > s - sweep);
        if (ok) {
          const cars = 1 + ((Math.random() * (1.7 + d * 1.3)) | 0);
          this.placeTrain(i, s, Math.min(3, cars), cars >= 2 && Math.random() < 0.4, trainSpeed);
        } else this.placeCoins(i, s, 4 + ((Math.random() * 3) | 0));
      } else if (q < 0.86) {
        if (Math.random() < 0.35 && free.includes(1)) this.placeDiagonalCoins(i, i === 0 ? 1 : -1, s, 4);
        else this.placeCoins(i, s, 4 + ((Math.random() * 3) | 0));
      } else this.placeBarrier(i, s);
    }
  }

  step(dt) {
    const p = this.p;
    if (this.jetpackAvailT > 0) this.jetpackAvailT = Math.max(0, this.jetpackAvailT - dt);
    if (this.jetpackT > 0) {
      this.jetpackT -= dt;
      const mult = 2.1;
      this.elapsed += dt * mult; this.speed = Math.min(MAX_SPEED, START_SPEED + this.elapsed * ACCEL * 1.35);
      this.dist += this.speed * mult * dt;
      for (const o of this.obs) if (o.v) o.s -= o.v * dt;
      for (const c of this.coins) if (c.v) c.s -= c.v * dt;
      p.prevX = p.x;
      const dx = LANES[p.lane] - p.x, mv = LANE_SPEED * 1.2 * dt;
      p.x += Math.abs(dx) <= mv ? dx : Math.sign(dx) * mv;
      p.y += (8.5 - p.y) * Math.min(1, dt * 8); p.vy = 0; p.grounded = false; p.sliding = false;
      if (this.jetpackT <= 0) {
        this.jetpackT = 0; if (this.jetpackMesh) this.jetpackMesh.visible = false; this.hooks.onJetpack?.(false);
        for (let i = this.obs.length - 1; i >= 0; i--) if (this.obs[i].s - this.dist < 28) { this.pools[this.obs[i].key].put(this.obs[i].mesh); this.obs.splice(i, 1); }
        for (let i = this.coins.length - 1; i >= 0; i--) if (this.coins[i].s - this.dist < 28) { this.coinPool.put(this.coins[i].mesh); this.coins.splice(i, 1); }
      }
      this.recycleAndGenerate(); return;
    }

    this.elapsed += dt; this.speed = Math.min(MAX_SPEED, START_SPEED + this.elapsed * ACCEL); this.dist += this.speed * dt;
    for (const o of this.obs) if (o.v) o.s -= o.v * dt;
    for (const c of this.coins) if (c.v) c.s -= c.v * dt;
    p.prevX = p.x;
    const dx = LANES[p.lane] - p.x, mv = LANE_SPEED * dt;
    p.x += Math.abs(dx) <= mv ? dx : Math.sign(dx) * mv;
    if (p.jumpBuf > 0) {
      p.jumpBuf -= dt;
      if (p.grounded || p.airT < 0.1) { p.vy = JUMP_V; p.grounded = false; p.airT = 1; p.jumpBuf = 0; p.sliding = false; p.slideBuf = false; this.hooks.sfx?.('jump'); }
    }
    p.prevY = p.y; p.vy -= GRAV * dt; p.y += p.vy * dt;
    if (p.sliding) { p.slideT -= dt; if (p.slideT <= 0) p.sliding = false; }

    let floor = 0;
    const top = p.y + (p.sliding ? PH_SLIDE : PH);
    for (const o of this.obs) {
      const zN = this.dist - o.s, zF = zN - o.len;
      if (zF > PD || zN < -PD) continue;
      const ox = LANES[o.lane];
      if (Math.abs(p.x - ox) >= PW + OW) { o.ignore = false; continue; }
      if (o.ignore) continue;
      let hit = false;
      if (o.type === 'train') { if (p.y >= TH - 0.6) floor = Math.max(floor, TH); else hit = true; }
      else if (o.type === 'ramp') { const h = TH * clamp((this.dist - o.s) / RAMP, 0, 1); if (p.y >= h - 1.0) floor = Math.max(floor, h); else hit = true; }
      else if (o.type === 'low') { if (p.y >= LOW_H - 0.35) floor = Math.max(floor, LOW_H); else hit = true; }
      else if (o.type === 'high') { if (p.y < HIGH_TOP && top > HIGH_BOT) hit = true; }
      if (hit) { if (Math.abs(p.prevX - ox) < PW + OW - 0.02) return this.die('Bateu de frente!'); this.scrape(o); if (this.state !== 'playing') return; }
    }
    if (p.y <= floor) {
      const wasAir = !p.grounded && p.prevY > floor + 0.15;
      p.y = floor; p.vy = 0;
      if (!p.grounded) { p.grounded = true; if (wasAir) this.hooks.sfx?.('land'); if (p.slideBuf) this.startSlide(); }
      p.airT = 0;
    } else { if (p.grounded && p.vy <= 0) p.airT = 0; p.grounded = false; p.airT += dt; }

    const ptop = p.y + (p.sliding ? PH_SLIDE : PH);
    for (const c of this.coins) {
      const zc = this.dist - c.s;
      if (zc < -1 || zc > 1) continue;
      const ddx = Math.max(Math.abs(LANES[c.lane] - p.x) - PW, 0), ddy = Math.max(p.y - c.y, c.y - ptop, 0), ddz = Math.max(Math.abs(zc) - PD, 0);
      if (ddx * ddx + ddy * ddy + ddz * ddz < COIN_R * COIN_R) { c.mesh.visible = false; return this.die('Pegou uma moeda!', 'coin'); }
    }
    if (this.alertT > 0) { this.alertT -= dt; if (this.alertT <= 0) { this.alertT = 0; this.hooks.onAlert?.(false); } }
    this.recycleAndGenerate();
  }

  recycleAndGenerate() {
    for (let i = this.obs.length - 1; i >= 0; i--) if (this.dist - this.obs[i].s - this.obs[i].len > 16) { this.pools[this.obs[i].key].put(this.obs[i].mesh); this.obs.splice(i, 1); }
    for (let i = this.coins.length - 1; i >= 0; i--) if (this.dist - this.coins[i].s > 12) { this.coinPool.put(this.coins[i].mesh); this.coins.splice(i, 1); }
    this.generate();
  }

  scrape(o) {
    o.ignore = true;
    if (this.alertT > 0) { this.caught = true; return this.die('Raspou de novo e foi pego!'); }
    this.alertT = ALERT_TIME; this.p.lane = this.p.prevLane; this.shake = 0.35;
    this.hooks.sfx?.('alert'); this.hooks.onAlert?.(true);
  }

  die(reason, kind = 'crash') {
    this.state = 'over'; this.deathReason = reason; this.shake = 0.5;
    this.hooks.sfx?.(kind); if (this.alertT > 0) this.hooks.onAlert?.(false);
    this.hooks.onGameOver?.(reason, this.elapsed);
  }

  frame(dt) {
    dt = Math.min(dt, 0.05); this.time += dt;
    if (this.state === 'playing') {
      const n = Math.max(1, Math.ceil(dt / (1 / 60))), h = dt / n;
      for (let i = 0; i < n && this.state === 'playing'; i++) this.step(h);
    } else if (this.state === 'menu') this.dist = (this.dist || 0) + 7 * dt;
    this.updateVisuals(dt); this.renderer.render(this.scene, this.camera);
  }

  updateVisuals(dt) {
    const dist = this.dist || 0, p = this.p;
    for (const d of this.decor) { while (dist - d.s > 34) d.s += DLEN; d.obj.position.z = dist - d.s; }
    for (const pd of this.peds) {
      pd.s += pd.dir * pd.speed * dt;
      while (dist - pd.s > 34) pd.s += DLEN; while (dist - pd.s < -250) pd.s -= DLEN;
      pd.obj.position.z = dist - pd.s; animateCharacter(pd.obj, this.time + pd.phase, { run: 0.45, freq: 6.5, dt });
    }
    if (this.scroll) this.scroll.position.z = dist % SLEEPER_SP;
    for (const o of this.obs) o.mesh.position.z = dist - o.s - (o.len < 1 ? 0.15 : 0);
    for (const c of this.coins) { c.mesh.position.set(LANES[c.lane], c.y, dist - c.s); c.mesh.rotation.y += dt * 4; }
    const ch = this.player;
    if (ch) {
      ch.position.set(p.x, p.y, 0);
      if (this.state === 'over') { ch.rotation.x += (1.35 - ch.rotation.x) * Math.min(1, dt * 10); ch.position.y = Math.max(0, p.y); }
      else if (this.jetpackT > 0) { const lean = (LANES[p.lane] - p.x) * -0.15; ch.rotation.set(0.35, 0, lean); animateCharacter(ch, this.time, { air: true, slide: false, run: 0.2, freq: 5, dt }); }
      else { const lean = (LANES[p.lane] - p.x) * -0.12; ch.rotation.set(0, 0, lean); const run = this.state === 'menu' ? 0.7 : 1; animateCharacter(ch, this.time, { air: !p.grounded && this.state === 'playing', slide: p.sliding, run, freq: this.state === 'menu' ? 9 : 10 + (this.speed || 16) * 0.12, dt }); }
    }
    const targetZ = this.caught && this.state === 'over' ? 1.6 : this.alertT > 0 ? 4.2 : 22;
    this.chaserZ += (targetZ - this.chaserZ) * Math.min(1, dt * (this.alertT > 0 ? 3 : 1.5));
    this.chaser.visible = this.chaserZ < 20 && this.state !== 'menu';
    if (this.chaser.visible) { this.chaser.position.set(this.chaser.position.x + (p.x - this.chaser.position.x) * Math.min(1, dt * 4), 0, this.chaserZ); animateCharacter(this.chaser, this.time + 0.3, { run: 1, freq: 13, dt }); }
    let pos, look;
    if (this.state === 'menu') { pos = new THREE.Vector3(2.4, 2.7, -6.4); look = new THREE.Vector3(0, 1.4, 0); }
    else {

  const cy = Math.max(0, p.y) * 0.55;
      pos = new THREE.Vector3(p.x * 0.75, 7.8 + cy, 9.4);
      look = new THREE.Vector3(p.x * 0.6, 0.9 + cy, -8);
    }
    const k = Math.min(1, dt * (this.state === 'menu' ? 3 : 9));
    this.camPos.lerp(pos, k); this.camLook.lerp(look, k);
    this.camera.position.copy(this.camPos);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      const s = this.shake * 0.6;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
    }
    this.camera.lookAt(this.camLook);

    this.sun.position.set(p.x + 8, 24, 10);
    this.sun.target.position.set(p.x, 0, -14);

    if (this.snow.visible) {
      const a = this.snow.geometry.attributes.position, arr = a.array;
      const adv = ((this.state === 'playing' ? this.speed : this.state === 'menu' ? 7 : 0) * 0.85) * dt;
      for (let i = 0; i < this.snowCount; i++) {
        const j = i * 3;
        arr[j + 1] -= (2.5 + (i % 7) * 0.35) * dt;
        arr[j] += Math.sin(this.time + i) * 0.4 * dt;
        arr[j + 2] += adv;
        if (arr[j + 1] < 0) arr[j + 1] += 26;
        if (arr[j + 2] > 20) arr[j + 2] -= 110;
      }
      a.needsUpdate = true;
    }
  }
}

function disposeGroupKeepMats(g) { g.removeFromParent(); }

export class SkinPreview {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
    this.camera.position.set(0, 1.6, -6.2);
    this.camera.lookAt(0, 1.2, 0);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8888aa, 1.8));
    const d = new THREE.DirectionalLight(0xffffff, 2.0); d.position.set(-3, 5, -6); this.scene.add(d);
    const base = new VB().box(2.2, 0.2, 2.2, 0x2b2d42, 0, -0.1, 0).box(2.3, 0.06, 2.3, 0xff4f9a, 0, -0.2, 0).build();
    this.scene.add(base);
    this.t = 0;
  }
  show(id, silhouette = false) {
    if (this.model) this.model.removeFromParent();
    this.model = buildCharacter(id);
    if (silhouette) {
      this.shadowMat = this.shadowMat || new THREE.MeshBasicMaterial({ color: 0x1b1726 });
      this.model.traverse((o) => { if (o.isMesh) o.material = this.shadowMat; });
    }
    this.scene.add(this.model);
  }
  render(dt) {
    const c = this.renderer.domElement;
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * this.renderer.getPixelRatio())) { this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
    this.t += dt;
    if (this.model) {
      this.model.rotation.y = Math.sin(this.t * 0.8) * 0.9;
      animateCharacter(this.model, this.t, { run: 0.5, freq: 7, dt });
    }
    this.renderer.render(this.scene, this.camera);
  }
}
