import type { Path, Vec3 } from "../bpa/physics.ts";
import type { Surface } from "./types.ts";

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function finiteVec(point: Vec3 | null | undefined): Vec3 | null {
  if (!point || !isFiniteNumber(point.x) || !isFiniteNumber(point.y) || !isFiniteNumber(point.z)) return null;
  return point;
}

export function formatMeasure(value: number | null | undefined, digits = 1, unit = ""): string {
  if (!isFiniteNumber(value)) return "—";
  return `${value.toFixed(digits)}${unit}`;
}

/** Centimetre readout for a fitted point. Never prints NaN. */
export function fitReadout(fit: { point: Vec3 } | null | undefined): string {
  const point = fit ? finiteVec(fit.point) : null;
  if (!point) return "Not computed";
  return `${formatMeasure(point.x * 100, 0)} cm across, ${formatMeasure(point.y * 100, 0)} cm out, ${formatMeasure(point.z * 100, 0)} cm high`;
}

/** Tape centimetres to metres. Two decimal places on the tape survive a save and a reload. */
export function cmToMeters(cm: number): number {
  return Number((cm / 100).toFixed(4));
}

export function metersToCm(meters: number): number {
  if (!isFiniteNumber(meters)) return Number.NaN;
  return Number((meters * 100).toFixed(2));
}

export function parseCm(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  const value = Number(text);
  if (!isFiniteNumber(value)) return null;
  return value;
}

export function placementFromForm(input: {
  surface: Surface;
  across: string;
  out: string;
  height: string;
}): { ok: true; x: number; y: number; z: number } | { ok: false; error: string } {
  const across = parseCm(input.across);
  if (across == null) return { ok: false, error: "Enter left/right in centimetres." };
  const out = input.surface === "wall" ? 0 : parseCm(input.out);
  if (out == null) return { ok: false, error: "Enter the distance out from the wall." };
  const height = input.surface === "floor" ? 0 : parseCm(input.height);
  if (height == null) return { ok: false, error: "Enter the height." };
  return { ok: true, x: cmToMeters(across), y: cmToMeters(out), z: cmToMeters(height) };
}

function direction(path: Path): Vec3 | null {
  if (path.length < 2) return null;
  const a = path[0]!;
  const b = path[path.length - 1]!;
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const n = Math.hypot(d.x, d.y, d.z);
  if (!isFiniteNumber(n) || n < 1e-8) return null;
  return { x: d.x / n, y: d.y / n, z: d.z / n };
}

/** True when every string points the same way, so the lines do not meet. */
export function nearlyParallel(paths: Path[]): boolean {
  const dirs = paths.map(direction).filter((item): item is Vec3 => item != null);
  if (dirs.length < 2) return false;
  const base = dirs[0]!;
  const limit = Math.cos((8 * Math.PI) / 180);
  return dirs.every((dir) => Math.abs(dir.x * base.x + dir.y * base.y + dir.z * base.z) > limit);
}

export const PARALLEL_NOTE = "These stains run nearly parallel, so they don't converge. Add a stain from a different part of the pattern.";
export const SINGLE_NOTE = "Two confirmed wall stains are the minimum for a region. One stain is a direction, not an origin.";
