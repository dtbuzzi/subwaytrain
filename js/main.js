import { Game, SkinPreview } from './game.js';
import { SKINS } from './models.js';
import { MAPS } from './maps.js';
import { AudioSys } from './audio.js';

const FB_URL = 'https://' + 'subwaytrain-1eb71-default-rtdb' + '.firebaseio.com';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const stage = $('#stage');
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

export function fmt(t) {
  t = Math.max(0, t || 0);
  const m = Math.floor(t / 60), s = Math.floor(t % 60), ms = Math.floor((t * 1000) % 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let toastT;
function toast(msg) {
  const el = $('#toast'); if (!el) return;
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600);
}

// Injeta melhorias na UI (Título SUBWAYTRAIN, Jetpack e WASD clean)
document.title = 'SUBWAYTRAIN — Corrida';
$$('h1, .logo').forEach((el) => { if (el.textContent.includes('NO COIN')) el.innerHTML = 'SUBWAY<span style="color:#ff2e88">TRAIN</span>'; });

const jetBtn = document.createElement('button');
jetBtn.id = 'btnJetpack';
jetBtn.textContent = '🚀 JETPACK';
jetBtn.style.cssText = 'position:fixed;bottom:110px;left:50%;transform:translateX(-50%);z-index:50;padding:12px 24px;font-size:18px;font-weight:900;background:#ffbe0b;color:#1b1726;border:3px solid #1b1726;border-radius:16px;box-shadow:0 4px 0 #1b1726;cursor:pointer;display:none;';
document.body.appendChild(jetBtn);

const playBtn = $('#btnPlay') || document.querySelector('#scrMenu .btn.primary, #scrMenu button');
let jetAutoChk = null;
if (playBtn && playBtn.parentElement) {
  const wrap = document.createElement('label');
  wrap.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:8px;margin:8px 0;font-weight:800;font-size:14px;cursor:pointer;';
  wrap.innerHTML = '<input type="checkbox" id="chkJetAuto" style="width:18px;height:18px;accent-color:#ff2e88;"> 🚀 Jetpack Automático';
  playBtn.insertAdjacentElement('afterend', wrap);
  jetAutoChk = $('#chkJetAuto');
}

const keysBox = $('#keys');
if (keysBox) {
  keysBox.style.bottom = '95px';
  keysBox.querySelectorAll('small, span').forEach((el) => { if (!['W', 'A', 'S', 'D'].includes(el.textContent.trim())) el.style.display = 'none'; });
}

// API Online via Firebase Realtime Database
async function fbGet(path) {
  const r = await fetch(`${FB_URL}/${path}.json`);
  if (!r.ok) throw new Error('Erro de conexão com o banco online.');
  return r.json();
}
async function fbPut(path, data) {
  const r = await fetch(`${FB_URL}/${path}.json`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  if (!r.ok) throw new Error('Erro ao salvar no banco online.');
  return r.json();
}
const keyOf = (nick) => nick.toLowerCase().replace(/[^a-z0-9_-]/g, '_');

async function api(path, body) {
  if (path === 'register') {
    const k = keyOf(body.nick);
    const ex = await fbGet(`users/${k}`);
    if (ex) throw new Error('Esse nick já está em uso!');
    const usuario = { nick: body.nick, senha: body.senha, recorde: 0, skins: new Array() };
    await fbPut(`users/${k}`, usuario);
    return { token: k, usuario };
  }
  if (path === 'login') {
    const k = keyOf(body.nick);
    const u = await fbGet(`users/${k}`);
    if (!u || u.senha !== body.senha) throw new Error('Nick ou senha incorretos.');
    return { token: k, usuario: { nick: u.nick, recorde: u.recorde || 0, skins: u.skins || new Array() } };
  }
  if (path === 'me') {
    const u = await fbGet(`users/${body.token}`);
    if (!u) { const e = new Error('Sessão expirada'); e.status = 401; throw e; }
    return { usuario: { nick: u.nick, recorde: u.recorde || 0, skins: u.skins || new Array() } };
  }
  if (path === 'score') {
    const u = await fbGet(`users/${body.token}`);
    if (!u) throw new Error('Usuário não encontrado');
    if (body.tempo > (u.recorde || 0)) {
      u.recorde = body.tempo;
      await fbPut(`users/${body.token}/recorde`, body.tempo);
      await fbPut(`top/${body.token}`, { nick: u.nick, tempo: body.tempo });
    }
    return { usuario: { nick: u.nick, recorde: u.recorde || 0, skins: u.skins || new Array() } };
  }
  if (path === 'redeem') {
    const CODES = { ENALDO28: 'enaldinho', DOOM: 'samurai', SPIDER: 'ninja' };
    const skin = CODES[body.codigo];
    if (!skin) throw new Error('Código inválido.');
    const u = await fbGet(`users/${body.token}`);
    const skins = u.skins || new Array();
    const jaTinha = skins.includes(skin);
    if (!jaTinha) { skins.push(skin); await fbPut(`users/${body.token}/skins`, skins); }
    return { skin, jaTinha, usuario: { nick: u.nick, recorde: u.recorde || 0, skins } };
  }
  if (path === 'top') {
    const data = await fbGet('top') || {};
    const top = Object.values(data).sort((a, b) => (b.tempo || 0) - (a.tempo || 0));
    return { top };
  }
}

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } },
  del(k) { try { localStorage.removeItem(k); } catch { } },
};

