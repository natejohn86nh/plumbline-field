import {
  fitOrigin,
  flyBackward,
  impactSpeedFromWidth,
  stringPath,
  velocityFromAngles,
  type Path,
  type Vec3,
} from "../bpa/physics.ts";
import type { Stain } from "./types.ts";
import { finiteVec, isFiniteNumber, nearlyParallel, PARALLEL_NOTE, SINGLE_NOTE } from "./numbers.ts";

export type MethodFit = { point: Vec3; rms: number } | null;

export type RegionResult = {
  used: number;
  skipped: string[];
  stringFit: MethodFit;
  gravityFit: MethodFit;
  dragFit: MethodFit;
  stringPaths: Path[];
  gravityPaths: Path[];
  dragPaths: Path[];
  cloud: Vec3[];
  centroid: Vec3 | null;
  stringHigherCm: number | null;
  speeds: { id: string; speed: number | null }[];
  note: string;
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rand: () => number) {
  const u = Math.max(1e-9, rand());
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(Math.PI * 2 * v);
}

function wallReady(stain: Stain): boolean {
  return (
    stain.surface === "wall" &&
    stain.positionConfirmed &&
    !stain.invalid &&
    stain.widthMm != null &&
    stain.lengthMm != null &&
    stain.widthMm > 0 &&
    stain.lengthMm >= stain.widthMm &&
    stain.gammaDeg != null &&
    stain.scale != null
  );
}

function pathsFor(
  stain: Stain,
  widthMm: number,
  lengthMm: number,
  gammaDeg: number,
  x: number,
  z: number,
  d0Mm: number | null,
  curved: boolean,
): { stringLine: Path; gravity: Path; drag: Path; speed: number | null } {
  const ratio = Math.min(0.999, widthMm / lengthMm);
  const alpha = Math.asin(ratio);
  const gamma = (gammaDeg * Math.PI) / 180;
  const pos = { x, y: 0, z };
  const dir = velocityFromAngles(1, alpha, gamma);
  const stringLine = stringPath(pos, dir, 1.6);
  if (!curved || d0Mm == null || !(d0Mm > 0)) {
    return { stringLine, gravity: [], drag: [], speed: null };
  }
  const d0 = d0Mm / 1000;
  const speed = impactSpeedFromWidth(widthMm / 1000, d0);
  if (speed == null) return { stringLine, gravity: [], drag: [], speed: null };
  const vel = velocityFromAngles(speed, alpha, gamma);
  return {
    stringLine,
    gravity: flyBackward(pos, vel, d0, { drag: false, maxT: 1.15, dt: 0.002 }),
    drag: flyBackward(pos, vel, d0, { drag: true, maxT: 1.15, dt: 0.002 }),
    speed,
  };
}

function median(points: Vec3[]): Vec3 | null {
  if (points.length === 0) return null;
  const pick = (key: "x" | "y" | "z") => {
    const values = points.map((p) => p[key]).sort((a, b) => a - b);
    const mid = Math.floor(values.length / 2);
    return values.length % 2 ? values[mid]! : (values[mid - 1]! + values[mid]!) / 2;
  };
  return { x: pick("x"), y: pick("y"), z: pick("z") };
}

