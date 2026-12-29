// Suoni brevi creati dal telefono, senza file da scaricare.
import { store } from './net.js';

const VOLUME = 0.5;
let on = store.get('sound') !== false;
let ctx = null;
let out = null;
let hiss = null; // fruscio di base, usato da carta, 10 e 2

function start() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  try {
    ctx = new Audio();
    out = ctx.createGain();
    out.gain.value = VOLUME;
    out.connect(ctx.destination);
    hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  } catch { ctx = null; }
}

// I browser permettono i suoni solo dopo un tocco, e possono sospenderli quando si esce dall'app.
function wake() {
  if (!on) return;
  if (!ctx) start();
  if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
}
for (const type of ['click', 'touchend', 'keydown']) window.addEventListener(type, wake, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx) wake(); });

/** Volume nel tempo: coppie [secondi, livello]. */
function envelope(t, points) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  for (const [at, level] of points) g.gain.exponentialRampToValueAtTime(Math.max(level, 0.0001), t + at);
  g.connect(out);
  return g;
}

function tone(t, type, from, to, points) {
  const o = ctx.createOscillator();
  const end = points[points.length - 1][0];
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + end);
  o.connect(envelope(t, points));
  o.start(t);
  o.stop(t + end);
}

function noise(t, type, sweep, q, points) {
  const s = ctx.createBufferSource();
  const f = ctx.createBiquadFilter();
  s.buffer = hiss;
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(sweep[0][1], t);
  for (const [at, hz] of sweep.slice(1)) f.frequency.exponentialRampToValueAtTime(hz, t + at);
  s.connect(f).connect(envelope(t, points));
  s.start(t, Math.random() * 0.2);
  s.stop(t + points[points.length - 1][0]);
}

const SOUNDS = {
  card(t) {
    noise(t, 'bandpass', [[0, 2200], [0.05, 900]], 0.8, [[0.002, 0.9], [0.05, 0]]);
    tone(t, 'sine', 210, 95, [[0.003, 0.5], [0.08, 0]]);
  },
  fire(t) {
    noise(t, 'lowpass', [[0, 250], [0.14, 3200], [0.6, 300]], 0.7, [[0.12, 0.75], [0.6, 0]]);
    tone(t, 'sine', 130, 50, [[0.05, 0.45], [0.45, 0]]);
  },
  // Cresce e si ferma di colpo, come un nastro che torna indietro.
  rewind(t) {
    noise(t, 'bandpass', [[0, 500], [0.42, 3600]], 1.6, [[0.4, 0.9], [0.46, 0]]);
    tone(t, 'sine', 260, 780, [[0.38, 0.2], [0.46, 0]]);
  },
  turn(t) {
    tone(t, 'sine', 659, 659, [[0.012, 0.32], [0.22, 0]]);
    tone(t + 0.11, 'sine', 880, 880, [[0.012, 0.32], [0.34, 0]]);
  },
  win(t) {
    [523, 659, 784, 1047].forEach((hz, i) => tone(t + i * 0.12, 'triangle', hz, hz, [[0.015, 0.34], [i === 3 ? 0.9 : 0.3, 0]]));
    tone(t + 0.36, 'triangle', 659, 659, [[0.015, 0.16], [0.9, 0]]);
  },
};

/** delay in millisecondi. Se l'audio non è ancora permesso il suono si perde, così non arriva in ritardo. */
export function play(name, delay = 0) {
  if (!on || document.hidden || ctx?.state !== 'running') return;
  SOUNDS[name](ctx.currentTime + delay / 1000);
}

export const isOn = () => on;

export function toggle() {
  on = !on;
  store.set('sound', on);
  if (on) wake(); else ctx?.suspend().catch(() => {});
  return on;
}