const DEFAULTS = {
  fps: false, keys: isTouch, music: true, sfx: true, moveOnly: false,
  weather: 'sol', quality: isTouch ? 'medio' : 'alto', res: 'full', cw: 1024, ch: 768,
  map: 'urbano', skin: 'classico', jetAuto: false,
};
const settings = { ...DEFAULTS, ...store.get('nocoin_settings', {}) };
const saveSettings = () => store.set('nocoin_settings', settings);
let session = store.get('nocoin_session', null);
let user = null;

const audio = new AudioSys();
const game = new Game($('#game'), {
  sfx: (n) => audio.play(n),
  onGameOver: (reason, t) => gameOver(reason, t),
  onAlert: (on) => { $('#alertBox')?.classList.toggle('hidden', !on); $('#vignette')?.classList.toggle('on', on); },
  onJetpack: (on) => { if (on) jetBtn.style.display = 'none'; },
});
if (jetAutoChk) {
  jetAutoChk.checked = !!settings.jetAuto;
  game.jetpackAuto = !!settings.jetAuto;
  jetAutoChk.addEventListener('change', () => { settings.jetAuto = jetAutoChk.checked; game.jetpackAuto = settings.jetAuto; saveSettings(); });
}
jetBtn.addEventListener('click', () => { game.activateJetpack(); jetBtn.style.display = 'none'; });

game.setQuality(settings.quality);
game.setWeather(settings.weather);
const mapById = (id) => MAPS.find((m) => m.id === id) || MAPS[0];
game.setMap(mapById(settings.map));
audio.setTheme(mapById(settings.map));
const unlocked = (id) => !SKINS.find((s) => s.id === id)?.secreta || (user?.skins || new Array()).includes(id);
game.setSkin(settings.skin || 'classico');
audio.setOptions({ music: settings.music, sfx: settings.sfx, moveOnly: settings.moveOnly });
const RES = { cel: new Array(400, 720), classico: new Array(600, 800), hd: new Array(1280, 720) };
function applyRes() {
  let w, h;
  if (settings.res === 'full') {
    stage.classList.remove('windowed'); stage.style.width = ''; stage.style.height = '';
    w = stage.clientWidth; h = stage.clientHeight;
  } else {
    const [rw, rh] = settings.res === 'custom' ? [settings.cw, settings.ch] : RES[settings.res];
    const sc = Math.min(1, (innerWidth - 20) / rw, (innerHeight - 20) / rh);
    w = Math.round(rw * sc); h = Math.round(rh * sc);
    stage.classList.add('windowed'); stage.style.width = w + 'px'; stage.style.height = h + 'px';
  }
  game.resize(w, h);
}
addEventListener('resize', applyRes);
document.addEventListener('fullscreenchange', applyRes);
applyRes();

