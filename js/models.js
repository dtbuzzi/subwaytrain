// Construção de modelos voxel (blocos) com geometrias mescladas para alta performance
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const TH = 3.0;       // altura do teto dos trens
export const CAR = 10.2;     // comprimento de um vagão
export const RAMP = 6;       // comprimento da rampa
export const LOW_H = 1.1;    // altura da barreira baixa
export const HIGH_BOT = 1.3; // base da barreira alta
export const HIGH_TOP = 3.2;

// ---------- Materiais compartilhados ----------
export const MAT = {
  vc: new THREE.MeshLambertMaterial({ vertexColors: true }),
  glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
};
export function setGlowLevel(v) { MAT.glow.color.setScalar(v); }

const tmpColor = new THREE.Color();

// Construtor de voxels: acumula caixas e mescla em 1-2 malhas
export class VB {
  constructor() { this.n = []; this.g = []; }
  add(geo, color, glow = false) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    tmpColor.set(color);
    const count = g.attributes.position.count;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) { arr[i * 3] = tmpColor.r; arr[i * 3 + 1] = tmpColor.g; arr[i * 3 + 2] = tmpColor.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    (glow ? this.g : this.n).push(g);
    return this;
  }
  box(w, h, d, color, x = 0, y = 0, z = 0, glow = false, rx = 0, ry = 0, rz = 0) {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (rx) geo.rotateX(rx);
    if (ry) geo.rotateY(ry);
    if (rz) geo.rotateZ(rz);
    geo.translate(x, y, z);
    return this.add(geo, color, glow);
  }
  build(shadow = false) {
    const group = new THREE.Group();
    for (const [list, mat] of [[this.n, MAT.vc], [this.g, MAT.glow]]) {
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = shadow && mat === MAT.vc;
      m.receiveShadow = false;
      group.add(m);
    }
    this.n = []; this.g = [];
    return group;
  }
}

export function disposeGroup(g) {
  g.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
  g.removeFromParent();
}

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

// ---------- Trens ----------
export function buildTrain(theme, cars, moving) {
  const g = new THREE.Group();
  const t = theme.train;
  for (let c = 0; c < cars; c++) {
    const vb = new VB();
    const body = pick(t.bodies);
    const z0 = -c * CAR;
    const zc = z0 - CAR / 2;
    vb.box(2.3, 2.4, 9.8, body, 0, 1.55, zc);                     // corpo
    vb.box(2.1, 0.25, 9.6, t.roof, 0, 2.88, zc);                  // teto
    vb.box(2.36, 0.28, 9.84, t.stripe, 0, 1.0, zc);               // faixa
    vb.box(0.4, 0.3, 9.85, t.base, 0.8, 0.2, zc);                 // truque/rodas
    vb.box(0.4, 0.3, 9.85, t.base, -0.8, 0.2, zc);
    vb.box(2.3, 0.15, 9.85, t.base, 0, 0.4, zc);
    for (let w = 0; w < 4; w++) {                                   // janelas laterais
      const wz = z0 - 1.4 - w * 2.35;
      vb.box(2.36, 0.65, 1.5, t.window, 0, 1.95, wz, true);
    }
    if (t.roofExtra === 'snow') vb.box(2.2, 0.22, 9.4, 0xffffff, 0, 3.05, zc);
    if (t.roofExtra === 'neon') vb.box(0.15, 0.1, 9.4, t.stripe, 0, 3.02, zc, true);
    if (c === 0) {                                                   // frente (lado da câmera)
      vb.box(1.7, 0.75, 0.06, t.window, 0, 2.0, z0 - 0.08, true);
      vb.box(2.32, 0.4, 0.06, t.stripe, 0, 0.85, z0 - 0.08);
    }
    if (t.wreath && c === 0) {
      vb.box(0.7, 0.7, 0.08, 0x1e7a3a, 0, 1.35, z0 - 0.1);
      vb.box(0.3, 0.3, 0.1, 0xd62828, 0, 1.35, z0 - 0.11);
    }
    g.add(vb.build(true));
  }
  // faróis (aparecem só nos trens em movimento)
  const lv = new VB();
  lv.box(0.42, 0.32, 0.08, 0xfff7b0, 0.72, 1.1, -0.06, true);
  lv.box(0.42, 0.32, 0.08, 0xfff7b0, -0.72, 1.1, -0.06, true);
  lv.box(0.9, 0.2, 0.08, 0xff3b3b, 0, 2.55, -0.06, true);
  const lights = lv.build();
  lights.name = 'lights';
  lights.visible = moving;
  g.add(lights);
  return g;
}

