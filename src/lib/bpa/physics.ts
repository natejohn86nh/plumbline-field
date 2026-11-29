/** Bloodstain flight and spread.
 *
 * Spread: Laan et al., Phys. Rev. Applied 2, 044018 (2014), as used in
 * Sci. Rep. 5, 11461 (2015), eq. (1):
 *   β = Dmax/D0 = Re^(1/5) * √P / (A + √P)
 *   P = We * Re^(-2/5),  A = 1.24
 *
 * Flight: Newton's second law with gravity and Schiller–Naumann quadratic drag
 * on a sphere. The 2015 supplementary uses a calibrated drag model by Wilhelm
 * & Jermy; this file states the drag law it actually integrates so the result
 * can be audited. It is not their code.
 *
 * Blood properties are fixed so that the article's reference drop
 * (D0 = 2 mm, v = 4 m/s) gives We ≈ 562 and Re ≈ 1688.
 */

export type Vec3 = { x: number; y: number; z: number };

export const G = 9.81;
export const RHO = 1050;
export const SIGMA = (RHO * 4 * 4 * 0.002) / 562;
export const ETA = (RHO * 4 * 0.002) / 1688;
export const RHO_AIR = 1.2;
export const MU_AIR = 1.81e-5;
export const SPREAD_A = 1.24;

export const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

export function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
export function scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}
export function hypot3(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}
export function mean(pts: Vec3[]): Vec3 {
  const n = pts.length || 1;
  let x = 0, y = 0, z = 0;
  for (const p of pts) {
    x += p.x;
    y += p.y;
    z += p.z;
  }
  return { x: x / n, y: y / n, z: z / n };
}

export function weber(speed: number, d0: number): number {
  return (RHO * speed * speed * d0) / SIGMA;
}
export function reynolds(speed: number, d0: number): number {
  return (RHO * speed * d0) / ETA;
}

/** Maximum spread ratio β = Dmax / D0. */
export function spreadRatio(speed: number, d0: number): number {
  if (speed <= 0 || d0 <= 0) return 1;
  const We = weber(speed, d0);
  const Re = reynolds(speed, d0);
  const P = We * Math.pow(Re, -0.4);
  const rootP = Math.sqrt(Math.max(P, 0));
  return (Math.pow(Re, 0.2) * rootP) / (SPREAD_A + rootP);
}