const SCREENS = ['scrAuth', 'scrLoading', 'scrMenu', 'scrMaps', 'scrSkins', 'scrTop', 'scrSettings', 'scrPause', 'scrOver', 'scrHelp'];
let current = 'scrLoading', returnTo = 'scrMenu';
function show(id) {
  SCREENS.forEach((s) => $('#' + s)?.classList.toggle('hidden', s !== id));
  current = id;
  if (id === 'scrMenu') refreshMenu();
  if (id === 'scrSkins') renderSkins();
  if (id === 'scrMaps') renderMaps();
  if (id === 'scrTop') loadTop();
  if (id === 'scrSettings') syncSettingsUI();
  applyDisplay();
}
function hideScreens() { SCREENS.forEach((s) => $('#' + s)?.classList.add('hidden')); current = null; applyDisplay(); }

$$('[data-open]').forEach((b) => b.addEventListener('click', () => {
  audio.unlock(); audio.play('click'); returnTo = 'scrMenu'; show(b.dataset.open);
  if (b.dataset.tab) setTab(b.dataset.tab);
  else if (b.dataset.open === 'scrSkins') setTab('skins');
}));
$$('.btn.back').forEach((b) => b.addEventListener('click', () => { audio.play('click'); show(returnTo); }));

function refreshMenu() {
  if ($('#mNick')) $('#mNick').textContent = user ? user.nick : '—';
  if ($('#mBest')) $('#mBest').textContent = fmt(user?.recorde || 0);
  if ($('#mMap')) $('#mMap').textContent = mapById(settings.map).nome;
  if ($('#mSkin')) $('#mSkin').textContent = SKINS.find((s) => s.id === game.skin)?.nome || '';
  if ($('#btnLogout')) $('#btnLogout').textContent = user?.guest ? 'Criar conta / Fazer login' : 'Sair da conta';
}

let authMode = 'register';
function setAuthMode(m) {
  authMode = m;
  $('#authTitle').textContent = m === 'register' ? 'Criar conta' : 'Fazer login';
  $('#authSubmit').textContent = m === 'register' ? 'CADASTRAR' : 'ENTRAR';
  $('#authToggle').textContent = m === 'register' ? 'Já tem conta? Fazer Login' : 'Não tem conta? Cadastre-se';
  $('#authErr').textContent = '';
}
$('#authToggle').addEventListener('click', () => setAuthMode(authMode === 'register' ? 'login' : 'register'));
$('#authForm').addEventListener('submit', async (e) => {
  e.preventDefault(); audio.unlock();
  const nick = $('#inNick').value.trim(), senha = $('#inPass').value, btn = $('#authSubmit');
  $('#authErr').textContent = '';
  if (nick.length < 3) { $('#authErr').textContent = 'O nick precisa ter pelo menos 3 caracteres.'; return; }
  if (senha.length < 4) { $('#authErr').textContent = 'A senha precisa ter pelo menos 4 caracteres.'; return; }
  btn.disabled = true;
  try {
    const r = await api(authMode, { nick, senha });
    loginOk(r.token, r.usuario);
    toast(authMode === 'register' ? `Bem-vindo(a), ${r.usuario.nick}!` : `Olá de novo, ${r.usuario.nick}!`);
  } catch (err) { $('#authErr').textContent = err.message; } finally { btn.disabled = false; }
});
$('#guestBtn').addEventListener('click', () => {
  audio.unlock();
  const g = store.get('nocoin_guest', { recorde: 0, skins: new Array() });
  user = { nick: 'Convidado', recorde: g.recorde, skins: g.skins, guest: true };
  afterLogin(); toast('Modo convidado: seu tempo não entra no Top Global.');
});
function loginOk(token, usuario) {
  session = { nick: usuario.nick, token, usuario }; store.set('nocoin_session', session);
  user = { ...usuario, guest: false }; afterLogin();
}
function afterLogin() {
  if (settings.skin && unlocked(settings.skin) && game.skin !== settings.skin) game.setSkin(settings.skin);
  $('#inPass').value = ''; show('scrMenu');
}
$('#btnLogout').addEventListener('click', () => {
  const wasGuest = !!user?.guest; session = null; store.del('nocoin_session'); user = null;
  setAuthMode(wasGuest ? 'register' : 'login'); show('scrAuth');
});
function saveGuest() { if (user?.guest) store.set('nocoin_guest', { recorde: user.recorde, skins: user.skins }); }

