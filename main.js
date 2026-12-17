/**
 * main.js — punto de entrada: canvas, bucle principal, menú y stageManager.
 *
 * Decisiones clave:
 * - DPR limitado (máx. 1.5; 1.0 en calidad Baja): contar menos píxeles es la mayor
 *   ganancia de rendimiento en portátiles modestos.
 * - deltaTime acotado a 0.05 s: tras cambiar de pestaña no hay "saltos" de simulación.
 * - Todo se dibuja en píxeles CSS (ctx.setTransform con el DPR) para que las fases
 *   futuras no tengan que pensar en la densidad de píxeles.
 * - El fondo de charca es independiente de las escenas: se reutilizará en las
 *   fases que ocurran bajo el agua.
 * - StageManager mínimo: cada escena = { enter, update, render, exit }.
 */

import { createDefaultGameState } from './state/creatureSchema.js';
import { saveManager } from './state/saveManager.js';
import { synth } from './audio/synth.js';

/* ============================== Constantes ============================== */

const MAX_DT = 0.05;
const MAX_DPR = 1.5;
const TAU = Math.PI * 2;

const QUALITY_PRESETS = {
  low:    { dprCap: 1,       particles: 45,  flagella: false, glow: false },
  medium: { dprCap: MAX_DPR, particles: 110, flagella: true,  glow: true },
};

const STAGE_LABELS = {
  cell: 'Fase celular',
  creature: 'Fase criatura',
  tribal: 'Fase tribal',
  civilization: 'Fase civilización',
  space: 'Fase espacial',
};
const DIET_LABELS = { omnivore: 'Omnívoro', herbivore: 'Herbívoro', carnivore: 'Carnívoro' };

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ============================== Utilidades ============================== */

const $ = (sel) => document.querySelector(sel);
const rand = (min, max) => min + Math.random() * (max - min);

let toastTimer = 0;
function toast(message, isError = false) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.toggle('error', isError);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach((el) => { el.hidden = el.id !== id; });
}

/* ============================== Ajustes ============================== */

const stored = saveManager.loadSettings();
const settings = {
  // Primera ejecución: equipos con ≤2 núcleos arrancan en Baja
  quality: stored && QUALITY_PRESETS[stored.quality]
    ? stored.quality
    : ((navigator.hardwareConcurrency || 4) <= 2 ? 'low' : 'medium'),
  muted: Boolean(stored && stored.muted),
};

/* ============================== Canvas ============================== */

const canvas = $('#game-canvas');
const ctx = canvas.getContext('2d', { alpha: false }); // sin alpha: más rápido
const view = { w: 0, h: 0, dpr: 1 };

/* ======================= Fondo: charca microscópica ======================= */

class PondBackground {
  constructor() {
    this.particles = [];
    this.time = 0;
    this.sky = null;
    this.preset = QUALITY_PRESETS.medium;
    this.speed = reducedMotion ? 0.3 : 1;
  }

  /** Ajusta gradiente y número de partículas al tamaño de pantalla y calidad. */
  configure(v, preset) {
    this.preset = preset;
    const area = Math.min(2, Math.max(0.5, (v.w * v.h) / (1366 * 768)));
    const target = Math.round(preset.particles * area);
    while (this.particles.length > target) this.particles.pop();
    while (this.particles.length < target) this.particles.push(this._spawn(v));

    this.sky = ctx.createLinearGradient(0, 0, 0, v.h);
    this.sky.addColorStop(0, '#1a0f4a');
    this.sky.addColorStop(0.55, '#0f1a5c');
    this.sky.addColorStop(1, '#07243f');
  }

  reset() { this.particles.length = 0; }