export function buildRamp(theme) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0); shape.lineTo(RAMP, 0); shape.lineTo(RAMP, TH); shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 2.2, bevelEnabled: false });
  geo.rotateY(Math.PI / 2);
  geo.translate(-1.1, 0, 0);
  const vb = new VB();
  vb.add(geo, theme.ramp[0]);
  // faixas de aviso na rampa
  const ang = Math.atan2(TH, RAMP);
  for (let i = 0; i < 4; i++) {
    const u = (i + 0.5) / 4;
    vb.box(2.24, 0.06, 0.5, theme.ramp[1], 0, TH * u + 0.03, -RAMP * u, false, ang, 0, 0);
  }
  return vb.build(true);
}

export function buildLowBarrier(theme) {
  const vb = new VB();
  const [a, b] = theme.barrier;
  vb.box(0.18, 1.1, 0.18, 0x333333, -1.0, 0.55, 0);
  vb.box(0.18, 1.1, 0.18, 0x333333, 1.0, 0.55, 0);
  for (let i = 0; i < 5; i++) vb.box(0.46, 0.45, 0.22, i % 2 ? b : a, -0.92 + i * 0.46, 0.82, 0);
  vb.box(0.46, 0.18, 0.12, 0xffe066, 0, 0.82, -0.12, true);
  return vb.build(true);
}

export function buildHighBarrier(theme) {
  const vb = new VB();
  const [a, b] = theme.barrier;
  vb.box(0.2, 3.3, 0.2, 0x333333, -1.18, 1.65, 0);
  vb.box(0.2, 3.3, 0.2, 0x333333, 1.18, 1.65, 0);
  for (let i = 0; i < 6; i++) vb.box(0.4, 1.4, 0.26, i % 2 ? b : a, -1.0 + i * 0.4, 2.35, 0);
  vb.box(1.2, 0.3, 0.1, 0xffffff, 0, 2.35, 0.15, true);
  return vb.build(true);
}

export const coinGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.12, 14).rotateX(Math.PI / 2);
export const coinMat = new THREE.MeshLambertMaterial({ color: 0xffd23f, emissive: 0x8a5d00 });
export const coinEdgeGeo = new THREE.BoxGeometry(0.22, 0.42, 0.16);
export const coinEdgeMat = new THREE.MeshBasicMaterial({ color: 0xfff3a0 });
export function buildCoin() {
  const m = new THREE.Mesh(coinGeo, coinMat);
  const e = new THREE.Mesh(coinEdgeGeo, coinEdgeMat);
  m.add(e);
  return m;
}

