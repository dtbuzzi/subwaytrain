// Música e efeitos 100% procedurais com Web Audio API
const MOVE_SOUNDS = new Set(['jump', 'slide', 'lane', 'land']);

export class AudioSys {
  constructor() {
    this.ctx = null;
    this.opts = { music: true, sfx: true, moveOnly: false };
    this.theme = null;
    this.step = 0;
    this.nextT = 0;
    this.timer = null;
    this.intensity = 0.5;
  }
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.55; this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain(); this.musicGain.connect(this.master);
      this.sfxGain = this.ctx.createGain(); this.sfxGain.gain.value = 0.8; this.sfxGain.connect(this.master);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.applyOpts();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (!this.timer) this.startSeq();
  }
  setOptions(o) { Object.assign(this.opts, o); this.applyOpts(); }
  applyOpts() {
    if (!this.ctx) return;
    const on = this.opts.music && !this.opts.moveOnly;
    this.musicGain.gain.setTargetAtTime(on ? 0.32 : 0, this.ctx.currentTime, 0.1);
  }
  setTheme(m) { this.theme = m.music; }

  // ---------- Sequenciador ----------
  startSeq() {
    this.nextT = this.ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 25);
  }
  schedule() {
    if (!this.theme || !this.ctx) return;
    if (this.musicGain.gain.value < 0.001 && !(this.opts.music && !this.opts.moveOnly)) { this.nextT = this.ctx.currentTime + 0.05; return; }
    const spb = 60 / this.theme.bpm / 4;
    while (this.nextT < this.ctx.currentTime + 0.12) {
      this.playStep(this.step, this.nextT, spb);
      this.nextT += spb;
      this.step = (this.step + 1) % 64;
    }
  }
  midi(n) { return 440 * Math.pow(2, (n - 69) / 12); }
  degree(i, base) {
    const sc = this.theme.scale;
    const o = Math.floor(i / sc.length);
    return base + sc[((i % sc.length) + sc.length) % sc.length] + 12 * o;
  }
  playStep(s, t, spb) {
    const th = this.theme;
    const bar = (s / 16) | 0;
    const chord = th.prog[bar % th.prog.length];
    const beat = s % 16;
    const g = this.musicGain;
    // bateria
    if (beat % 4 === 0) this.kick(t, g);
    if (beat === 4 || beat === 12) this.snare(t, g);
    if (beat % 2 === 0) this.hat(t, g, beat % 4 === 2 ? 0.09 : 0.05);
    // baixo
    if (beat % 2 === 0) {
      const n = this.degree(chord + (beat % 8 === 6 ? 4 : 0), th.root - 24);
      this.tone(this.midi(n), t, spb * 1.6, 'sawtooth', 0.16, g, 600);
    }
    // arpejo
    const arp = [0, 2, 4, 7, 4, 2, 0, 4];
    if (beat % 2 === 1 || this.intensity > 0.6) {
      const n = this.degree(chord + arp[(s >> 1) % 8], th.root);
      this.tone(this.midi(n), t, spb * 0.9, th.wave, 0.05, g, 2600);
    }
    // melodia simples gerada por padrão fixo
    const mel = [0, -1, 4, -1, 2, -1, 5, 4, 7, -1, 5, -1, 4, 2, -1, -1];
    const m = mel[beat];
    if (m >= 0 && bar % 2 === 1) {
      const n = this.degree(chord + m, th.root + 12);
      this.tone(this.midi(n), t, spb * 1.8, th.bells ? 'sine' : 'square', th.bells ? 0.09 : 0.035, g, 3500);
      if (th.bells) this.tone(this.midi(n + 12), t, spb * 2.5, 'sine', 0.03, g, 6000);
    }
    if (th.bells && beat % 4 === 2) this.bell(t, g);
  }
  tone(freq, t, dur, type, vol, out, cut = 3000) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = type; o.frequency.value = freq;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut;
    const a = c.createGain();
    a.gain.setValueAtTime(0.0001, t);
    a.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(a); a.connect(out);
    o.start(t); o.stop(t + dur + 0.02);
  }
  noiseHit(t, dur, vol, type, freq, out, q = 1) {
    const c = this.ctx;
    const s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const a = c.createGain();
    a.gain.setValueAtTime(vol, t);
    a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(a); a.connect(out);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
    return f;
  }
  kick(t, out) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    const a = c.createGain(); a.gain.setValueAtTime(0.7, t); a.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(a); a.connect(out); o.start(t); o.stop(t + 0.22);
  }
  snare(t, out) { this.noiseHit(t, 0.14, 0.32, 'bandpass', 1800, out, 0.8); }
  hat(t, out, v) { this.noiseHit(t, 0.04, v, 'highpass', 7000, out); }
  bell(t, out) { this.noiseHit(t, 0.08, 0.06, 'bandpass', 9000, out, 3); }

  // ---------- Efeitos ----------
  play(name) {
    if (!this.ctx) return;
    const isMove = MOVE_SOUNDS.has(name);
    if (this.opts.moveOnly) { if (!isMove) return; }
    else if (!this.opts.sfx) return;
    const c = this.ctx, t = c.currentTime, out = this.sfxGain;
    const sweep = (f0, f1, dur, type, vol) => {
      const o = c.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const a = c.createGain(); a.gain.setValueAtTime(vol, t); a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(a); a.connect(out); o.start(t); o.stop(t + dur + 0.02);
    };
    switch (name) {
      case 'jump': sweep(320, 820, 0.16, 'square', 0.12); break;
      case 'land': sweep(180, 60, 0.08, 'sine', 0.3); break;
      case 'lane': sweep(520, 700, 0.06, 'triangle', 0.16); break;
      case 'slide': { const f = this.noiseHit(t, 0.28, 0.25, 'lowpass', 2500, out); f.frequency.exponentialRampToValueAtTime(300, t + 0.28); break; }
      case 'bump': sweep(140, 70, 0.12, 'square', 0.15); break;
      case 'click': sweep(880, 1320, 0.05, 'triangle', 0.12); break;
      case 'alert':
        for (let i = 0; i < 4; i++) this.tone(i % 2 ? 660 : 880, t + i * 0.14, 0.13, 'square', 0.1, out, 4000);
        this.noiseHit(t, 0.25, 0.35, 'lowpass', 900, out);
        break;
      case 'coin':
        this.tone(1318, t, 0.12, 'square', 0.12, out, 8000);
        this.tone(1760, t + 0.08, 0.35, 'square', 0.12, out, 8000);
        this.crash(t + 0.12);
        break;
      case 'crash': this.crash(t); break;
      case 'record':
        [0, 4, 7, 12].forEach((n, i) => this.tone(this.midi(72 + n), t + i * 0.09, 0.3, 'square', 0.08, out, 5000));
        break;
    }
  }
  crash(t) {
    const c = this.ctx, out = this.sfxGain;
    this.noiseHit(t, 0.5, 0.6, 'lowpass', 1400, out);
    const o = c.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.5);
    const a = c.createGain(); a.gain.setValueAtTime(0.25, t); a.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(a); a.connect(out); o.start(t); o.stop(t + 0.52);
  }
}