  _spawn(v) {
    const z = rand(0.25, 1); // profundidad: más lejos = más pequeño, tenue y lento
    const roll = Math.random();
    const kind = roll < 0.12 && this.preset.flagella ? 'flagellate' : roll < 0.4 ? 'cell' : 'dot';
    const r = kind === 'dot' ? rand(0.8, 2.2) * (0.6 + z) : rand(4, 9) * (0.5 + z);
    const hue = Math.round(rand(170, 285)); // de cian a violeta
    const alpha = 0.25 + 0.5 * z;
    return {
      x: rand(0, v.w), y: rand(0, v.h), z, kind, r,
      vx: rand(-7, 7) * z, vy: rand(-5, 3) * z,
      phase: rand(0, TAU), wob: rand(0.4, 1.2),
      // Colores precalculados: evita crear strings en cada frame (menos GC)
      fill: `hsla(${hue},85%,72%,${(alpha * 0.35).toFixed(2)})`,
      ring: `hsla(${hue},90%,80%,${alpha.toFixed(2)})`,
    };
  }

  update(dt, v) {
    const k = dt * this.speed;
    this.time += k;
    const t = this.time;
    const m = 20;
    for (const p of this.particles) {
      p.x += (p.vx + Math.sin(t * p.wob + p.phase) * 9 * p.z) * k;
      p.y += (p.vy + Math.cos(t * p.wob * 0.8 + p.phase) * 6 * p.z) * k;
      if (p.x < -m) p.x = v.w + m; else if (p.x > v.w + m) p.x = -m;
      if (p.y < -m) p.y = v.h + m; else if (p.y > v.h + m) p.y = -m;
    }
  }

