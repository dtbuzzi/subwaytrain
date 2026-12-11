import { Game, SkinPreview } from './game.js';
import { SKINS } from './models.js';
import { MAPS } from './maps.js';
import { AudioSys } from './audio.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const stage = $('#stage');
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

// ---------- Utilidades ----------
export function fmt(t) {
  t = Math.max(0, t || 0);
  const m = Math.floor(t / 60), s = Math.floor(t % 60), ms = Math.floor((t * 1000) % 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let toastT;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600);
}
async function api(path, body) {
  const r = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  let data = {};
  try { data = await r.json(); } catch { /* sem corpo */ }
  if (!r.ok) { const e = new Error(data.erro || 'Falha de conexão com o servidor.'); e.status = r.status; throw e; }
  return data;
}
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

// ---------- Estado ----------
const DEFAULTS = {
  fps: false, keys: isTouch, music: true, sfx: true, moveOnly: false,
  weather: 'sol', quality: isTouch ? 'medio' : 'alto', res: 'full', cw: 1024, ch: 768,
  map: 'urbano', skin: 'classico',
};
const settings = { ...DEFAULTS, ...store.get('nocoin_settings', {}) };
const saveSettings = () => store.set('nocoin_settings', settings);
let session = store.get('nocoin_session', null); // { nick, token, usuario }
let user = null; // { nick, recorde, skins, guest }

// ---------- Jogo ----------
const audio = new AudioSys();
const game = new Game($('#game'), {
  sfx: (n) => audio.play(n),
  onGameOver: (reason, t) => gameOver(reason, t),
  onAlert: (on) => { $('#alertBox').classList.toggle('hidden', !on); $('#vignette').classList.toggle('on', on); },
});
game.setQuality(settings.quality);
game.setWeather(settings.weather);
const mapById = (id) => MAPS.find((m) => m.id === id) || MAPS[0];
game.setMap(mapById(settings.map));
audio.setTheme(mapById(settings.map));
const unlocked = (id) => !SKINS.find((s) => s.id === id)?.secreta || (user?.skins || []).includes(id);
game.setSkin(settings.skin === 'enaldinho' ? 'classico' : settings.skin);
audio.setOptions({ music: settings.music, sfx: settings.sfx, moveOnly: settings.moveOnly });

// ---------- Resolução ----------
const RES = { cel: [400, 720], classico: [600, 800], hd: [1280, 720] };
function applyRes() {
  let w, h;
  if (settings.res === 'full') {
    stage.classList.remove('windowed');
    stage.style.width = ''; stage.style.height = '';
    w = stage.clientWidth; h = stage.clientHeight;
  } else {
    const [rw, rh] = settings.res === 'custom' ? [settings.cw, settings.ch] : RES[settings.res];
    const sc = Math.min(1, (innerWidth - 20) / rw, (innerHeight - 20) / rh);
    w = Math.round(rw * sc); h = Math.round(rh * sc);
    stage.classList.add('windowed');
    stage.style.width = w + 'px'; stage.style.height = h + 'px';
  }
  game.resize(w, h);
}
addEventListener('resize', applyRes);
document.addEventListener('fullscreenchange', applyRes);
applyRes();

// ---------- Telas ----------
const SCREENS = ['scrAuth', 'scrLoading', 'scrMenu', 'scrMaps', 'scrSkins', 'scrTop', 'scrSettings', 'scrPause', 'scrOver', 'scrHelp'];
let current = 'scrLoading';
let returnTo = 'scrMenu';
function show(id) {
  SCREENS.forEach((s) => $('#' + s).classList.toggle('hidden', s !== id));
  current = id;
  if (id === 'scrMenu') refreshMenu();
  if (id === 'scrSkins') renderSkins();
  if (id === 'scrMaps') renderMaps();
  if (id === 'scrTop') loadTop();
  if (id === 'scrSettings') syncSettingsUI();
}
function hideScreens() { SCREENS.forEach((s) => $('#' + s).classList.add('hidden')); current = null; }

