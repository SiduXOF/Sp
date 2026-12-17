/**
 * synth.js — mini sintetizador con Web Audio API (cero archivos de audio).
 *
 * Decisiones clave:
 * - El AudioContext se crea de forma perezosa en el primer sonido: los navegadores
 *   bloquean el audio hasta que hay un gesto del usuario.
 * - Todo pasa por un nodo master con volumen bajo para evitar saturación/sustos.
 * - Con muted=true no se crea ni se reanuda nada: coste cero.
 * - Envolventes con rampas exponenciales para evitar "clics" al cortar el sonido.
 */

export class Synth {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.volume = 0.4;
    this._noiseBuffer = null;
  }

  /** Devuelve el AudioContext listo, o null si está silenciado/no soportado. */
  _ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  /** Llamar en el primer gesto del usuario para "desbloquear" el audio. */
  resume() {
    this._ensure();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted && this.ctx && this.ctx.state === 'running') this.ctx.suspend();
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /** Tono con barrido de frecuencia opcional. */
  _tone({ freq, endFreq, duration, type = 'sine', gain = 0.2, delay = 0, attack = 0.008 }) {
    const ctx = this._ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + duration);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  /** Ráfaga de ruido filtrado (impactos). */
  _noise({ duration, gain = 0.2, delay = 0, cutoff = 1200 }) {
    const ctx = this._ensure();
    if (!ctx) return;
    if (!this._noiseBuffer) {
      const len = ctx.sampleRate; // 1 s de ruido reutilizable
      this._noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this._noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    }
    const t0 = ctx.currentTime + delay;

    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t0);
    filter.frequency.exponentialRampToValueAtTime(120, t0 + duration);

    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
    src.stop(t0 + duration + 0.03);
  }

  /** Burbujita al pulsar un botón. */
  playClick() {
    this._tone({ freq: 520, endFreq: 780, duration: 0.07, gain: 0.14 });
  }

  /** Dos "blups" rápidos y ascendentes. */
  playEat() {
    this._tone({ freq: 300, endFreq: 600, duration: 0.09, gain: 0.18 });
    this._tone({ freq: 450, endFreq: 900, duration: 0.1, gain: 0.16, delay: 0.07 });
  }

  /** Golpe grave con un soplido de ruido. */
  playHit() {
    this._noise({ duration: 0.16, gain: 0.25, cutoff: 1400 });
    this._tone({ freq: 190, endFreq: 55, duration: 0.2, type: 'sawtooth', gain: 0.18 });
  }

  /** Arpegio ascendente brillante. */
  playEvolve() {
    const notes = [523.25, 659.25, 783.99, 1046.5]; // Do5 Mi5 Sol5 Do6
    notes.forEach((freq, i) => {
      this._tone({ freq, duration: 0.28, type: 'triangle', gain: 0.17, delay: i * 0.09 });
    });
    this._tone({ freq: 1568, endFreq: 2093, duration: 0.5, gain: 0.06, delay: 0.3 });
  }
}

/** Instancia compartida por todo el juego. */
export const synth = new Synth();
