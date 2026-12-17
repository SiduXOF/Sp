/**
 * saveManager.js — persistencia en localStorage + exportación/importación JSON.
 *
 * Decisiones clave:
 * - Clave fija y versionada; el guardado va en un "sobre" {format, version, savedAt, state}
 *   para poder migrar o detectar archivos ajenos al importar.
 * - Todo lo que entra (load/import) pasa por normalizeGameState(): un guardado
 *   corrupto o manipulado nunca rompe el juego, simplemente se ignora.
 * - Los ajustes (calidad gráfica, mute) se guardan APARTE: son preferencias
 *   del dispositivo, no progreso de la partida, y deben existir antes de la primera partida.
 * - Todas las operaciones de localStorage están en try/catch (modo privado, cuota llena...).
 */

import { SCHEMA_VERSION, normalizeGameState } from './creatureSchema.js';

const SAVE_KEY = 'primordia:save:v1';
const SETTINGS_KEY = 'primordia:settings:v1';
const FORMAT = 'primordia-save';
const MAX_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MB: de sobra para un estado de juego

/** Acepta tanto el sobre como un estado "desnudo" y devuelve un estado saneado. */
function unwrap(parsed) {
  if (parsed && typeof parsed === 'object' && parsed.format === FORMAT) {
    return normalizeGameState(parsed.state);
  }
  return normalizeGameState(parsed);
}

function buildEnvelope(state) {
  const normalized = normalizeGameState(state);
  if (!normalized) return null;
  normalized.meta.updatedAt = Date.now();
  return {
    format: FORMAT,
    version: SCHEMA_VERSION,
    savedAt: normalized.meta.updatedAt,
    state: normalized,
  };
}

/** Guarda el estado completo. Devuelve true si todo fue bien. */
function save(state) {
  try {
    const envelope = buildEnvelope(state);
    if (!envelope) return false;
    localStorage.setItem(SAVE_KEY, JSON.stringify(envelope));
    return true;
  } catch (err) {
    console.warn('[saveManager] No se pudo guardar:', err);
    return false;
  }
}

/** Devuelve el estado guardado (saneado) o null si no hay o está corrupto. */
function load() {
  try {
    const text = localStorage.getItem(SAVE_KEY);
    if (!text) return null;
    return unwrap(JSON.parse(text));
  } catch (err) {
    console.warn('[saveManager] Guardado ilegible:', err);
    return null;
  }
}

function hasSave() {
  try {
    return localStorage.getItem(SAVE_KEY) !== null;
  } catch {
    return false;
  }
}

function clear() {
  try {
    localStorage.removeItem(SAVE_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Descarga el estado como archivo .json. Devuelve true si se inició la descarga. */
function exportJSON(state) {
  const envelope = buildEnvelope(state);
  if (!envelope) return false;

  const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;

  const a = document.createElement('a');
  a.href = url;
  a.download = `primordia-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/**
 * Lee un File (.json), lo valida, lo guarda como partida actual y lo devuelve.
 * Lanza Error con mensaje legible para el usuario si algo falla.
 */
async function importJSON(file) {
  if (!file) throw new Error('No se ha seleccionado ningún archivo.');
  if (file.size > MAX_IMPORT_BYTES) throw new Error('El archivo es demasiado grande.');

  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error('El archivo no es un JSON válido.');
  }

  const state = unwrap(parsed);
  if (!state) throw new Error('El archivo no contiene una partida compatible.');
  if (!save(state)) throw new Error('No se pudo guardar la partida importada.');
  return state;
}

/* ---------- Ajustes del dispositivo (calidad, sonido) ---------- */

function loadSettings() {
  try {
    const text = localStorage.getItem(SETTINGS_KEY);
    const parsed = text ? JSON.parse(text) : null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

export const saveManager = {
  save,
  load,
  hasSave,
  clear,
  exportJSON,
  importJSON,
  loadSettings,
  saveSettings,
};