function renderMaps() {
  $('#mapList').innerHTML = MAPS.map((m) => `
    <button class="map-card ${m.id === settings.map ? 'sel' : ''}" data-map="${m.id}">
      <div class="map-sw" style="background:${m.preview[0]}"><i></i><i style="background:linear-gradient(90deg,${m.preview[1]} 50%,${m.preview[2]} 50%)"></i><i style="background:${m.preview[3]}"></i></div>
      <div><b>${m.nome}${m.id === 'natal' ? ' 🎄' : ''}</b><small>${m.desc}</small></div>
    </button>`).join('');
  $$('.map-card').forEach((c) => c.addEventListener('click', () => {
    audio.play('click'); settings.map = c.dataset.map; saveSettings();
    const m = mapById(settings.map); game.setMap(m); audio.setTheme(m); renderMaps(); toast(`Mapa: ${m.nome}`);
  }));
}
let preview, viewSkin = null;
function setTab(t) {
  $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
  $('#tabSkins').classList.toggle('hidden', t !== 'skins');
  $('#tabCodes').classList.toggle('hidden', t !== 'codes');
  if (t === 'codes') { $('#codeMsg').textContent = ''; setTimeout(() => $('#inCode').focus(), 50); }
}
$$('.tab').forEach((b) => b.addEventListener('click', () => { audio.play('click'); setTab(b.dataset.tab); }));
const SKIN_SW = {
  classico: 'linear-gradient(90deg,#1e88e5 60%,#e53935 60%)', ninja: 'linear-gradient(90deg,#1b1b2f 60%,#00f0ff 60%)',
  fantasma: 'linear-gradient(90deg,#b15cff 60%,#00f5ff 60%)', samurai: 'linear-gradient(90deg,#f2c230 60%,#b71c1c 60%)',
  robo: 'linear-gradient(90deg,#8d99ae 60%,#ff2e88 60%)', noel: 'linear-gradient(90deg,#d62828 60%,#ffffff 60%)',
  enaldinho: 'linear-gradient(90deg,#e62020 50%,#1f4fd1 50%)',
};
function renderSkins() {
  if (!preview) preview = new SkinPreview($('#skinCanvas'));
  if (!viewSkin) viewSkin = game.skin;
  $('#skinList').innerHTML = SKINS.map((s) => {
    const ok = unlocked(s.id);
    return `<button class="skin-item ${s.id === game.skin ? 'sel' : ''} ${s.id === viewSkin ? 'view' : ''} ${ok ? '' : 'locked'}" data-skin="${s.id}">
      ${s.secreta ? `<span class="tagx">${ok ? 'SECRETA' : '🔒 CÓDIGO'}</span>` : ''}
      <div class="sw" style="background:${ok ? SKIN_SW[s.id] : 'repeating-linear-gradient(45deg,#b9b2c4 0 8px,#d4cedd 8px 16px)'}"></div>${ok ? s.nome : '???'}</button>`;
  }).join('');
  $$('.skin-item').forEach((b) => b.addEventListener('click', () => { audio.play('click'); viewSkin = b.dataset.skin; renderSkins(); }));
  const s = SKINS.find((x) => x.id === viewSkin), ok = unlocked(viewSkin);
  $('#pvName').textContent = ok ? s.nome : 'Skin Secreta';
  $('#pvDesc').textContent = ok ? s.desc : 'Códigos: ENALDO28, DOOM, SPIDER';
  const btn = $('#btnUseSkin');
  btn.disabled = !ok || viewSkin === game.skin;
  btn.textContent = !ok ? '🔒 BLOQUEADA' : viewSkin === game.skin ? '✔ EM USO' : 'USAR ESTA SKIN';
  preview.show(viewSkin, !ok);
}
$('#btnUseSkin').addEventListener('click', () => {
  if (!unlocked(viewSkin)) return;
  audio.play('click'); game.setSkin(viewSkin); settings.skin = viewSkin; saveSettings(); renderSkins(); toast('Skin equipada!');
});
$('#codeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = $('#inCode').value.trim().toUpperCase(), msg = $('#codeMsg');
  msg.className = 'msg'; msg.textContent = 'Verificando…';
  try {
    let skin, ja;
    if (user?.guest) {
      const MAP_C = { ENALDO28: 'enaldinho', DOOM: 'samurai', SPIDER: 'ninja' };
      skin = MAP_C[code]; if (!skin) throw new Error('Código inválido.');
      ja = user.skins.includes(skin); if (!ja) user.skins.push(skin); saveGuest();
    } else {
      const r = await api('redeem', { nick: session.nick, token: session.token, codigo: code });
      skin = r.skin; ja = r.jaTinha; user = { ...r.usuario, guest: false }; session.usuario = r.usuario; store.set('nocoin_session', session);
    }
    const nome = SKINS.find((s) => s.id === skin)?.nome;
    msg.className = 'msg ok'; msg.textContent = ja ? `Você já tem a skin ${nome}!` : `🎉 Skin "${nome}" desbloqueada!`;
    audio.play('record'); $('#inCode').value = ''; viewSkin = skin;
    setTimeout(() => { if (current === 'scrSkins') { setTab('skins'); renderSkins(); } }, 1000);
  } catch (err) { msg.className = 'msg bad'; msg.textContent = err.message; audio.play('bump'); }
});