$$('[data-open]').forEach((b) => b.addEventListener('click', () => {
  audio.unlock(); audio.play('click');
  returnTo = 'scrMenu';
  show(b.dataset.open);
  if (b.dataset.tab) setTab(b.dataset.tab);
  else if (b.dataset.open === 'scrSkins') setTab('skins');
}));
$$('.btn.back').forEach((b) => b.addEventListener('click', () => { audio.play('click'); show(returnTo); }));

function refreshMenu() {
  $('#mNick').textContent = user ? user.nick : '—';
  $('#mBest').textContent = fmt(user?.recorde || 0);
  $('#mMap').textContent = mapById(settings.map).nome;
  $('#mSkin').textContent = SKINS.find((s) => s.id === game.skin)?.nome || '';
  $('#btnLogout').textContent = user?.guest ? 'Criar conta / Fazer login' : 'Sair da conta';
}

// ---------- Autenticação ----------
let authMode = 'register';
function setAuthMode(m) {
  authMode = m;
  $('#authTitle').textContent = m === 'register' ? 'Criar conta' : 'Fazer login';
  $('#authSubmit').textContent = m === 'register' ? 'CADASTRAR' : 'ENTRAR';
  $('#authToggle').textContent = m === 'register' ? 'Já tem conta? Fazer Login' : 'Não tem conta? Cadastre-se';
  $('#inPass').autocomplete = m === 'register' ? 'new-password' : 'current-password';
  $('#authErr').textContent = '';
}
$('#authToggle').addEventListener('click', () => setAuthMode(authMode === 'register' ? 'login' : 'register'));
$('#authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  audio.unlock();
  const nick = $('#inNick').value.trim(), senha = $('#inPass').value;
  const btn = $('#authSubmit');
  $('#authErr').textContent = '';
  if (nick.length < 3) { $('#authErr').textContent = 'O nick precisa ter pelo menos 3 caracteres.'; return; }
  if (senha.length < 4) { $('#authErr').textContent = 'A senha precisa ter pelo menos 4 caracteres.'; return; }
  btn.disabled = true;
  try {
    const r = await api(authMode, { nick, senha });
    loginOk(r.token, r.usuario);
    toast(authMode === 'register' ? `Bem-vindo(a), ${r.usuario.nick}!` : `Olá de novo, ${r.usuario.nick}!`);
  } catch (err) {
    $('#authErr').textContent = err.message;
  } finally { btn.disabled = false; }
});
$('#guestBtn').addEventListener('click', () => {
  audio.unlock();
  const g = store.get('nocoin_guest', { recorde: 0, skins: [] });
  user = { nick: 'Convidado', recorde: g.recorde, skins: g.skins, guest: true };
  afterLogin();
  toast('Modo convidado: seu tempo não entra no Top Global.');
});
function loginOk(token, usuario) {
  session = { nick: usuario.nick, token, usuario };
  store.set('nocoin_session', session);
  user = { ...usuario, guest: false };
  afterLogin();
}
function afterLogin() {
  if (settings.skin && unlocked(settings.skin) && game.skin !== settings.skin) game.setSkin(settings.skin);
  $('#inPass').value = '';
  show('scrMenu');
}
$('#btnLogout').addEventListener('click', () => {
  const wasGuest = !!user?.guest;
  session = null; store.del('nocoin_session'); user = null;
  if (game.skin === 'enaldinho') game.setSkin('classico');
  setAuthMode(wasGuest ? 'register' : 'login');
  show('scrAuth');
});
function saveGuest() { if (user?.guest) store.set('nocoin_guest', { recorde: user.recorde, skins: user.skins }); }

async function boot() {
  setAuthMode('register');
  if (session?.token) {
    try {
      const r = await api('me', { nick: session.nick, token: session.token });
      user = { ...r.usuario, guest: false };
      session.usuario = r.usuario; store.set('nocoin_session', session);
      afterLogin();
      return;
    } catch (e) {
      if (e.status === 401) { session = null; store.del('nocoin_session'); setAuthMode('login'); }
      else if (session.usuario) { user = { ...session.usuario, guest: false }; afterLogin(); toast('Sem conexão: usando dados salvos.'); return; }
    }
  }
  show('scrAuth');
}

