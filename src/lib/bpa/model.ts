import {
  anglesFromVelocity,
  closestOnPath,
  fitOrigin,
  flyBackward,
  flyForward,
  impactSpeedFromWidth,
  reynolds,
  spreadRatio,
  stringPath,
  v3,
  velocityFromAngles,
  weber,
  type Path,
  type Vec3,
} from "./physics";

export type Stain = {
  id: string;
  /** Metres. Wall is the plane y = 0; +y is into the room. */
  x: number;
  z: number;
  widthMm: number;
  lengthMm: number;
  /** Degrees. 0 = tail points straight down. */
  gammaDeg: number;
  /** Millimetres. Null when volume was not measured. */
  d0Mm: number | null;
};

export type ScenarioId = "impact" | "castoff" | "custom";

export type TruthPath = { points: Path; d0Mm: number };

export type Scenario = {
  id: ScenarioId;
  title: string;
  note: string;
  stains: Stain[];
  trueOrigin: Vec3 | null;
  /** Only for synthetic releases, so playback can show what actually flew. */
  truths: TruthPath[] | null;
  /** Cast-off is a moving source. A single point of origin is the wrong summary. */
  movingSource: Vec3[] | null;
};

export type StainFit = {
  id: string;
  alphaDeg: number;
  gammaDeg: number;
  speed: number | null;
  d0Mm: number;
  we: number | null;
  re: number | null;
  widthOverLength: number;
  rising: boolean;
  note: string | null;
  stringLine: Path;
  gravity: Path;
  full: Path;
};

export type CloudPoint = Vec3 & { kept: boolean };

export type Reconstruction = {
  fits: StainFit[];
  usable: number;
  stringOrigin: { point: Vec3; rms: number } | null;
  gravityOrigin: { point: Vec3; rms: number } | null;
  fullOrigin: { point: Vec3; rms: number } | null;
  cloud: Vec3[];
  cloudStd: Vec3 | null;
  assumptions: string[];
};

const rng = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