export function regionOfOrigin(stains: Stain[], opts?: { samples?: number; seed?: number }): RegionResult {
  const samples = opts?.samples ?? 16;
  const skipped: string[] = [];
  const ready = stains.filter((stain) => {
    if (wallReady(stain)) return true;
    if (stain.surface !== "wall") skipped.push(`${stain.id}: floor and ceiling stains are documented, not strung`);
    else if (!stain.positionConfirmed) skipped.push(`${stain.id}: position not confirmed`);
    else if (!stain.scale) skipped.push(`${stain.id}: scale not confirmed`);
    else skipped.push(`${stain.id}: ellipse is missing or invalid`);
    return false;
  });
  const withVolume = ready.filter((stain) => stain.d0Mm != null && stain.d0Mm > 0);
  const curved = withVolume.length === ready.length && ready.length > 0;

  const speeds = ready.map((stain) => {
    if (!curved || stain.widthMm == null || stain.d0Mm == null) return { id: stain.id, speed: null };
    const speed = impactSpeedFromWidth(stain.widthMm / 1000, stain.d0Mm / 1000);
    return { id: stain.id, speed };
  });

  const nominalStrings: Path[] = [];
  const nominalGravity: Path[] = [];
  const nominalDrag: Path[] = [];
  for (const stain of ready) {
    const built = pathsFor(stain, stain.widthMm!, stain.lengthMm!, stain.gammaDeg!, stain.x, stain.z, stain.d0Mm, curved);
    nominalStrings.push(built.stringLine);
    if (built.gravity.length > 1) nominalGravity.push(built.gravity);
    if (built.drag.length > 1) nominalDrag.push(built.drag);
  }

  const parallel = nearlyParallel(nominalStrings);
  const tooFew = ready.length < 2;
  const rand = mulberry32(opts?.seed ?? 11461);
  const cloud: Vec3[] = [];
  // Parallel strings have no meeting point. A refit cloud would invent one.
  if (!parallel && !tooFew) {
    for (let s = 0; s < samples; s++) {
      const samplePaths: Path[] = [];
      for (const stain of ready) {
        const w = Math.max(0.2, stain.widthMm! + gauss(rand) * stain.uncertainty.widthMm);
        let len = Math.max(w, stain.lengthMm! + gauss(rand) * stain.uncertainty.lengthMm);
        if (len < w) len = w;
        const gamma = stain.gammaDeg! + gauss(rand) * stain.uncertainty.gammaDeg;
        const x = stain.x + gauss(rand) * stain.uncertainty.positionM;
        const z = stain.z + gauss(rand) * stain.uncertainty.positionM;
        const built = pathsFor(stain, w, len, gamma, x, z, stain.d0Mm, curved);
        const path = curved && built.drag.length > 1 ? built.drag : built.stringLine;
        if (path.length > 1) samplePaths.push(path);
      }
      const fit = finiteFit(fitOrigin(samplePaths));
      if (fit) cloud.push(fit.point);
    }
  }

  const center = median(cloud);
  let kept = cloud;
  if (center && cloud.length > 8) {
    const ranked = [...cloud].sort((a, b) => {
      const da = (a.x - center.x) ** 2 + (a.y - center.y) ** 2 + (a.z - center.z) ** 2;
      const db = (b.x - center.x) ** 2 + (b.y - center.y) ** 2 + (b.z - center.z) ** 2;
      return da - db;
    });
    kept = ranked.slice(0, Math.max(1, Math.ceil(ranked.length * 0.95)));
  }

  const stringFit = tooFew || parallel ? null : finiteFit(fitOrigin(nominalStrings));
  const gravityFit = curved && !tooFew && !parallel ? finiteFit(fitOrigin(nominalGravity)) : null;
  const dragFit = curved && !tooFew && !parallel ? finiteFit(fitOrigin(nominalDrag)) : null;
  const stringHigherCm =
    stringFit && (dragFit || gravityFit)
      ? (stringFit.point.z - (dragFit ?? gravityFit)!.point.z) * 100
      : null;

  let note = "Strings ignore the drop of the flight. On the published 2015 pattern they sat 27.4 cm too high.";
  if (parallel) note = PARALLEL_NOTE;
  else if (tooFew) note = SINGLE_NOTE;
  else if (!curved && ready.length > 0) {
    note =
      "Drop volume is missing on at least one wall stain, so only strings are drawn. A curved path needs a measured diameter. Assuming one would invent a speed.";
  }

  return {
    used: ready.length,
    skipped,
    stringFit,
    gravityFit,
    dragFit,
    stringPaths: nominalStrings,
    gravityPaths: curved ? nominalGravity : [],
    dragPaths: curved ? nominalDrag : [],
    cloud: kept.filter((point) => finiteVec(point)),
    centroid: finiteVec(center),
    stringHigherCm: isFiniteNumber(stringHigherCm) ? stringHigherCm : null,
    speeds: speeds.map((item) => ({ id: item.id, speed: isFiniteNumber(item.speed) ? item.speed : null })),
    note,
  };
}

function finiteFit(fit: { point: Vec3; rms: number } | null): { point: Vec3; rms: number } | null {
  if (!fit || !finiteVec(fit.point) || !isFiniteNumber(fit.rms)) return null;
  return fit;
}