// ---------- Mapas ----------
function renderMaps() {
  $('#mapList').innerHTML = MAPS.map((m) => `
    <button class="map-card ${m.id === settings.map ? 'sel' : ''}" data-map="${m.id}">
      <div class="map-sw" style="background:${m.preview[0]}"><i></i><i style="background:linear-gradient(90deg,${m.preview[1]} 50%,${m.preview[2]} 50%)"></i><i style="background:${m.preview[3]}"></i></div>
      <div><b>${m.nome}${m.id === 'natal' ? ' 🎄' : ''}</b><small>${m.desc}</small></div>
    </button>`).join('');
  $$('.map-card').forEach((c) => c.addEventListener('click', () => {
    audio.play('click');
    settings.map = c.dataset.map; saveSettings();
    const m = mapById(settings.map);
    game.setMap(m); audio.setTheme(m);
    renderMaps();
    toast(`Mapa: ${m.nome}`);
  }));
}

// ---------- Skins & Códigos ----------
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
  const s = SKINS.find((x) => x.id === viewSkin);
  const ok = unlocked(viewSkin);
  $('#pvName').textContent = ok ? s.nome : 'Skin Secreta';
  $('#pvDesc').textContent = ok ? s.desc : 'Desbloqueie digitando o código certo na aba "Códigos".';
  const btn = $('#btnUseSkin');
  btn.disabled = !ok || viewSkin === game.skin;
  btn.textContent = !ok ? '🔒 BLOQUEADA' : viewSkin === game.skin ? '✔ EM USO' : 'USAR ESTA SKIN';
  preview.show(viewSkin, !ok);
}
$('#btnUseSkin').addEventListener('click', () => {
  if (!unlocked(viewSkin)) return;
  audio.play('click');
  game.setSkin(viewSkin); settings.skin = viewSkin; saveSettings();
  renderSkins(); toast('Skin equipada!');
});
$('#codeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = $('#inCode').value.trim().toUpperCase();
  const msg = $('#codeMsg');
  msg.className = 'msg'; msg.textContent = 'Verificando…';
  if (!code) { msg.textContent = 'Digite um código.'; return; }
  try {
    let skin, ja;
    if (user?.guest) {
      if (code !== 'ENALDO28') throw new Error('Código inválido.');
      skin = 'enaldinho'; ja = user.skins.includes(skin);
      if (!ja) user.skins.push(skin); saveGuest();
    } else {
      const r = await api('redeem', { nick: session.nick, token: session.token, codigo: code });
      skin = r.skin; ja = r.jaTinha; user = { ...r.usuario, guest: false };
      session.usuario = r.usuario; store.set('nocoin_session', session);
    }
    const nome = SKINS.find((s) => s.id === skin)?.nome;
    msg.className = 'msg ok';
    msg.textContent = ja ? `Você já tem a skin ${nome}!` : `🎉 Skin secreta "${nome}" desbloqueada!`;
    audio.play('record');
    $('#inCode').value = '';
    viewSkin = skin;
    setTimeout(() => { if (current === 'scrSkins') { setTab('skins'); renderSkins(); } }, 1100);
  } catch (err) {
    msg.className = 'msg bad'; msg.textContent = err.message;
    audio.play('bump');
  }
});

// ---------- Top Global ----------
async function loadTop() {
  const ol = $('#topList');
  ol.innerHTML = '<li class="empty">Carregando ranking…</li>';
  try {
    const { top } = await api('top');
    if (!top.length) { ol.innerHTML = '<li class="empty">Ninguém no ranking ainda. Seja o primeiro!</li>'; return; }
    const me = user && !user.guest ? user.nick.toLowerCase() : '';
    ol.innerHTML = top.slice(0, 30).map((e, i) => `
      <li class="${i < 3 ? 'p' + (i + 1) : ''} ${e.nick.toLowerCase() === me ? 'me' : ''}">
        <span class="pos">${['🥇', '🥈', '🥉'][i] || i + 1 + 'º'}</span><span>${esc(e.nick)}</span><span class="t">${fmt(e.tempo)}</span>
      </li>`).join('');
  } catch (err) {
    ol.innerHTML = `<li class="empty">Não foi possível carregar o ranking. ${esc(err.message)}</li>`;
  }
}

