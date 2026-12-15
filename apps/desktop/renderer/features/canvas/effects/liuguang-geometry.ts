export type Point = readonly [number, number];
export interface Curve {
  points: Point[]; length: number;
  bounds: { left: number; top: number; right: number; bottom: number };
}
/** Consume xyflow's actual cubic path, avoiding a second endpoint/handle algorithm. */
export function sampleLiuguangCurve(path: string): Curve | null {
  const n = path.match(/-?(?:\d*\.)?\d+(?:e[-+]?\d+)?/giu)?.map(Number);
  if (!n || n.length !== 8 || n.some(value => !Number.isFinite(value))) return null;
  const points: Point[] = []; let length = 0;
  for (let i = 0; i <= 48; i++) {
    const t = i / 48, u = 1 - t;
    const point: Point = [u ** 3 * n[0]! + 3 * u * u * t * n[2]! + 3 * u * t * t * n[4]! + t ** 3 * n[6]!,
      u ** 3 * n[1]! + 3 * u * u * t * n[3]! + 3 * u * t * t * n[5]! + t ** 3 * n[7]!];
    if (i) length += Math.hypot(point[0] - points[i - 1]![0], point[1] - points[i - 1]![1]);
    points.push(point);
  }
  return { points, length: Math.max(1, length), bounds: {
    left: Math.min(n[0]!, n[2]!, n[4]!, n[6]!), right: Math.max(n[0]!, n[2]!, n[4]!, n[6]!),
    top: Math.min(n[1]!, n[3]!, n[5]!, n[7]!), bottom: Math.max(n[1]!, n[3]!, n[5]!, n[7]!),
  } };
}
export function curvePoint(curve: Curve, phase: number): Point {
  const offset = Math.min(1, Math.max(0, phase)) * 48, i = Math.min(47, Math.floor(offset)), t = offset - i;
  const a = curve.points[i]!, b = curve.points[i + 1]!;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
export function curveVisible(curve: Curve, x: number, y: number, viewport: readonly number[], width: number, height: number): boolean {
  const [vx = 0, vy = 0, zoom = 1] = viewport, margin = 24;
  return (curve.bounds.right + x) * zoom + vx >= -margin && (curve.bounds.left + x) * zoom + vx <= width + margin &&
    (curve.bounds.bottom + y) * zoom + vy >= -margin && (curve.bounds.top + y) * zoom + vy <= height + margin;
}