// ---------- Cenário ----------
export function buildBuilding(theme, side) {
  const vb = new VB();
  const w = rnd(5, 8), d = rnd(5, 7);
  const kind = theme.building;
  const col = pick(theme.buildings);
  const xIn = -side * d / 2; // face voltada para a pista
  if (kind === 'city' || kind === 'cyber') {
    const h = kind === 'cyber' ? rnd(14, 34) : rnd(8, 20);
    vb.box(d, h, w, col, 0, h / 2, 0);
    vb.box(d + 0.3, 0.5, w + 0.3, theme.roof, 0, h + 0.25, 0);
    const winCol = kind === 'cyber' ? null : theme.window;
    for (let y = 2.2; y < h - 1; y += 2.4) {
      if (kind === 'cyber') {
        if (Math.random() < 0.55) vb.box(d + 0.06, 0.35, w + 0.06, pick(theme.neon), 0, y, 0, true);
      } else {
        for (let k = -1; k <= 1; k++) vb.box(0.1, 1.1, w * 0.2, winCol, xIn - side * 0.02, y, k * w * 0.3, true);
      }
    }
    if (kind === 'cyber' && Math.random() < 0.6) {
      vb.box(0.15, rnd(3, 7), 0.15, 0x888899, 0, h + 3, 0);
      vb.box(0.4, 0.4, 0.4, pick(theme.neon), 0, h + 6, 0, true);
      vb.box(0.2, 2.5, 3.2, pick(theme.neon), xIn - side * 0.15, rnd(5, h - 2), 0, true); // letreiro
    }
    if (kind === 'city') vb.box(0.15, 2.0, 1.6, 0x5b3a29, xIn - side * 0.05, 1.0, 0); // porta
  } else if (kind === 'temple') {
    const tiers = 2 + ((Math.random() * 3) | 0);
    let y = 0, tw = w, td = d;
    for (let i = 0; i < tiers; i++) {
      const th = rnd(2.2, 3.6);
      vb.box(td, th, tw, i % 2 ? col : theme.roof, 0, y + th / 2, 0);
      y += th; tw *= 0.72; td *= 0.72;
    }
    vb.box(0.12, 2.2, 1.4, 0x3a2410, xIn - side * 0.02, 1.1, 0);
    for (let k = -1; k <= 1; k += 2) vb.box(0.6, 3.5, 0.6, 0xf0d9a8, xIn - side * 0.5, 1.75, k * (w / 2 - 0.4));
    vb.box(0.3, 0.3, 0.3, 0x3fd1c1, 0, y + 0.3, 0, true);
  } else if (kind === 'house') {
    const h = rnd(5, 9);
    vb.box(d, h, w, col, 0, h / 2, 0);
    // telhado escalonado com neve
    for (let i = 0; i < 3; i++) vb.box(d + 0.4 - i * 1.4, 0.7, w + 0.4, i === 2 ? 0xffffff : theme.roof, 0, h + 0.35 + i * 0.7, 0);
    vb.box(d + 0.5, 0.25, w + 0.5, 0xffffff, 0, h + 0.1, 0);
    vb.box(0.9, 1.8, 0.9, 0x8b4a3a, d * 0.2, h + 1.6, w * 0.25);
    vb.box(1.0, 0.25, 1.0, 0xffffff, d * 0.2, h + 2.55, w * 0.25);
    for (let y = 1.8; y < h - 1; y += 2.5) {
      for (let k = -1; k <= 1; k += 2) vb.box(0.1, 1.0, 1.0, theme.window, xIn - side * 0.02, y, k * w * 0.25, true);
    }
    vb.box(0.12, 2.0, 1.3, 0x5b2a1a, xIn - side * 0.02, 1.0, 0);
    vb.box(0.15, 0.6, 0.6, 0x1e7a3a, xIn - side * 0.08, 2.4, 0); // guirlanda
    // pisca-pisca
    for (let k = 0; k < 6; k++) vb.box(0.15, 0.15, 0.15, pick([0xff3b3b, 0x3bff6b, 0xffe03b, 0x3bb5ff]), xIn - side * 0.1, h - 0.15, -w / 2 + 0.5 + k * (w - 1) / 5, true);
  }
  const grp = vb.build(true);
  grp.userData.d = d;
  return grp;
}

