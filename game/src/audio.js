// All sound is synthesised live with WebAudio: engine thrum tied to RPM,
// wind rush tied to airspeed, stall horn, chimes, thumps and splashes.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }
  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(ctx.destination);
    // Engine: two detuned saws through a lowpass, pitch follows throttle.
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    const engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass'; engFilter.frequency.value = 520;
    this.engOsc = [0, 7].map(detune => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = 62; o.detune.value = detune;
      o.connect(engFilter); o.start();
      return o;
    });
    engFilter.connect(this.engGain); this.engGain.connect(this.master);
    // Wind: looping filtered noise.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = last * 0.92 + (Math.random() * 2 - 1) * 0.35; data[i] = last; }
    this.noiseBuf = buf;
    const wind = ctx.createBufferSource();
    wind.buffer = buf; wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 700; this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    wind.connect(this.windFilter); this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    wind.start();
    // Stall horn.
    this.horn = ctx.createOscillator(); this.horn.type = 'square'; this.horn.frequency.value = 880;
    this.hornGain = ctx.createGain(); this.hornGain.gain.value = 0;
    this.horn.connect(this.hornGain); this.hornGain.connect(this.master);
    this.horn.start();
  }
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.8;
  }
  update(throttle, speed, stalled, running) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = running ? 52 + throttle * 105 : 0;
    for (const o of this.engOsc) o.frequency.setTargetAtTime(Math.max(rpm, 1), t, 0.08);
    this.engGain.gain.setTargetAtTime(running ? 0.05 + throttle * 0.075 : 0, t, 0.1);
    this.windGain.gain.setTargetAtTime(Math.min(0.16, speed * 0.0016), t, 0.15);
    this.windFilter.frequency.setTargetAtTime(420 + speed * 9, t, 0.2);
    this.hornGain.gain.setTargetAtTime(stalled ? 0.035 : 0, t, 0.03);
  }
  blip(freq, dur = 0.14, type = 'sine', gain = 0.14, when = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + when;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }
  chime() { this.blip(880, 0.16); this.blip(1318, 0.22, 'sine', 0.12, 0.09); }
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => this.blip(f, 0.3, 'triangle', 0.16, i * 0.13)); }
  thump(strength = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5 * strength, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 0.4);
  }
  splash() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.8;
    f.frequency.setValueAtTime(1600, t);
    f.frequency.exponentialRampToValueAtTime(300, t + 0.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.4, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 0.75);
  }
  click() { this.blip(660, 0.05, 'triangle', 0.06); }
}