async function loadTop() {
  const ol = $('#topList'); ol.innerHTML = '<li class="empty">Carregando Top Global…</li>';
  try {
    const { top } = await api('top');
    if (!top.length) { ol.innerHTML = '<li class="empty">Ninguém no ranking ainda. Seja o primeiro!</li>'; return; }
    const me = user && !user.guest ? user.nick.toLowerCase() : '';
    ol.innerHTML = top.slice(0, 30).map((e, i) => `
      <li class="${i < 3 ? 'p' + (i + 1) : ''} ${e.nick.toLowerCase() === me ? 'me' : ''}">
        <span class="pos">${['🥇', '🥈', '🥉'][i] || i + 1 + 'º'}</span><span>${esc(e.nick)}</span><span class="t">${fmt(e.tempo)}</span>
      </li>`).join('');
  } catch (err) { ol.innerHTML = `<li class="empty">Erro ao carregar ranking.</li>`; }
}

function syncSettingsUI() {
  $$('[data-set]').forEach((i) => (i.checked = !!settings[i.dataset.set]));
  $$('[data-seg]').forEach((g) => g.querySelectorAll('button').forEach((b) => b.classList.toggle('on', settings[g.dataset.seg] === b.dataset.v)));
}
function applyDisplay() {
  $('#fps')?.classList.toggle('hidden', !settings.fps);
  $('#keys')?.classList.toggle('hidden', !settings.keys || !(game.state === 'playing' || game.state === 'paused'));
}
$$('[data-set]').forEach((i) => i.addEventListener('change', () => {
  settings[i.dataset.set] = i.checked; saveSettings();
  audio.setOptions({ music: settings.music, sfx: settings.sfx, moveOnly: settings.moveOnly });
  applyDisplay(); audio.play('click');
}));
$$('[data-seg]').forEach((g) => g.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
  const key = g.dataset.seg, v = b.dataset.v; settings[key] = v; saveSettings(); audio.play('click');
  if (key === 'weather') game.setWeather(v); if (key === 'quality') game.setQuality(v);
  if (key === 'res') { if (v === 'full') document.documentElement.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); applyRes(); }
  syncSettingsUI();
})));