  _glow(c, x, y, radius, rgb, alpha) {
    const g = c.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, `rgba(${rgb},${alpha})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g;
    c.fillRect(0, 0, view.w, view.h);
  }

  render(c, v) {
    c.fillStyle = this.sky;
    c.fillRect(0, 0, v.w, v.h);

    if (this.preset.glow) {
      const t = this.time;
      this._glow(c, v.w * 0.2 + Math.sin(t * 0.1) * 40, v.h * 0.25, v.h * 0.7, '92,242,255', 0.1);
      this._glow(c, v.w * 0.85 + Math.cos(t * 0.08) * 40, v.h * 0.8, v.h * 0.8, '155,107,255', 0.14);
    }

    c.lineWidth = 1;
    for (const p of this.particles) {
      if (p.kind === 'dot') {
        c.fillStyle = p.ring;
        c.beginPath();
        c.arc(p.x, p.y, p.r, 0, TAU);
        c.fill();
        continue;
      }

      // Célula: membrana + núcleo
      c.fillStyle = p.fill;
      c.strokeStyle = p.ring;
      c.beginPath();
      c.arc(p.x, p.y, p.r, 0, TAU);
      c.fill();
      c.stroke();
      c.fillStyle = p.ring;
      c.beginPath();
      c.arc(p.x + p.r * 0.15, p.y - p.r * 0.1, p.r * 0.3, 0, TAU);
      c.fill();

      if (p.kind === 'flagellate') {
        // Cola ondulante detrás de la dirección de movimiento
        const ang = Math.atan2(p.vy, p.vx || 0.001) + Math.PI;
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(p.x + cos * p.r, p.y + sin * p.r);
        for (let i = 1; i <= 6; i += 1) {
          const along = p.r + i * p.r * 0.45;
          const wave = Math.sin(this.time * 4 + i * 0.9 + p.phase) * p.r * 0.35;
          c.lineTo(p.x + cos * along - sin * wave, p.y + sin * along + cos * wave);
        }
        c.stroke();
        c.lineWidth = 1;
      }
    }
  }
}

const background = new PondBackground();

function resizeCanvas() {
  const preset = QUALITY_PRESETS[settings.quality];
  view.dpr = Math.min(window.devicePixelRatio || 1, preset.dprCap);
  view.w = window.innerWidth;
  view.h = window.innerHeight;
  canvas.width = Math.round(view.w * view.dpr);
  canvas.height = Math.round(view.h * view.dpr);
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  background.configure(view, preset);
}

/* ============================== StageManager ============================== */

/**
 * Gestor de escenas mínimo. Más adelante se registrarán aquí 'cell', 'creature',
 * etc. con los mismos ids que gameState.stage.
 */
class StageManager {
  constructor() {
    this.scenes = new Map();
    this.current = null;
    this.currentId = null;
  }

  register(id, scene) { this.scenes.set(id, scene); }

  go(id, params) {
    const next = this.scenes.get(id);
    if (!next) throw new Error(`Escena no registrada: ${id}`);
    if (this.current && this.current.exit) this.current.exit();
    this.current = next;
    this.currentId = id;
    if (next.enter) next.enter(params);
  }

  update(dt) { if (this.current && this.current.update) this.current.update(dt); }
  render(c, v) { if (this.current && this.current.render) this.current.render(c, v); }
}

const stageManager = new StageManager();

/* ============================== Estado de partida ============================== */

let gameState = null;

function updateHud() {
  if (!gameState) return;
  $('#hud-stage').textContent = STAGE_LABELS[gameState.stage];
  $('#hud-dna').textContent = String(gameState.dna);
  const pct = Math.round(gameState.evolutionProgress);
  $('#hud-evo-fill').style.width = `${pct}%`;
  $('#hud-evo').setAttribute('aria-valuenow', String(pct));
}

/** Dibuja la criatura actual como una célula-blob (solo vista previa del placeholder). */
function drawCreatureBlob(c, v, creature, t) {
  const wide = v.w > 820;
  const cx = wide ? v.w * 0.68 : v.w / 2;
  const cy = wide ? v.h * 0.5 : v.h * 0.22;
  const R = Math.min(v.w, v.h) * 0.16 * creature.size;

  const pts = creature.bodyPoints.map((p, i) => ({
    x: cx + p.x * R * (1 + 0.05 * Math.sin(t * 1.6 + i * 1.3)),
    y: cy + p.y * R * (1 + 0.05 * Math.cos(t * 1.3 + i * 1.7)),
  }));

  // Curva cerrada suave: quadraticCurveTo entre puntos medios
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const n = pts.length;
  const start = mid(pts[n - 1], pts[0]);
  c.beginPath();
  c.moveTo(start.x, start.y);
  for (let i = 0; i < n; i += 1) {
    const m = mid(pts[i], pts[(i + 1) % n]);
    c.quadraticCurveTo(pts[i].x, pts[i].y, m.x, m.y);
  }
  c.closePath();

  const g = c.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R * 1.1);
  g.addColorStop(0, creature.primaryColor);
  g.addColorStop(1, creature.secondaryColor);
  c.globalAlpha = 0.92;
  c.fillStyle = g;
  c.fill();
  c.globalAlpha = 1;
  c.lineWidth = 3;
  c.strokeStyle = 'rgba(255,255,255,0.55)';
  c.stroke();

  // Núcleo y brillo
  c.beginPath();
  c.arc(cx + R * 0.1, cy + R * 0.05, R * 0.28, 0, TAU);
  c.fillStyle = 'rgba(10,7,32,0.28)';
  c.fill();
  c.beginPath();
  c.arc(cx - R * 0.35, cy - R * 0.4, R * 0.1, 0, TAU);
  c.fillStyle = 'rgba(255,255,255,0.7)';
  c.fill();
}

/* ============================== Escenas ============================== */

const menuScene = {
  enter() {
    showScreen('screen-menu');
    $('#hud').hidden = true;
    refreshMenu();
  },
};

const placeholderScene = {
  t: 0,
  enter() {
    showScreen('screen-placeholder');
    $('#hud').hidden = false;
    this.t = 0;
    $('#ph-name').textContent = gameState.creature.name;
    $('#ph-stage').textContent = STAGE_LABELS[gameState.stage];
    $('#ph-dna').textContent = String(gameState.dna);
    $('#ph-diet').textContent = DIET_LABELS[gameState.diet];
    $('#ph-evo').textContent = `${Math.round(gameState.evolutionProgress)}%`;
    updateHud();
    saveManager.save(gameState);
  },
  update(dt) {
    this.t += dt;
    gameState.meta.playTimeSeconds += dt;
  },
  render(c, v) {
    drawCreatureBlob(c, v, gameState.creature, this.t);
  },
  exit() {
    if (gameState) saveManager.save(gameState);
  },
};

stageManager.register('menu', menuScene);
stageManager.register('placeholder', placeholderScene);

/* ============================== Acciones del menú ============================== */

function refreshMenu() {
  const hasSave = saveManager.hasSave();
  const btn = $('#btn-continue');
  btn.disabled = !hasSave;
  btn.title = hasSave ? '' : 'Todavía no hay ninguna partida guardada';
}

function startNewGame() {
  if (saveManager.hasSave()
      && !window.confirm('Ya tienes una partida guardada. Empezar una nueva la sobrescribirá. ¿Continuar?')) {
    return;
  }
  gameState = createDefaultGameState();
  stageManager.go('placeholder');
}

function continueGame() {
  const loaded = saveManager.load();
  if (!loaded) {
    toast('No se pudo cargar la partida guardada.', true);
    refreshMenu();
    return;
  }
  gameState = loaded;
  stageManager.go('placeholder');
}

function exportGame() {
  const state = gameState || saveManager.load();
  if (!state) {
    toast('No hay ninguna partida para exportar.', true);
    return;
  }
  if (saveManager.exportJSON(state)) toast('Partida exportada.');
  else toast('No se pudo exportar la partida.', true);
}

async function importGame(file) {
  try {
    gameState = await saveManager.importJSON(file);
    synth.playEat();
    toast('Partida importada. Ya puedes pulsar Continuar.');
    refreshMenu();
  } catch (err) {
    toast(err.message || 'No se pudo importar el archivo.', true);
  }
}

function backToMenu() {
  stageManager.go('menu');
}

/* ============================== Ajustes en la UI ============================== */

function applyQuality(quality, persist) {
  settings.quality = QUALITY_PRESETS[quality] ? quality : 'medium';
  document.querySelectorAll('input[name="quality"]').forEach((input) => {
    input.checked = input.value === settings.quality;
  });
  background.reset(); // regenera partículas (los flagelos solo existen en Media)
  resizeCanvas();
  if (persist) saveManager.saveSettings(settings);
}

function applyMute(persist) {
  synth.setMuted(settings.muted);
  const btn = $('#btn-mute');
  btn.classList.toggle('is-muted', settings.muted);
  btn.setAttribute('aria-pressed', String(settings.muted));
  btn.setAttribute('aria-label', settings.muted ? 'Activar sonido' : 'Silenciar sonido');
  if (persist) saveManager.saveSettings(settings);
}

/* ============================== Eventos ============================== */

$('#btn-new').addEventListener('click', startNewGame);
$('#btn-continue').addEventListener('click', continueGame);
$('#btn-export').addEventListener('click', exportGame);
$('#btn-back').addEventListener('click', backToMenu);
$('#btn-import').addEventListener('click', () => $('#import-file').click());

$('#import-file').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = ''; // permite volver a elegir el mismo archivo
  if (file) await importGame(file);
});

document.querySelectorAll('input[name="quality"]').forEach((input) => {
  input.addEventListener('change', () => {
    synth.playClick();
    applyQuality(input.value, true);
  });
});

$('#btn-mute').addEventListener('click', () => {
  settings.muted = !settings.muted;
  applyMute(true);
});

// Sonido de clic en cualquier botón (delegación: un solo listener).
// Se registra después de los handlers de cada botón, así al DESACTIVAR el mute
// el propio clic ya suena.
document.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (btn && !btn.disabled) synth.playClick();
});

// Los navegadores exigen un gesto del usuario para iniciar el audio
window.addEventListener('pointerdown', () => synth.resume(), { once: true });

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && stageManager.currentId === 'placeholder') backToMenu();
});

window.addEventListener('resize', resizeCanvas);

// Guardado de seguridad si se cierra la pestaña durante la partida
window.addEventListener('pagehide', () => {
  if (stageManager.currentId === 'placeholder' && gameState) saveManager.save(gameState);
});

/* ============================== Bucle principal ============================== */

let lastTime = performance.now();

function frame(now) {
  const dt = Math.min((now - lastTime) / 1000, MAX_DT);
  lastTime = now;

  background.update(dt, view);
  stageManager.update(dt);

  background.render(ctx, view);
  stageManager.render(ctx, view);

  requestAnimationFrame(frame);
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) lastTime = performance.now();
});

/* ============================== Arranque ============================== */

applyQuality(settings.quality, false);
applyMute(false);
stageManager.go('menu');
requestAnimationFrame(frame);