export function buildStall(theme, side) {
  const vb = new VB();
  const kind = theme.stall;
  if (kind === 'present') {
    let y = 0;
    for (let i = 0; i < 1 + ((Math.random() * 3) | 0); i++) {
      const s = rnd(0.8, 1.4) * (1 - i * 0.2);
      const c = pick([0xd62828, 0x2a9d8f, 0xf4a261, 0x8338ec, 0x3a86ff]);
      const r = pick([0xffd700, 0xffffff, 0xffb3c6]);
      const ox = rnd(-0.3, 0.3);
      vb.box(s, s, s, c, ox, y + s / 2, 0);
      vb.box(s + 0.02, s + 0.02, 0.18, r, ox, y + s / 2, 0);
      vb.box(0.18, s + 0.02, s + 0.02, r, ox, y + s / 2, 0);
      vb.box(0.4, 0.2, 0.4, r, ox, y + s + 0.1, 0);
      y += s;
    }
    return vb.build(true);
  }
  if (kind === 'pine') {
    vb.box(0.5, 1.2, 0.5, 0x6b3e1f, 0, 0.6, 0);
    const lv = [2.6, 2.0, 1.4, 0.8];
    let y = 1.2;
    lv.forEach((s, i) => {
      vb.box(s, 1.0, s, i % 2 ? 0x1f7a3f : 0x2a9a4f, 0, y + 0.5, 0);
      vb.box(s + 0.05, 0.18, s + 0.05, 0xffffff, 0, y + 1.0, 0);
      vb.box(0.2, 0.2, 0.2, pick([0xff3b3b, 0xffe03b, 0x3bb5ff]), s / 2, y + 0.4, 0, true);
      vb.box(0.2, 0.2, 0.2, pick([0xff3b3b, 0xffe03b, 0x3bb5ff]), -s / 2, y + 0.3, s / 3, true);
      y += 0.85;
    });
    vb.box(0.45, 0.45, 0.45, 0xffd700, 0, y + 0.45, 0, true);
    return vb.build(true);
  }
  if (kind === 'palm') {
    for (let i = 0; i < 6; i++) vb.box(0.45, 0.8, 0.45, i % 2 ? 0x9c6b3a : 0x86592e, side * i * 0.06, 0.4 + i * 0.8, 0);
    const top = 4.8;
    for (let a = 0; a < 4; a++) {
      const ang = a * Math.PI / 2 + 0.4;
      vb.box(2.6, 0.2, 0.7, 0x3c9a3c, Math.cos(ang) * 1.2 + side * 0.36, top, Math.sin(ang) * 1.2, false, 0, -ang, -0.35);
    }
    vb.box(0.5, 0.5, 0.5, 0x7a4f22, side * 0.36, top - 0.3, 0);
    return vb.build(true);
  }
  // barraca (urbana, cyber ou deserto)
  const [a, b] = pick(theme.awnings);
  const glow = kind === 'kiosk';
  vb.box(1.8, 1.0, 2.6, theme.counter, 0, 0.5, 0);
  vb.box(1.9, 0.1, 2.7, 0xffffff, 0, 1.05, 0);
  vb.box(0.12, 2.4, 0.12, 0x555555, -side * 0.85, 1.2, 1.2);
  vb.box(0.12, 2.4, 0.12, 0x555555, -side * 0.85, 1.2, -1.2);
  vb.box(0.12, 2.6, 0.12, 0x555555, side * 0.85, 1.3, 1.2);
  vb.box(0.12, 2.6, 0.12, 0x555555, side * 0.85, 1.3, -1.2);
  for (let i = 0; i < 5; i++) vb.box(2.3, 0.18, 0.6, i % 2 ? b : a, -side * 0.15, 2.5, -1.2 + i * 0.6, glow, 0, 0, side * 0.25);
  for (let i = 0; i < 4; i++) vb.box(0.4, 0.35, 0.4, pick(theme.goods), rnd(-0.4, 0.4), 1.28, -0.9 + i * 0.6);
  if (glow) vb.box(0.1, 0.6, 2.2, a, -side * 0.95, 3.1, 0, true);
  return vb.build(true);
}

export function buildLamp(theme, side) {
  const vb = new VB();
  vb.box(0.2, 4.5, 0.2, theme.lampPole, 0, 2.25, 0);
  vb.box(1.2, 0.15, 0.2, theme.lampPole, -side * 0.5, 4.45, 0);
  vb.box(0.5, 0.25, 0.4, theme.lampLight, -side * 1.0, 4.3, 0, true);
  return vb.build(false);
}

