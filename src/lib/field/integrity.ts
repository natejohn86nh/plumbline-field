import type { AuditEvent, EllipseRecord, Uncertainty } from "./types";

export function stableString(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((item) => stableString(item)).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableString(obj[key])}`).join(",")}}`;
}

export async function sha256Hex(data: BufferSource | string): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function mmPerPx(pixelSpan: number, knownMm: number): number | null {
  if (!(pixelSpan > 0) || !(knownMm > 0)) return null;
  return knownMm / pixelSpan;
}

export function defaultUncertainty(mmPerPixel: number): Uncertainty {
  const twoPx = Math.max(0.05, Math.round(mmPerPixel * 2 * 100) / 100);
  return { widthMm: twoPx, lengthMm: twoPx, gammaDeg: 2, positionM: 0.01 };
}

/** α from the surface. Invalid when the minor axis exceeds the major axis. */
export function impactFromAxes(widthMm: number, lengthMm: number): { alphaDeg: number; invalid: boolean } {
  if (!(widthMm > 0) || !(lengthMm > 0)) return { alphaDeg: Number.NaN, invalid: true };
  if (widthMm > lengthMm + 1e-9) return { alphaDeg: Number.NaN, invalid: true };
  const ratio = Math.min(1, widthMm / lengthMm);
  return { alphaDeg: (Math.asin(ratio) * 180) / Math.PI, invalid: false };
}

export function axesFromEllipse(ellipse: EllipseRecord, scale: number): {
  widthMm: number;
  lengthMm: number;
  alphaDeg: number;
  gammaDeg: number;
  invalid: boolean;
} {
  const widthMm = Math.abs(ellipse.minorPx) * 2 * scale;
  const lengthMm = Math.abs(ellipse.majorPx) * 2 * scale;
  const angle = impactFromAxes(widthMm, lengthMm);
  return { widthMm, lengthMm, alphaDeg: angle.alphaDeg, gammaDeg: ellipse.gammaDeg, invalid: angle.invalid };
}

export async function sealEvent(
  prevHash: string,
  seq: number,
  at: string,
  actor: string,
  action: string,
  before: unknown,
  after: unknown,
): Promise<AuditEvent> {
  const beforeText = stableString(before);
  const afterText = stableString(after);
  const hash = await sha256Hex(`${prevHash}|${seq}|${at}|${actor}|${action}|${beforeText}|${afterText}`);
  return { seq, at, actor, action, before: beforeText, after: afterText, prevHash, hash };
}

export async function verifyChain(events: AuditEvent[]): Promise<boolean> {
  let prev = "GENESIS";
  for (let i = 0; i < events.length; i++) {
    const event = events[i]!;
    if (event.seq !== i + 1 || event.prevHash !== prev) return false;
    const again = await sha256Hex(
      `${event.prevHash}|${event.seq}|${event.at}|${event.actor}|${event.action}|${event.before}|${event.after}`,
    );
    if (again !== event.hash) return false;
    prev = event.hash;
  }
  return true;
}

export function pixelSpan(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}
