import type { Vec3 } from "../bpa/physics.ts";

export type PlanView = "front" | "side" | "top";

export type PlanMark = { id: string; x: number; y: number; z: number };
export type PlanStroke = { kind: "string" | "gravity" | "drag"; pts: Vec3[] };

const COLORS = { string: "#c45448", gravity: "#d4b072", drag: "#ece7db", cloud: "#d4b072", stain: "#c45448" };

export function project(view: PlanView, point: Vec3): { x: number; y: number } {
  if (view === "front") return { x: point.x, y: point.z };
  if (view === "side") return { x: point.y, y: point.z };
  return { x: point.x, y: point.y };
}

export function planFrame(view: PlanView) {
  const width = 360;
  const height = 280;
  const spanX = view === "side" ? 2.4 : 3.2;
  const spanY = view === "top" ? 2.4 : 2.6;
  const originX = view === "side" ? 36 : width / 2;
  const originY = height - 28;
  const sx = (width - 56) / spanX;
  const sy = (height - 48) / spanY;
  return { width, height, spanX, spanY, originX, originY, sx, sy };
}

/** Inverse of the flat drawing. x is the horizontal axis of that view, y the vertical, in metres. */
export function unproject(view: PlanView, px: number, py: number): { x: number; y: number } {
  const frame = planFrame(view);
  return { x: (px - frame.originX) / frame.sx, y: (frame.originY - py) / frame.sy };
}

function finitePoint(point: Vec3): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);
}

function esc(value: string): string {
  return value
    .replaceAll("&", "\u0026amp;")
    .replaceAll("<", "\u0026lt;")
    .replaceAll(">", "\u0026gt;")
    .replaceAll('"', "\u0026quot;")
    .replaceAll("'", "\u0026#39;");
}

/** Front: across vs height. Side: out vs height. Top: across vs out. Units are metres, 20 cm grid. */
export function planMarkup(input: {
  view: PlanView;
  stains: PlanMark[];
  strokes: PlanStroke[];
  cloud: Vec3[];
  truth: Vec3 | null;
}): string {
  const frame = planFrame(input.view);
  const { width, height, spanX, spanY, originX, originY, sx, sy } = frame;
  const px = (x: number) => originX + x * sx;
  const py = (y: number) => originY - y * sy;
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img">`);
  parts.push(`<rect width="${width}" height="${height}" fill="#141512"/>`);
  const steps = Math.round(spanX / 0.2);
  for (let i = 0; i <= steps; i++) {
    const x = (input.view === "side" ? 0 : -spanX / 2) + i * 0.2;
    parts.push(`<line x1="${px(x).toFixed(1)}" y1="${py(0).toFixed(1)}" x2="${px(x).toFixed(1)}" y2="${py(spanY).toFixed(1)}" stroke="#34362e" stroke-width="1"/>`);
  }
  const ySteps = Math.round(spanY / 0.2);
  for (let i = 0; i <= ySteps; i++) {
    const y = i * 0.2;
    const x0 = input.view === "side" ? 0 : -spanX / 2;
    const x1 = input.view === "side" ? spanX : spanX / 2;
    parts.push(`<line x1="${px(x0).toFixed(1)}" y1="${py(y).toFixed(1)}" x2="${px(x1).toFixed(1)}" y2="${py(y).toFixed(1)}" stroke="#34362e" stroke-width="1"/>`);
  }
  for (const stroke of input.strokes) {
    const pts = stroke.pts.filter(finitePoint);
    if (pts.length < 2) continue;
    const d = pts
      .map((point, index) => {
        const p = project(input.view, point);
        return `${index === 0 ? "M" : "L"}${px(p.x).toFixed(1)} ${py(p.y).toFixed(1)}`;
      })
      .join(" ");
    parts.push(`<path d="${d}" fill="none" stroke="${COLORS[stroke.kind]}" stroke-width="2"/>`);
  }
  const cloud = input.cloud.filter(finitePoint);
  if (cloud.length > 1) {
    const projected = cloud.map((point) => project(input.view, point));
    const minX = Math.min(...projected.map((p) => p.x));
    const maxX = Math.max(...projected.map((p) => p.x));
    const minY = Math.min(...projected.map((p) => p.y));
    const maxY = Math.max(...projected.map((p) => p.y));
    parts.push(
      `<rect x="${px(minX).toFixed(1)}" y="${py(maxY).toFixed(1)}" width="${((maxX - minX) * sx).toFixed(1)}" height="${((maxY - minY) * sy).toFixed(1)}" fill="#d4b072" fill-opacity="0.28" stroke="#d4b072"/>`,
    );
  }
  for (const stain of input.stains) {
    if (!finitePoint(stain)) continue;
    const p = project(input.view, stain);
    parts.push(`<circle cx="${px(p.x).toFixed(1)}" cy="${py(p.y).toFixed(1)}" r="7" fill="${COLORS.stain}"/>`);
    parts.push(`<text x="${(px(p.x) + 9).toFixed(1)}" y="${(py(p.y) + 4).toFixed(1)}" fill="#ece7db" font-size="12" font-family="sans-serif">${esc(stain.id)}</text>`);
  }
  if (input.truth && finitePoint(input.truth)) {
    const p = project(input.view, input.truth);
    parts.push(`<circle cx="${px(p.x).toFixed(1)}" cy="${py(p.y).toFixed(1)}" r="5" fill="none" stroke="#d4b072" stroke-width="2"/>`);
  }
  const caption = input.view === "front" ? "Front · across and height" : input.view === "side" ? "Side · out and height" : "Top · across and out";
  parts.push(`<text x="12" y="18" fill="#a39e90" font-size="12" font-family="sans-serif">${caption} · 20 cm grid</text>`);
  parts.push("</svg>");
  return parts.join("");
}