// ---------- Configurações ----------
function syncSettingsUI() {
  $$('[data-set]').forEach((i) => (i.checked = !!settings[i.dataset.set]));
  $$('[data-seg]').forEach((g) => g.querySelectorAll('button').forEach((b) => b.classList.toggle('on', settings[g.dataset.seg] === b.dataset.v)));
  $('#customRes').classList.toggle('show', settings.res === 'custom');
  $('#inCW').value = settings.cw; $('#inCH').value = settings.ch;
}
function applyDisplay() {
  $('#fps').classList.toggle('hidden', !settings.fps);
  $('#keys').classList.toggle('hidden', !settings.keys || !(game.state === 'playing' || game.state === 'paused'));
}
$$('[data-set]').forEach((i) => i.addEventListener('change', () => {
  settings[i.dataset.set] = i.checked;
  if (i.dataset.set === 'moveOnly' && i.checked) toast('Só sons de pulo, deslize e troca de faixa.');
  saveSettings();
  audio.setOptions({ music: settings.music, sfx: settings.sfx, moveOnly: settings.moveOnly });
  applyDisplay();
  audio.play('click');
}));
$$('[data-seg]').forEach((g) => g.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
  const key = g.dataset.seg, v = b.dataset.v;
  settings[key] = v; saveSettings();
  audio.play('click');
  if (key === 'weather') game.setWeather(v);
  if (key === 'quality') game.setQuality(v);
  if (key === 'res') {
    if (v === 'full') { document.documentElement.requestFullscreen?.().catch(() => {}); }
    else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    applyRes();
  }
  syncSettingsUI();
})));
$('#btnApplyRes').addEventListener('click', () => {
  const w = Math.round(Number($('#inCW').value)), h = Math.round(Number($('#inCH').value));
  if (!(w >= 240 && w <= 3840 && h >= 240 && h <= 2160)) { toast('Use largura entre 240–3840 e altura entre 240–2160.'); return; }
  settings.cw = w; settings.ch = h; settings.res = 'custom'; saveSettings();
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  applyRes(); syncSettingsUI(); toast(`Resolução ${w}x${h} aplicada.`);
});