function gauss(rand: () => number): number {
  const u = Math.max(1e-9, rand());
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

type Launch = {
  origin: Vec3;
  dir: Vec3;
  speed: number;
  d0: number;
};

function tryLaunch(L: Launch, id: string): { stain: Stain; truth: TruthPath } | null {
  const speed0 = Math.hypot(L.dir.x, L.dir.y, L.dir.z) || 1;
  const vel = {
    x: (L.dir.x / speed0) * L.speed,
    y: (L.dir.y / speed0) * L.speed,
    z: (L.dir.z / speed0) * L.speed,
  };
  const flown = flyForward(L.origin, vel, L.d0, { dt: 0.001, drag: true, maxT: 1.8 });
  if (!flown.impact) return null;
  const ang = anglesFromVelocity(flown.impact.v);
  if (!ang) return null;
  const alphaDeg = (ang.alpha * 180) / Math.PI;
  if (alphaDeg < 16 || alphaDeg > 68) return null;
  const { p, v } = flown.impact;
  if (p.z < 0.18 || p.z > 2.15 || Math.abs(p.x) > 1.45) return null;
  const width = spreadRatio(Math.hypot(v.x, v.y, v.z), L.d0) * L.d0;
  const sinA = Math.sin(ang.alpha);
  if (sinA < 0.2) return null;
  const length = width / sinA;
  return {
    stain: {
      id,
      x: p.x,
      z: p.z,
      widthMm: width * 1000,
      lengthMm: length * 1000,
      gammaDeg: (ang.gamma * 180) / Math.PI,
      d0Mm: L.d0 * 1000,
    },
    truth: { points: flown.path, d0Mm: L.d0 * 1000 },
  };
}

export function impactScenario(): Scenario {
  const rand = rng(11461);
  const origin = v3(0.06, 1.0, 0.637);
  const stains: Stain[] = [];
  const truths: TruthPath[] = [];
  let n = 0;
  for (let k = 0; k < 500 && stains.length < 12; k++) {
    n++;
    const yaw = (rand() - 0.5) * 1.05;
    const pitch = (rand() - 0.42) * 0.95;
    const made = tryLaunch(
      {
        origin,
        dir: {
          x: Math.sin(yaw) * Math.cos(pitch),
          y: -Math.cos(yaw) * Math.cos(pitch),
          z: Math.sin(pitch),
        },
        speed: 2.4 + rand() * 5.2,
        d0: 0.00115 + rand() * 0.0021,
      },
      `s${n}`,
    );
    if (!made) continue;
    stains.push(made.stain);
    truths.push(made.truth);
  }
  return {
    id: "impact",
    title: "Impact, known source",
    note: "Synthetic impact released 1.00 m from the wall at a height of 63.7 cm — the height in the Laan et al. 2015 bench. Drop diameters are stored as if a scanner measured the volume. Nothing here is a photograph of a crime.",
    stains,
    trueOrigin: origin,
    truths,
    movingSource: null,
  };
}

export function castoffScenario(): Scenario {
  const rand = rng(2021);
  const stains: Stain[] = [];
  const truths: TruthPath[] = [];
  const arc: Vec3[] = [];
  let n = 0;
  for (let i = 0; i < 14; i++) {
    const t = i / 13;
    const origin = v3(-0.55 + t * 1.15, 0.72 + Math.sin(t * Math.PI) * 0.38, 1.35 + Math.sin(t * Math.PI) * 0.22);
    arc.push(origin);
    const tangent = v3(1.15, Math.cos(t * Math.PI) * 0.38, Math.cos(t * Math.PI) * 0.22);
    for (let j = 0; j < 3; j++) {
      n++;
      const made = tryLaunch(
        {
          origin,
          dir: {
            x: tangent.x * 0.15 + (rand() - 0.5) * 0.35,
            y: -1,
            z: -0.15 + (rand() - 0.5) * 0.45,
          },
          speed: 1.6 + rand() * 2.4,
          d0: 0.0018 + rand() * 0.0016,
        },
        `c${n}`,
      );
      if (!made) continue;
      stains.push(made.stain);
      truths.push(made.truth);
    }
  }
  return {
    id: "castoff",
    title: "Release along a path",
    note: "Drops leave a moving source, the way cast-off leaves a swing. They do not share one point of origin. A fit that insists on a single point is answering the wrong question — which is the inverse-problem limit in the essay.",
    stains: stains.slice(0, 14),
    trueOrigin: null,
    truths: truths.slice(0, 14),
    movingSource: arc,
  };
}

export function emptyScenario(): Scenario {
  return {
    id: "custom",
    title: "Marked wall",
    note: "Place stains on the wall and measure each ellipse. Without a measured drop volume the impact speed is not fixed, so the origin is a family of paths, not a point.",
    stains: [
      {
        id: "m1",
        x: -0.22,
        z: 1.15,
        widthMm: 5.2,
        lengthMm: 9.4,
        gammaDeg: -18,
        d0Mm: 2.0,
      },
      {
        id: "m2",
        x: 0.18,
        z: 0.92,
        widthMm: 4.4,
        lengthMm: 11.2,
        gammaDeg: 24,
        d0Mm: 1.7,
      },
      {
        id: "m3",
        x: 0.02,
        z: 1.38,
        widthMm: 6.1,
        lengthMm: 8.0,
        gammaDeg: 4,
        d0Mm: 2.3,
      },
    ],
    trueOrigin: null,
    truths: null,
    movingSource: null,
  };
}

export function scenarioById(id: ScenarioId): Scenario {
  if (id === "impact") return impactScenario();
  if (id === "castoff") return castoffScenario();
  return emptyScenario();
}

function fitOne(stain: Stain, d0Mm: number, dragUnknown = false): StainFit | null {
  const width = stain.widthMm / 1000;
  const length = stain.lengthMm / 1000;
  if (!(width > 0) || !(length > 0)) return null;
  const ratio = Math.min(0.999, width / length);
  if (ratio <= 0 || width > length) {
    return {
      id: stain.id,
      alphaDeg: 90,
      gammaDeg: stain.gammaDeg,
      speed: null,
      d0Mm,
      we: null,
      re: null,
      widthOverLength: width / length,
      rising: Math.abs(stain.gammaDeg) > 90,
      note: "Width cannot exceed length. sin α = W/L only holds for an ellipse.",
      stringLine: [],
      gravity: [],
      full: [],
    };
  }
  const alpha = Math.asin(ratio);
  const gamma = (stain.gammaDeg * Math.PI) / 180;
  const d0 = d0Mm / 1000;
  const speed = impactSpeedFromWidth(width, d0);
  const pos = v3(stain.x, 0, stain.z);
  const rising = Math.abs(stain.gammaDeg) > 90;
  if (speed == null) {
    return {
      id: stain.id,
      alphaDeg: (alpha * 180) / Math.PI,
      gammaDeg: stain.gammaDeg,
      speed: null,
      d0Mm,
      we: null,
      re: null,
      widthOverLength: ratio,
      rising,
      note: "This width is outside the spread model for the assumed diameter. The stain cannot set a speed.",
      stringLine: [],
      gravity: [],
      full: [],
    };
  }
  const vel = velocityFromAngles(speed, alpha, gamma);
  const stringLine = stringPath(pos, vel, 3);
  const gravity = flyBackward(pos, vel, d0, { drag: false, maxT: 1.35 });
  const full = flyBackward(pos, vel, d0, { drag: true, maxT: 1.35 });
  const alphaDeg = (alpha * 180) / Math.PI;
  let note: string | null = null;
  if (alphaDeg > 75) note = "Near 90° the sine is flat: a small error in W/L becomes a large error in angle.";
  else if (alphaDeg < 20) note = "A grazing stain is long and its tip is easy to misread. Length error moves α.";
  else if (rising) note = "Tail points upward. These paths are the ones Laan et al. found least reliable.";
  if (dragUnknown) note = note ?? "Diameter was not measured. Speed is only as good as this assumption.";
  return {
    id: stain.id,
    alphaDeg,
    gammaDeg: stain.gammaDeg,
    speed,
    d0Mm,
    we: weber(speed, d0),
    re: reynolds(speed, d0),
    widthOverLength: ratio,
    rising,
    note,
    stringLine,
    gravity,
    full,
  };
}

export function reconstruct(
  stains: Stain[],
  opts: { volumeMode: "known" | "unknown"; samples?: number; seed?: number },
): Reconstruction {
  const samples = opts.samples ?? 18;
  const assumptions = [
    "sin α = W/L, with α measured from the wall.",
    "Minor-axis width stands in for the maximum spread diameter.",
    "Spread follows Laan et al. 2014 with A = 1.24.",
    "Drops are spheres. Drag is Schiller–Naumann against still air. No wind.",
    "Blood properties are constant (the article's 2 mm, 4 m/s reference: We 562, Re 1688).",
  ];
  if (opts.volumeMode === "unknown") {
    assumptions.push("Drop diameter is not known. Each sample draws a diameter from 1.1–3.2 mm.");
  } else {
    assumptions.push("Drop diameter is taken from the stain record, then jittered by 4%.");
  }

  const nominal: StainFit[] = [];
  for (const stain of stains) {
    const d0 = opts.volumeMode === "known" && stain.d0Mm ? stain.d0Mm : 2;
    const fit = fitOne(stain, d0, opts.volumeMode === "unknown" || !stain.d0Mm);
    if (fit) nominal.push(fit);
  }
  const usableFits = nominal.filter((f) => f.full.length > 1);

  const rand = rng(opts.seed ?? 75863035);
  const cloud: Vec3[] = [];
  for (let s = 0; s < samples; s++) {
    const paths: Path[] = [];
    for (const stain of stains) {
      const w = Math.max(0.4, stain.widthMm * (1 + gauss(rand) * 0.035));
      const len = Math.max(w + 0.05, stain.lengthMm * (1 + gauss(rand) * 0.035));
      const gamma = stain.gammaDeg + gauss(rand) * 2.0;
      let d0: number;
      if (opts.volumeMode === "known" && stain.d0Mm) d0 = stain.d0Mm * (1 + gauss(rand) * 0.04);
      else d0 = 1.1 + rand() * 2.1;
      const jittered: Stain = { ...stain, widthMm: w, lengthMm: len, gammaDeg: gamma, d0Mm: d0 };
      const fit = fitOne(jittered, d0, false);
      if (fit && fit.full.length > 1) paths.push(fit.full);
    }
    if (paths.length < 2) continue;
    const origin = fitOrigin(paths);
    if (origin && origin.point.y > 0 && origin.point.y < 3 && origin.point.z > -0.2 && origin.point.z < 3) {
      cloud.push(origin.point);
    }
  }

  let cloudStd: Vec3 | null = null;
  if (cloud.length >= 3) {
    const m = {
      x: cloud.reduce((a, p) => a + p.x, 0) / cloud.length,
      y: cloud.reduce((a, p) => a + p.y, 0) / cloud.length,
      z: cloud.reduce((a, p) => a + p.z, 0) / cloud.length,
    };
    const varr = cloud.reduce(
      (a, p) => ({ x: a.x + (p.x - m.x) ** 2, y: a.y + (p.y - m.y) ** 2, z: a.z + (p.z - m.z) ** 2 }),
      v3(0, 0, 0),
    );
    const n = cloud.length - 1;
    cloudStd = v3(Math.sqrt(varr.x / n), Math.sqrt(varr.y / n), Math.sqrt(varr.z / n));
  }

  return {
    fits: nominal,
    usable: usableFits.length,
    stringOrigin: fitOrigin(usableFits.map((f) => f.stringLine)),
    gravityOrigin: fitOrigin(usableFits.map((f) => f.gravity)),
    fullOrigin: fitOrigin(usableFits.map((f) => f.full)),
    cloud,
    cloudStd,
    assumptions,
  };
}

export function miss(origin: Vec3 | null, guess: { point: Vec3 } | null): number | null {
  if (!origin || !guess) return null;
  return Math.hypot(origin.x - guess.point.x, origin.y - guess.point.y, origin.z - guess.point.z);
}

export function cm(m: number | null, digits = 1): string {
  if (m == null || !Number.isFinite(m)) return "—";
  return `${(m * 100).toFixed(digits)} cm`;
}

export function pathMiss(origin: Vec3, path: Path): number {
  return closestOnPath(origin, path).dist;
}