function startRun() {
  audio.unlock(); audio.play('click'); hideScreens();
  $('#hud')?.classList.remove('hidden'); $('#alertBox')?.classList.add('hidden'); $('#vignette')?.classList.remove('on');
  game.start(); applyDisplay();
}
function pauseRun() { if (game.state !== 'playing') return; game.state = 'paused'; show('scrPause'); }
function resumeRun() { if (game.state !== 'paused') return; hideScreens(); game.state = 'playing'; applyDisplay(); }
function quitToMenu() {
  game.toMenu(); $('#hud')?.classList.add('hidden'); $('#alertBox')?.classList.add('hidden'); $('#vignette')?.classList.remove('on');
  jetBtn.style.display = 'none'; show('scrMenu');
}
async function gameOver(reason, tempo) {
  $('#hud')?.classList.add('hidden'); jetBtn.style.display = 'none';
  if ($('#overReason')) $('#overReason').textContent = reason;
  if ($('#overTime')) $('#overTime').textContent = fmt(tempo);
  const isNew = tempo > (user?.recorde || 0);
  if (user && isNew) {
    user.recorde = tempo;
    if (user.guest) saveGuest();
    else { try { const r = await api('score', { token: session.token, tempo }); user = { ...r.usuario, guest: false }; session.usuario = r.usuario; store.set('nocoin_session', session); } catch { } }
  }
  if ($('#overBest')) $('#overBest').textContent = fmt(user?.recorde || 0);
  $('#overNew')?.classList.toggle('hidden', !isNew);
  show('scrOver');
}

$('#btnPlay')?.addEventListener('click', startRun);
$('#btnPause')?.addEventListener('click', pauseRun);
$('#btnResume')?.addEventListener('click', resumeRun);
$('#btnRestart')?.addEventListener('click', startRun);
$('#btnAgain')?.addEventListener('click', startRun);
$$('[data-menu]').forEach((b) => b.addEventListener('click', quitToMenu));

const KEY_MAP = { ArrowLeft: 'a', KeyA: 'a', ArrowRight: 'd', KeyD: 'd', ArrowUp: 'w', KeyW: 'w', Space: 'w', ArrowDown: 's', KeyS: 's' };
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') { if (game.state === 'playing') pauseRun(); else if (game.state === 'paused') resumeRun(); return; }
  const k = KEY_MAP[e.code]; if (!k) return;
  const el = document.querySelector('[data-key="' + k + '"]'); if (el) { el.classList.add('active'); el.style.background = '#fff'; el.style.color = '#000'; }
  if (game.state !== 'playing') return;
  e.preventDefault();
  if (k === 'a') game.changeLane(-1); else if (k === 'd') game.changeLane(1); else if (k === 'w') game.jump(); else if (k === 's') game.slide();
});
addEventListener('keyup', (e) => {
  const k = KEY_MAP[e.code]; if (!k) return;
  const el = document.querySelector('[data-key="' + k + '"]'); if (el) { el.classList.remove('active'); el.style.background = ''; el.style.color = ''; }
});
$$('[data-key]').forEach((b) => {
  const k = b.dataset.key;
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault(); audio.unlock(); b.style.background = '#fff'; b.style.color = '#000';
    if (game.state !== 'playing') return;
    if (k === 'a') game.changeLane(-1); else if (k === 'd') game.changeLane(1); else if (k === 'w') game.jump(); else if (k === 's') game.slide();
  });
  b.addEventListener('pointerup', () => { b.style.background = ''; b.style.color = ''; });
});

let last = performance.now(), frames = 0, fpsT = 0;
function loop(now) {
  const dt = (now - last) / 1000; last = now;
  game.frame(dt);
  if (game.state === 'playing') {
    if ($('#hudTime')) $('#hudTime').textContent = fmt(game.elapsed);
    jetBtn.style.display = game.jetpackAvailT > 0 && game.jetpackT <= 0 ? 'block' : 'none';
  }
  if (current === 'scrSkins' && preview) preview.render(dt);
  if (settings.fps) { frames++; fpsT += dt; if (fpsT >= 0.5) { $('#fps').textContent = Math.round(frames / fpsT) + ' FPS'; frames = 0; fpsT = 0; } }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

(async () => {
  setAuthMode('register');
  if (session?.token) {
    try { const r = await api('me', { token: session.token }); user = { ...r.usuario, guest: false }; afterLogin(); return; }
    catch { session = null; store.del('nocoin_session'); }
  }
  show('scrAuth');
})();