// ---------- Partida ----------
let overAt = 0;
function startGame() {
  audio.unlock();
  document.activeElement?.blur?.();
  hideScreens();
  $('#hud').classList.remove('hidden');
  $('#alertBox').classList.add('hidden'); $('#vignette').classList.remove('on');
  $('#hudBest').textContent = 'Recorde: ' + fmt(user?.recorde || 0);
  game.start();
  audio.intensity = 0.5;
  applyDisplay();
}
function pause() {
  if (game.state !== 'playing') return;
  game.state = 'paused';
  returnTo = 'scrPause';
  show('scrPause');
}
function resume() {
  if (game.state !== 'paused') return;
  hideScreens();
  game.state = 'playing';
  applyDisplay();
}
function toMenu() {
  game.toMenu();
  $('#hud').classList.add('hidden');
  $('#alertBox').classList.add('hidden'); $('#vignette').classList.remove('on');
  returnTo = 'scrMenu';
  show('scrMenu');
  applyDisplay();
}
function gameOver(reason, t) {
  overAt = performance.now();
  const best = user?.recorde || 0;
  const isNew = t > best && t > 0;
  $('#overReason').textContent = reason;
  $('#overTime').textContent = fmt(t);
  $('#overNew').classList.toggle('hidden', !isNew);
  if (isNew && user) {
    user.recorde = t;
    setTimeout(() => audio.play('record'), 350);
    if (user.guest) saveGuest();
    else if (session) {
      api('score', { nick: session.nick, token: session.token, tempo: t })
        .then((r) => { session.usuario = r.usuario; store.set('nocoin_session', session); if (r.novoRecorde) toast('Recorde salvo no Top Global!'); })
        .catch((e) => toast(e.status === 401 ? 'Sessão expirada: faça login para salvar recordes.' : 'Não foi possível salvar o recorde online.'));
    }
  }
  $('#overBest').textContent = fmt(user?.recorde || t);
  $('#hudBest').textContent = 'Recorde: ' + fmt(user?.recorde || t);
  returnTo = 'scrOver';
  show('scrOver');
  applyDisplay();
}
$('#btnPlay').addEventListener('click', startGame);
$('#btnRetry').addEventListener('click', startGame);
$('#btnOverMenu').addEventListener('click', toMenu);
$('#btnPause').addEventListener('click', pause);
$('#btnResume').addEventListener('click', resume);
$('#btnPauseMenu').addEventListener('click', toMenu);
$('#btnPauseSettings').addEventListener('click', () => { returnTo = 'scrPause'; show('scrSettings'); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// ---------- Controles ----------
const ACTIONS = {
  left: () => game.changeLane(-1), right: () => game.changeLane(1),
  up: () => game.jump(), down: () => game.slide(),
};
const KEYMAP = {
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyW: 'up', ArrowUp: 'up', Space: 'up', KeyS: 'down', ArrowDown: 'down',
};
const keyEl = (k) => document.querySelector(`.key[data-k="${k}"]`);
function flashKey(k) { const el = keyEl(k); if (!el) return; el.classList.add('on'); setTimeout(() => el.classList.remove('on'), 120); }

addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  const a = KEYMAP[e.code];
  if (game.state === 'playing') {
    if (a) { e.preventDefault(); if (!e.repeat || a === 'up') { ACTIONS[a](); flashKey(a); } }
    else if (e.code === 'Escape' || e.code === 'KeyP') pause();
  } else if (game.state === 'paused' && current === 'scrPause' && (e.code === 'Escape' || e.code === 'KeyP')) resume();
  else if (game.state === 'over' && current === 'scrOver' && (e.code === 'Space' || e.code === 'Enter') && !e.repeat) {
    e.preventDefault();
    if (performance.now() - overAt > 180) startGame();
  } else if (game.state === 'menu' && current === 'scrMenu' && e.code === 'Enter' && document.activeElement === document.body) startGame();
});

$$('.key').forEach((el) => {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    audio.unlock();
    ACTIONS[el.dataset.k]();
    flashKey(el.dataset.k);
  });
});

// Swipe (toque)
let tStart = null;
stage.addEventListener('touchstart', (e) => {
  if (game.state !== 'playing' || e.target.closest('button')) return;
  const t = e.changedTouches[0];
  tStart = { x: t.clientX, y: t.clientY, used: false };
}, { passive: true });
stage.addEventListener('touchmove', (e) => {
  if (!tStart || tStart.used || game.state !== 'playing') return;
  const t = e.changedTouches[0];
  const dx = t.clientX - tStart.x, dy = t.clientY - tStart.y;
  const th = 26;
  if (Math.abs(dx) < th && Math.abs(dy) < th) return;
  if (Math.abs(dx) > Math.abs(dy)) ACTIONS[dx > 0 ? 'right' : 'left']();
  else ACTIONS[dy < 0 ? 'up' : 'down']();
  // permite um novo swipe sem tirar o dedo
  tStart = { x: t.clientX, y: t.clientY, used: false };
}, { passive: true });
stage.addEventListener('touchend', () => { tStart = null; }, { passive: true });
stage.addEventListener('touchmove', (e) => { if (game.state === 'playing') e.preventDefault(); }, { passive: false });

// ---------- Loop principal ----------
let last = performance.now(), fpsN = 0, fpsT = 0;
const timerEl = $('#timer'), fpsEl = $('#fps'), alertBar = $('#alertBar');
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  game.frame(dt);
  if (game.state === 'playing' || game.state === 'over') {
    timerEl.textContent = fmt(game.elapsed);
    if (game.alertT > 0) alertBar.style.width = (game.alertT / 4.5) * 100 + '%';
    audio.intensity = Math.min(1, 0.4 + game.elapsed / 90);
  }
  if (current === 'scrSkins' && preview) preview.render(dt);
  fpsN++; fpsT += dt;
  if (fpsT >= 0.5) { fpsEl.textContent = Math.round(fpsN / fpsT) + ' FPS'; fpsN = 0; fpsT = 0; }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

applyDisplay();
boot();