/** Invert β(v) for impact speed. Null when the width is outside the model. */
export function impactSpeedFromWidth(widthM: number, d0: number): number | null {
  if (!(widthM > 0) || !(d0 > 0)) return null;
  const beta = widthM / d0;
  if (beta < 1.02) return null;
  let lo = 0.05;
  let hi = 30;
  if (spreadRatio(hi, d0) < beta) return null;
  for (let i = 0; i < 48; i++) {
    const mid = 0.5 * (lo + hi);
    if (spreadRatio(mid, d0) < beta) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

export function acceleration(vel: Vec3, d0: number, drag: boolean): Vec3 {
  const g = { x: 0, y: 0, z: -G };
  if (!drag) return g;
  const speed = hypot3(vel);
  if (speed < 1e-8) return g;
  const Re = (RHO_AIR * speed * d0) / MU_AIR;
  let Cd: number;
  if (Re < 1e-3) Cd = 0.44;
  else if (Re < 1000) Cd = (24 / Re) * (1 + 0.15 * Math.pow(Re, 0.687));
  else Cd = 0.44;
  const area = (Math.PI * d0 * d0) / 4;
  const mass = (RHO * Math.PI * d0 * d0 * d0) / 6;
  const k = (0.5 * Cd * RHO_AIR * area) / mass;
  return {
    x: g.x - k * speed * vel.x,
    y: g.y - k * speed * vel.y,
    z: g.z - k * speed * vel.z,
  };
}

function rk4(p: Vec3, vel: Vec3, d0: number, dt: number, drag: boolean, dir: 1 | -1): { p: Vec3; v: Vec3 } {
  const deriv = (pp: Vec3, vv: Vec3) => ({
    dp: scale(vv, dir),
    dv: scale(acceleration(vv, d0, drag), dir),
  });
  const k1 = deriv(p, vel);
  const k2 = deriv(add(p, scale(k1.dp, dt / 2)), add(vel, scale(k1.dv, dt / 2)));
  const k3 = deriv(add(p, scale(k2.dp, dt / 2)), add(vel, scale(k2.dv, dt / 2)));
  const k4 = deriv(add(p, scale(k3.dp, dt)), add(vel, scale(k3.dv, dt)));
  const dp = scale(add(add(k1.dp, scale(k2.dp, 2)), add(scale(k3.dp, 2), k4.dp)), dt / 6);
  const dv = scale(add(add(k1.dv, scale(k2.dv, 2)), add(scale(k3.dv, 2), k4.dv)), dt / 6);
  return { p: add(p, dp), v: add(vel, dv) };
}

export type Path = Vec3[];

/** Integrate until the wall y=0 is crossed (forward) or limits are hit. */
export function flyForward(
  origin: Vec3,
  velocity: Vec3,
  d0: number,
  opts?: { dt?: number; maxT?: number; drag?: boolean },
): { path: Path; impact: { p: Vec3; v: Vec3; t: number } | null } {
  const dt = opts?.dt ?? 0.001;
  const maxT = opts?.maxT ?? 2.2;
  const drag = opts?.drag ?? true;
  const path: Path = [origin];
  let p = origin;
  let v = velocity;
  let t = 0;
  const stride = Math.max(1, Math.round(0.008 / dt));
  let step = 0;
  while (t < maxT) {
    const prev = p;
    const next = rk4(p, v, d0, dt, drag, 1);
    p = next.p;
    v = next.v;
    t += dt;
    step++;
    if (step % stride === 0) path.push(p);
    if (p.z < 0) return { path, impact: null };
    if (prev.y > 0 && p.y <= 0) {
      const dy = prev.y - p.y;
      const f = dy === 0 ? 1 : prev.y / dy;
      const hit = {
        x: prev.x + (p.x - prev.x) * f,
        y: 0,
        z: prev.z + (p.z - prev.z) * f,
      };
      const hv = {
        x: v.x,
        y: v.y,
        z: v.z,
      };
      path.push(hit);
      return { path, impact: { p: hit, v: hv, t } };
    }
    if (Math.abs(p.x) > 6 || p.y > 8 || p.z > 6) break;
  }
  return { path, impact: null };
}

export function flyBackward(
  impactPos: Vec3,
  impactVel: Vec3,
  d0: number,
  opts?: { dt?: number; maxT?: number; drag?: boolean },
): Path {
  const dt = opts?.dt ?? 0.0015;
  const maxT = opts?.maxT ?? 1.6;
  const drag = opts?.drag ?? true;
  const path: Path = [impactPos];
  let p = impactPos;
  let v = impactVel;
  let t = 0;
  const stride = Math.max(1, Math.round(0.012 / dt));
  let step = 0;
  while (t < maxT) {
    const next = rk4(p, v, d0, dt, drag, -1);
    p = next.p;
    v = next.v;
    t += dt;
    step++;
    const speed = hypot3(v);
    if (step % stride === 0) path.push(p);
    if (p.y > 3.2 || p.y < -0.2 || p.z < -0.2 || p.z > 3.2 || Math.abs(p.x) > 3 || speed > 40) {
      path.push(p);
      break;
    }
  }
  return path;
}

/** Straight string: constant direction, no gravity, no drag. */
export function stringPath(impactPos: Vec3, impactVel: Vec3, length = 2.4): Path {
  const speed = hypot3(impactVel) || 1;
  const dir = scale(impactVel, -length / speed);
  return [impactPos, add(impactPos, dir)];
}

/**
 * α from the wall, γ from straight down.
 * γ = 0 → tail points down. |γ| > 90° → the drop was still rising.
 */
export function anglesFromVelocity(vel: Vec3): { alpha: number; gamma: number } | null {
  const speed = hypot3(vel);
  if (speed < 1e-6 || vel.y >= -1e-5) return null;
  const alpha = Math.asin(Math.min(1, Math.max(0, -vel.y / speed)));
  const cosA = Math.cos(alpha);
  if (cosA < 1e-4) return { alpha, gamma: 0 };
  const gamma = Math.atan2(vel.x / speed / cosA, -(vel.z / speed) / cosA);
  return { alpha, gamma };
}

export function velocityFromAngles(speed: number, alpha: number, gamma: number): Vec3 {
  const ca = Math.cos(alpha);
  const sa = Math.sin(alpha);
  return {
    x: Math.sin(gamma) * ca * speed,
    y: -sa * speed,
    z: -Math.cos(gamma) * ca * speed,
  };
}

export function closestOnSegment(p: Vec3, a: Vec3, b: Vec3): { point: Vec3; dist: number } {
  const ab = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const ap = { x: p.x - a.x, y: p.y - a.y, z: p.z - a.z };
  const ab2 = ab.x * ab.x + ab.y * ab.y + ab.z * ab.z;
  let t = ab2 < 1e-14 ? 0 : (ap.x * ab.x + ap.y * ab.y + ap.z * ab.z) / ab2;
  t = Math.max(0, Math.min(1, t));
  const point = { x: a.x + ab.x * t, y: a.y + ab.y * t, z: a.z + ab.z * t };
  return { point, dist: Math.hypot(p.x - point.x, p.y - point.y, p.z - point.z) };
}

export function closestOnPath(p: Vec3, path: Path): { point: Vec3; dist: number } {
  let best = { point: path[0] ?? p, dist: Infinity };
  for (let i = 0; i < path.length - 1; i++) {
    const c = closestOnSegment(p, path[i]!, path[i + 1]!);
    if (c.dist < best.dist) best = c;
  }
  return best;
}

/** Point that minimises summed squared distance to a set of paths. */
export function fitOrigin(paths: Path[]): { point: Vec3; rms: number } | null {
  const usable = paths.filter((p) => p.length >= 2);
  if (usable.length === 0) return null;
  let guess = mean(usable.map((p) => p[Math.min(p.length - 1, Math.floor(p.length * 0.45))]!));
  for (let iter = 0; iter < 40; iter++) {
    const closests: Vec3[] = [];
    for (const path of usable) closests.push(closestOnPath(guess, path).point);
    const next = mean(closests);
    const shift = Math.hypot(next.x - guess.x, next.y - guess.y, next.z - guess.z);
    guess = next;
    if (shift < 1e-4) break;
  }
  let ss = 0;
  for (const path of usable) ss += closestOnPath(guess, path).dist ** 2;
  return { point: guess, rms: Math.sqrt(ss / usable.length) };
}

/** Keep the part of a backtracked path that runs from the wall to just past its closest approach. */
export function trimNear(path: Path, origin: Vec3 | null): Path {
  if (!origin || path.length < 3) return path;
  let bestI = 0;
  let best = Infinity;
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!;
    const d = (p.x - origin.x) ** 2 + (p.y - origin.y) ** 2 + (p.z - origin.z) ** 2;
    if (d < best) {
      best = d;
      bestI = i;
    }
  }
  return path.slice(0, Math.min(path.length, bestI + 2));
}

export function referenceDrop(): { we: number; re: number; beta: number } {
  const d0 = 0.002;
  const v = 4;
  return { we: weber(v, d0), re: reynolds(v, d0), beta: spreadRatio(v, d0) };
}

/** Time-reversal check: a launched drop, recovered from its own impact state. */
export function reversalCheck(): { errorM: number; alphaDeg: number } {
  const origin = v3(0.05, 1, 0.7);
  const velocity = v3(0.3, -4.2, 0.8);
  const d0 = 0.002;
  const flown = flyForward(origin, velocity, d0, { dt: 0.0008, drag: true });
  if (!flown.impact) return { errorM: Infinity, alphaDeg: 0 };
  const back = flyBackward(flown.impact.p, flown.impact.v, d0, { dt: 0.0008, drag: true, maxT: 2 });
  const near = closestOnPath(origin, back);
  const ang = anglesFromVelocity(flown.impact.v);
  return { errorM: near.dist, alphaDeg: ang ? (ang.alpha * 180) / Math.PI : 0 };
}