// ---------- Personagens ----------
const partGeo = new THREE.BoxGeometry(1, 1, 1);
const partMats = new Map();
function pmat(color, o = {}) {
  const key = `${color}|${o.glow ? 1 : 0}|${o.opacity ?? 1}`;
  if (!partMats.has(key)) {
    const m = o.glow
      ? new THREE.MeshBasicMaterial({ color, transparent: (o.opacity ?? 1) < 1, opacity: o.opacity ?? 1 })
      : new THREE.MeshLambertMaterial({ color, transparent: (o.opacity ?? 1) < 1, opacity: o.opacity ?? 1 });
    partMats.set(key, m);
  }
  return partMats.get(key);
}
function pbox(parent, w, h, d, color, x, y, z, o) {
  const m = new THREE.Mesh(partGeo, pmat(color, o));
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

export const SKINS = [
  { id: 'classico', nome: 'Corredor Clássico', desc: 'Moletom azul e boné virado.' },
  { id: 'ninja', nome: 'Ninja Cyber', desc: 'Visor neon e katana nas costas.' },
  { id: 'fantasma', nome: 'Fantasma Neon', desc: 'Brilha no escuro. Uuuh!' },
  { id: 'samurai', nome: 'Samurai Dourado', desc: 'Armadura de ouro e elmo com chifres.' },
  { id: 'robo', nome: 'Robô Punk', desc: 'Moicano rosa e olhos de LED.' },
  { id: 'noel', nome: 'Papai Noel', desc: 'Ho ho ho! Corre que o trenó atrasou.' },
  { id: 'enaldinho', nome: 'Enaldinho', desc: 'Skin secreta! Topete estiloso, vermelho e azul.', secreta: true },
];

const DEF = {
  classico: { skin: 0xf1c27d, shirt: 0x1e88e5, sleeve: 0x1e88e5, pants: 0x2c3e75, shoes: 0xffffff, hand: 0xf1c27d },
  ninja: { skin: 0x16161f, shirt: 0x1b1b2f, sleeve: 0x22223a, pants: 0x14141f, shoes: 0x0a0a0f, hand: 0x22223a },
  fantasma: { skin: 0xc77dff, shirt: 0xb15cff, sleeve: 0xb15cff, pants: 0x9d4edd, shoes: 0x7b2cbf, hand: 0xc77dff, ghost: true },
  samurai: { skin: 0xe0ac69, shirt: 0xf2c230, sleeve: 0xb71c1c, pants: 0x7a1010, shoes: 0x2a1a0a, hand: 0xf2c230 },
  robo: { skin: 0x9aa5b8, shirt: 0x7d8799, sleeve: 0x5c6577, pants: 0x3d4454, shoes: 0x22252d, hand: 0x5c6577 },
  noel: { skin: 0xf3c9a5, shirt: 0xd62828, sleeve: 0xd62828, pants: 0xd62828, shoes: 0x111111, hand: 0xffffff },
  enaldinho: { skin: 0xf1c27d, shirt: 0xe62020, sleeve: 0x1f4fd1, pants: 0x1f3a93, shoes: 0xffffff, hand: 0xf1c27d },
  guarda: { skin: 0xd9a066, shirt: 0x24396b, sleeve: 0x24396b, pants: 0x1a2440, shoes: 0x111111, hand: 0xd9a066 },
};

export function buildCharacter(id) {
  const D = DEF[id] || DEF.classico;
  const o = D.ghost ? { glow: true, opacity: 0.78 } : undefined;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const legs = [];
  for (const sx of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(sx * 0.21, 0.95, 0);
    pbox(hip, 0.34, 0.7, 0.36, D.pants, 0, -0.35, 0, o);
    pbox(hip, 0.38, 0.25, 0.46, D.shoes, 0, -0.83, -0.04, o);
    if (id === 'enaldinho') pbox(hip, 0.39, 0.08, 0.47, 0xe62020, 0, -0.75, -0.04);
    body.add(hip); legs.push(hip);
  }
  const torso = pbox(body, 0.84, 0.82, 0.48, D.shirt, 0, 1.36, 0, o);
  const arms = [];
  for (const sx of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(sx * 0.56, 1.7, 0);
    pbox(sh, 0.26, 0.62, 0.3, D.sleeve, 0, -0.3, 0, o);
    pbox(sh, 0.24, 0.18, 0.28, D.hand, 0, -0.68, 0, o);
    body.add(sh); arms.push(sh);
  }
  const head = new THREE.Group();
  head.position.set(0, 1.78, 0);
  body.add(head);
  pbox(head, 0.64, 0.62, 0.62, D.skin, 0, 0.31, 0, o);
  const eyeC = id === 'fantasma' ? 0x00f5ff : id === 'robo' ? 0x39ff14 : 0x1a1a1a;
  const eyeO = id === 'fantasma' || id === 'robo' ? { glow: true } : undefined;
  if (id !== 'ninja') {
    pbox(head, 0.12, 0.14, 0.04, eyeC, -0.15, 0.36, -0.32, eyeO);
    pbox(head, 0.12, 0.14, 0.04, eyeC, 0.15, 0.36, -0.32, eyeO);
  }

  switch (id) {
    case 'classico':
      pbox(head, 0.68, 0.14, 0.66, 0x3b2314, 0, 0.62, 0);
      pbox(head, 0.68, 0.2, 0.68, 0xe53935, 0, 0.7, 0);
      pbox(head, 0.5, 0.06, 0.32, 0xe53935, 0, 0.62, 0.45); // aba para trás
      pbox(head, 0.66, 0.3, 0.08, 0x3b2314, 0, 0.45, 0.31);
      pbox(body, 0.6, 0.6, 0.24, 0xff8c1a, 0, 1.36, 0.36); // mochila
      pbox(body, 0.44, 0.14, 0.04, 0xffffff, 0, 1.2, -0.25);
      break;
    case 'ninja':
      pbox(head, 0.66, 0.12, 0.05, 0x00f0ff, 0, 0.38, -0.32, { glow: true });
      pbox(head, 0.66, 0.1, 0.64, 0xd62828, 0, 0.56, 0);
      pbox(head, 0.12, 0.08, 0.4, 0xd62828, 0.12, 0.54, 0.45);
      pbox(body, 0.86, 0.1, 0.5, 0x00f0ff, 0, 1.0, 0, { glow: true });
      { const k = pbox(body, 0.1, 1.3, 0.08, 0xcfd8dc, 0, 1.45, 0.3); k.rotation.z = 0.7;
        const h = pbox(body, 0.14, 0.35, 0.12, 0xd62828, 0.42, 2.0, 0.3); h.rotation.z = 0.7; }
      break;
    case 'fantasma':
      pbox(head, 0.3, 0.1, 0.04, 0x00f5ff, 0, 0.16, -0.32, { glow: true });
      pbox(head, 0.72, 0.1, 0.72, 0x00f5ff, 0, 0.66, 0, { glow: true, opacity: 0.6 });
      pbox(body, 0.9, 0.1, 0.52, 0x00f5ff, 0, 1.0, 0, { glow: true });
      break;
    case 'samurai':
      pbox(head, 0.7, 0.24, 0.7, 0xf2c230, 0, 0.66, 0);
      pbox(head, 0.66, 0.2, 0.05, 0x2a1a0a, 0, 0.14, -0.32);
      { const l = pbox(head, 0.1, 0.5, 0.08, 0xffd700, -0.25, 0.95, -0.3); l.rotation.z = 0.5;
        const r = pbox(head, 0.1, 0.5, 0.08, 0xffd700, 0.25, 0.95, -0.3); r.rotation.z = -0.5; }
      pbox(head, 0.2, 0.2, 0.06, 0xd62828, 0, 0.8, -0.35);
      pbox(body, 1.1, 0.18, 0.56, 0xf2c230, 0, 1.72, 0);
      pbox(body, 0.9, 0.3, 0.52, 0xb71c1c, 0, 0.95, 0);
      break;
    case 'robo':
      pbox(head, 0.66, 0.08, 0.66, 0x3d4454, 0, 0.0, 0);
      for (let i = 0; i < 4; i++) pbox(head, 0.12, 0.3 - Math.abs(i - 1.5) * 0.06, 0.16, 0xff2e88, 0, 0.72, -0.24 + i * 0.16);
      pbox(head, 0.05, 0.4, 0.05, 0x888888, 0.25, 0.8, 0);
      pbox(head, 0.12, 0.12, 0.12, 0xff2e88, 0.25, 1.02, 0, { glow: true });
      pbox(head, 0.36, 0.06, 0.04, 0x39ff14, 0, 0.14, -0.32, { glow: true });
      pbox(body, 0.4, 0.3, 0.04, 0xff2e88, 0, 1.45, -0.25, { glow: true });
      pbox(body, 0.5, 0.5, 0.3, 0x5c6577, 0, 1.4, 0.36);
      break;
    case 'noel':
      pbox(head, 0.66, 0.36, 0.1, 0xffffff, 0, 0.06, -0.32); // barba
      pbox(head, 0.4, 0.14, 0.08, 0xffffff, 0, 0.24, -0.35);
      pbox(head, 0.72, 0.16, 0.72, 0xffffff, 0, 0.66, 0);
      pbox(head, 0.56, 0.3, 0.56, 0xd62828, 0, 0.88, 0.04);
      pbox(head, 0.34, 0.24, 0.34, 0xd62828, 0, 1.08, 0.16);
      pbox(head, 0.2, 0.2, 0.2, 0xffffff, 0, 1.18, 0.34);
      pbox(body, 0.88, 0.14, 0.52, 0x111111, 0, 1.08, 0);
      pbox(body, 0.22, 0.16, 0.04, 0xffd700, 0, 1.08, -0.27);
      pbox(body, 0.14, 0.82, 0.04, 0xffffff, 0, 1.36, -0.25);
      pbox(body, 0.66, 0.66, 0.4, 0x8b5a2b, 0, 1.42, 0.42); // saco de presentes
      break;
    case 'enaldinho':
      // cabelo estilizado: topete alto penteado para cima e para trás
      pbox(head, 0.68, 0.16, 0.68, 0x5a3214, 0, 0.66, 0.02);
      pbox(head, 0.6, 0.2, 0.42, 0x6b3b18, 0, 0.8, -0.14);
      pbox(head, 0.52, 0.18, 0.3, 0x7a4520, 0, 0.94, -0.22);
      pbox(head, 0.4, 0.14, 0.2, 0x8a5126, 0.04, 1.05, -0.3);
      pbox(head, 0.66, 0.36, 0.1, 0x5a3214, 0, 0.48, 0.31);
      pbox(head, 0.08, 0.3, 0.6, 0x5a3214, -0.33, 0.5, 0.02);
      pbox(head, 0.08, 0.3, 0.6, 0x5a3214, 0.33, 0.5, 0.02);
      pbox(head, 0.26, 0.05, 0.04, 0xb5473a, 0, 0.16, -0.32); // sorriso
      // jaqueta azul aberta sobre camiseta vermelha
      pbox(body, 0.2, 0.82, 0.5, 0x1f4fd1, -0.33, 1.36, 0);
      pbox(body, 0.2, 0.82, 0.5, 0x1f4fd1, 0.33, 1.36, 0);
      pbox(body, 0.86, 0.12, 0.5, 0x1f4fd1, 0, 1.73, 0);
      pbox(body, 0.84, 0.5, 0.06, 0x1f4fd1, 0, 1.4, 0.25);
      pbox(body, 0.2, 0.24, 0.04, 0xffffff, 0, 1.42, -0.25);
      pbox(body, 0.08, 0.14, 0.05, 0xe62020, 0.02, 1.42, -0.27);
      break;
    case 'guarda':
      pbox(head, 0.7, 0.2, 0.7, 0x1a2440, 0, 0.7, 0);
      pbox(head, 0.7, 0.06, 0.3, 0x111111, 0, 0.6, -0.45);
      pbox(head, 0.2, 0.14, 0.04, 0xffd700, 0, 0.72, -0.36);
      pbox(body, 0.2, 0.2, 0.04, 0xffd700, -0.22, 1.55, -0.25);
      { const s1 = pbox(head, 0.18, 0.18, 0.18, 0xff2020, -0.14, 0.9, 0, { glow: true });
        const s2 = pbox(head, 0.18, 0.18, 0.18, 0x2060ff, 0.14, 0.9, 0, { glow: true });
        root.userData.sirens = [s1, s2]; }
      break;
  }
  root.userData = { ...root.userData, body, legs, arms, head, torso };
  return root;
}

// Animação procedural de corrida/pulo/deslize
export function animateCharacter(ch, t, state) {
  const u = ch.userData;
  const run = state.run ?? 1;
  const sw = Math.sin(t * (state.freq || 12));
  if (state.air) {
    u.legs[0].rotation.x = -0.9; u.legs[1].rotation.x = 0.5;
    u.arms[0].rotation.x = 0.9; u.arms[1].rotation.x = -1.6;
  } else {
    u.legs[0].rotation.x = sw * 0.9 * run; u.legs[1].rotation.x = -sw * 0.9 * run;
    u.arms[0].rotation.x = -sw * 0.8 * run; u.arms[1].rotation.x = sw * 0.8 * run;
  }
  u.arms[0].rotation.z = -0.1; u.arms[1].rotation.z = 0.1;
  const tilt = state.slide ? 1.25 : -0.12 * run;
  u.body.rotation.x += (tilt - u.body.rotation.x) * Math.min(1, (state.dt || 0.016) * 18);
  u.body.position.y = state.slide ? 0.3 : (state.air ? 0 : Math.abs(sw) * 0.08 * run);
  if (state.slide) { u.legs[0].rotation.x = -1.2; u.legs[1].rotation.x = -1.0; u.arms[0].rotation.x = 2.4; u.arms[1].rotation.x = 2.4; }
  if (u.sirens) { const on = Math.sin(t * 14) > 0; u.sirens[0].visible = on; u.sirens[1].visible = !on; }
}
