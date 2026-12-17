/**
 * creatureSchema.js — CONTRATO ÚNICO del estado de juego.
 *
 * Todas las fases futuras (célula, criatura, tribu, civilización, espacio)
 * leen y escriben este mismo objeto. Si una fase necesita datos nuevos,
 * se añaden AQUÍ (y se sube SCHEMA_VERSION si el cambio no es compatible).
 *
 * Decisión clave: normalizeGameState() sanea cualquier objeto externo
 * (partida guardada o JSON importado), de modo que el resto del juego
 * nunca tenga que desconfiar de lo que recibe.
 */

export const SCHEMA_VERSION = 1;

export const STAGES = Object.freeze(['cell', 'creature', 'tribal', 'civilization', 'space']);
export const DIETS = Object.freeze(['omnivore', 'herbivore', 'carnivore']);
export const PART_SIDES = Object.freeze(['left', 'right', 'center']);

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const num = (v, fallback, min = -Infinity, max = Infinity) =>
  isNum(v) ? clamp(v, min, max) : fallback;
const color = (v, fallback) => (typeof v === 'string' && HEX_COLOR.test(v) ? v : fallback);

let partCounter = 0;

/** Id único para una parte del cuerpo (estable entre guardados). */
export function createPartId() {
  partCounter += 1;
  const rnd = Math.random().toString(36).slice(2, 6);
  return `part_${Date.now().toString(36)}_${partCounter.toString(36)}_${rnd}`;
}

/**
 * Silueta base: puntos en coordenadas normalizadas (radio ~1, centrado en 0,0).
 * Se multiplican por creature.size y la escala de cámara al dibujar.
 */
export function createDefaultBodyPoints(count = 8) {
  const points = [];
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2;
    points.push({
      x: Number(Math.cos(a).toFixed(4)),
      y: Number((Math.sin(a) * 0.8).toFixed(4)), // ligeramente ovalada
    });
  }
  return points;
}

/**
 * Parte del cuerpo. Con mirror=true, el editor dibuja también su reflejo
 * respecto al eje central; `side` indica de qué lado está la parte original.
 */
export function createPart(overrides = {}) {
  return {
    id: createPartId(),
    type: 'mouth',
    x: 0,
    y: 0,
    angle: 0,
    scale: 1,
    mirror: true,
    side: 'center', // 'left' | 'right' | 'center'
    ...overrides,
  };
}

export function createDefaultCreature(overrides = {}) {
  return {
    name: 'Mi criatura',
    primaryColor: '#4de3d1',
    secondaryColor: '#8b5cf6',
    size: 1,
    bodyPoints: createDefaultBodyPoints(),
    parts: [],
    ...overrides,
  };
}

/** Estado de juego completo para una partida nueva. */
export function createDefaultGameState() {
  const now = Date.now();
  return {
    version: SCHEMA_VERSION,
    stage: 'cell',            // 'cell' | 'creature' | 'tribal' | 'civilization' | 'space'
    dna: 0,                   // moneda de evolución
    diet: 'omnivore',         // 'omnivore' | 'herbivore' | 'carnivore'
    evolutionProgress: 0,     // 0..100
    creature: createDefaultCreature(),
    meta: {
      createdAt: now,
      updatedAt: now,
      playTimeSeconds: 0,
    },
  };
}

function sanitizePart(p) {
  return {
    id: typeof p.id === 'string' && p.id ? p.id : createPartId(),
    type: typeof p.type === 'string' && p.type ? p.type.slice(0, 32) : 'unknown',
    x: num(p.x, 0),
    y: num(p.y, 0),
    angle: num(p.angle, 0),
    scale: num(p.scale, 1, 0.05, 10),
    mirror: typeof p.mirror === 'boolean' ? p.mirror : true,
    side: PART_SIDES.includes(p.side) ? p.side : 'center',
  };
}

/**
 * Valida y completa un estado externo. Devuelve un estado seguro o null si
 * el dato no es utilizable (no es un objeto o viene de una versión futura).
 */
export function normalizeGameState(raw) {
  if (!isObject(raw)) return null;
  if (isNum(raw.version) && raw.version > SCHEMA_VERSION) return null;

  const base = createDefaultGameState();
  const c = isObject(raw.creature) ? raw.creature : {};
  const m = isObject(raw.meta) ? raw.meta : {};

  const bodyPoints = Array.isArray(c.bodyPoints)
    ? c.bodyPoints
        .filter((p) => isObject(p) && isNum(p.x) && isNum(p.y))
        .map((p) => ({ x: p.x, y: p.y }))
    : [];
  const parts = Array.isArray(c.parts) ? c.parts.filter(isObject).map(sanitizePart) : [];

  return {
    version: SCHEMA_VERSION,
    stage: STAGES.includes(raw.stage) ? raw.stage : base.stage,
    dna: Math.floor(num(raw.dna, 0, 0, Number.MAX_SAFE_INTEGER)),
    diet: DIETS.includes(raw.diet) ? raw.diet : base.diet,
    evolutionProgress: num(raw.evolutionProgress, 0, 0, 100),
    creature: {
      name: typeof c.name === 'string' && c.name.trim()
        ? c.name.trim().slice(0, 40)
        : base.creature.name,
      primaryColor: color(c.primaryColor, base.creature.primaryColor),
      secondaryColor: color(c.secondaryColor, base.creature.secondaryColor),
      size: num(c.size, 1, 0.1, 10),
      bodyPoints: bodyPoints.length >= 3 ? bodyPoints : base.creature.bodyPoints,
      parts,
    },
    meta: {
      createdAt: num(m.createdAt, base.meta.createdAt),
      updatedAt: num(m.updatedAt, base.meta.updatedAt),
      playTimeSeconds: num(m.playTimeSeconds, 0, 0),
    },
  };
}
