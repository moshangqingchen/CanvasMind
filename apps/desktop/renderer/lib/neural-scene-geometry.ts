import { NEURAL_MODULES, type NeuralModule } from "./neural-tokens";

export interface NeuralEntity { id: string; module: NeuralModule; match?: boolean; parentId?: string; aggregateCount?: number }
export interface NeuralGeometry { embers: Float32Array; rays: Float32Array; bundles: Float32Array }

/** Position, group, brightness, phase, point size and growth depth. */
export const NEURAL_VERTEX_STRIDE = 8;
type Vector = [number, number, number];

export function neuralRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => { state = (Math.imul(1664525, state) + 1013904223) >>> 0; return state / 4294967296; };
}

function add(output: number[], p: Vector, group: number, light = 1, phase = 0, size = 1, depth = 0) {
  output.push(...p, group, light, phase, size, depth);
}

export function createNeuralGeometry(): NeuralGeometry {
  const random = neuralRandom(734917);
  const embers: number[] = [], rays: number[] = [], bundles: number[] = [];
  // The core shader supplies the light source. Keep sparks away from its white center.
  for (let i = 0; i < 2100; i++) {
    const azimuth = random() * Math.PI * 2, z = random() * 2 - 1;
    const radius = .12 + Math.pow(random(), .91) * .64, ring = Math.sqrt(1 - z * z);
    const spark = i < 76;
    add(embers, [Math.cos(azimuth) * ring * radius, z * radius, Math.sin(azimuth) * ring * radius], 0, spark ? 1.6 : .25 + random() * .75, random(), spark ? 2.7 + random() * 4 : .7 + Math.pow(random(), 5) * 3, .3);
  }
  for (let group = 1; group <= 4; group++) {
    for (let segment = 0; segment < 48; segment++) {
      for (const step of [segment, segment + 1]) {
        const t = step / 48;
        add(bundles, [t, .32, 0], group, .48, t, 1, .9);
      }
    }
  }
  // A short, evenly distributed corona. Each ray fades at both ends and stays in the core plane.
  for (let ray = 0; ray < 40; ray++) {
    const a = ray / 40 * Math.PI * 2 + (random() - .5) * Math.PI / 60;
    const start = 1.035, length = .25 + random() * .2;
    for (let segment = 0; segment < 4; segment++) for (const step of [segment, segment + 1]) {
      const t = step / 4, radius = start + t * length;
      add(rays, [Math.cos(a) * radius, Math.sin(a) * radius, 0], 0, Math.sin(t * Math.PI) * .15, t, 1, .6);
    }
  }
  return { embers: new Float32Array(embers), rays: new Float32Array(rays), bundles: new Float32Array(bundles) };
}

/** Search keeps all model IDs; decoration contains only their owning item. */
export function selectNeuralEntities(entities: readonly NeuralEntity[]): NeuralEntity[] {
  const items = entities.filter(entity => !entity.parentId && !entity.id.startsWith("model:") && !entity.id.startsWith("account-model:"));
  const matches = new Set(entities.filter(entity => entity.match && entity.parentId).map(entity => entity.parentId));
  const result: NeuralEntity[] = [];
  for (const moduleId of NEURAL_MODULES) {
    const entries = items.filter(entity => entity.module === moduleId);
    const visible = moduleId === "canvases" ? entries.slice(0, 24) : entries;
    result.push(...visible.map(entity => ({ ...entity, match: entity.match || matches.has(entity.id) })));
    if (moduleId === "canvases" && entries.length > 24) result.push({ id: "aggregate:canvases", module: moduleId, aggregateCount: entries.length - 24, match: entries.slice(24).some(entity => entity.match) });
  }
  return result;
}

/** Equal angular spacing on one or two fixed arcs; all coordinates remain local to the satellite. */
export function neuralEntityOrbit(index: number, count: number): { x: number; y: number; angle: number; radius: number; ring: number } {
  const first = count > 12 ? Math.ceil(count / 2) : count;
  const ring = index < first ? 0 : 1;
  const ringCount = ring ? count - first : first, slot = ring ? index - first : index;
  const angle = Math.PI * (.94 + (ringCount <= 1 ? .56 : slot / (ringCount - 1) * 1.12));
  const radius = ring ? 1.62 : 1.36;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius * .78 - .26, angle, radius, ring };
}

export function createNeuralEntityGeometry(entities: readonly NeuralEntity[]) {
  const points: number[] = [], lines: number[] = [], visible = selectNeuralEntities(entities);
  for (const moduleId of NEURAL_MODULES) {
    const entries = visible.filter(entity => entity.module === moduleId), group = NEURAL_MODULES.indexOf(moduleId) + 1;
    for (const [index, entity] of entries.entries()) {
      const orbit = neuralEntityOrbit(index, entries.length), depth = 1.75;
      const p: Vector = [orbit.x, orbit.y, 0];
      add(points, p, group, entity.match ? 2.2 : .62, index / Math.max(1, entries.length), entity.aggregateCount ? 3.5 : entity.match ? 3.5 : 2, depth);
      for (let segment = 0; segment < 8; segment++) for (const step of [segment, segment + 1]) {
        const t = step / 8, angle = orbit.angle + Math.sin(t * Math.PI) * .09, radius = .98 + (orbit.radius - .98) * t;
        add(lines, [Math.cos(angle) * radius, Math.sin(angle) * radius * .78 - .26, 0], group, (entity.match ? .58 : .065) * Math.sin((t * .8 + .1) * Math.PI), t, 1, depth - .15 + t * .15);
      }
    }
  }
  return { points: new Float32Array(points), lines: new Float32Array(lines), visible };
}
