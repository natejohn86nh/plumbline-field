import { project, type PlanStroke, type PlanView } from "./plan.ts";
import { APP_VERSION, MODEL_VERSION, type CaseFile } from "./types.ts";
import type { Vec3 } from "../bpa/physics.ts";

function shown(value: number | null | undefined, digits = 1): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return value.toFixed(digits);
}

export type PdfPhoto = { stainId: string; jpeg: Uint8Array; width: number; height: number };

export type PdfReportInput = {
  file: CaseFile;
  packageSha256: string;
  methods: { name: string; line: string }[];
  note: string;
  strokes: PlanStroke[];
  cloud: Vec3[];
  photos?: PdfPhoto[];
};

type Page = string[];

function esc(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrap(text: string, width = 88): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > width) {
      if (line) lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function textPage(title: string, body: string[], footer: string, minY = 64): Page {
  const ops = ["BT", "/F1 16 Tf", "48 740 Td", `(${esc(title)}) Tj`];
  ops.push("/F1 10 Tf");
  let y = 710;
  for (const line of body) {
    y -= 14;
    if (y < minY) break;
    ops.push(`1 0 0 1 48 ${y} Tm (${esc(line)}) Tj`);
  }
  ops.push(`/F1 8 Tf 1 0 0 1 48 36 Tm (${esc(footer)}) Tj`, "ET");
  return ops;
}

function originPage(input: PdfReportInput, footer: string): Page {
  const ops = ["BT", "/F1 16 Tf", "48 740 Td", "(Origin) Tj", "/F1 10 Tf"];
  let y = 710;
  for (const line of wrap(input.note, 90)) {
    y -= 14;
    ops.push(`1 0 0 1 48 ${y} Tm (${esc(line)}) Tj`);
  }
  for (const method of input.methods) {
    y -= 14;
    ops.push(`1 0 0 1 48 ${y} Tm (${esc(`${method.name}: ${method.line}`)}) Tj`);
  }
  ops.push("ET");
  const views: PlanView[] = ["front", "side", "top"];
  views.forEach((view, index) => {
    const left = 48 + index * 180;
    const bottom = 80;
    ops.push("0.4 0.4 0.35 RG", "0.6 w");
    ops.push(`${left} ${bottom} m ${left + 150} ${bottom} l ${left + 150} ${bottom + 160} l ${left} ${bottom + 160} l s`);
    const draw = (pts: Vec3[], r: number, g: number, b: number) => {
      const usable = pts.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z));
      if (usable.length < 2) return;
      ops.push(`${r} ${g} ${b} RG`);
      usable.forEach((point, i) => {
        const p = project(view, point);
        const x = left + 75 + p.x * 40;
        const yy = bottom + 16 + p.y * 40;
        ops.push(`${x.toFixed(1)} ${yy.toFixed(1)} ${i === 0 ? "m" : "l"}`);
      });
      ops.push("S");
    };
    for (const stroke of input.strokes) draw(stroke.pts, stroke.kind === "string" ? 0.77 : stroke.kind === "gravity" ? 0.83 : 0.93, stroke.kind === "string" ? 0.33 : 0.63, stroke.kind === "string" ? 0.28 : stroke.kind === "gravity" ? 0.45 : 0.86);
    ops.push("BT", `/F1 8 Tf 1 0 0 1 ${left} ${bottom + 164} Tm (${view}) Tj`, "ET");
  });
  ops.push("BT", `/F1 8 Tf 1 0 0 1 48 36 Tm (${esc(footer)}) Tj`, "ET");
  return ops;
}

/** Baseline or progressive JPEG size, or null if the bytes are not a JPEG. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1] ?? 0;
    if (marker === 0xd9 || marker === 0xda) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      i += 2;
      continue;
    }
    const length = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
    if (length < 2 || i + 2 + length > bytes.length) return null;
    const startOfFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (startOfFrame) {
      const height = ((bytes[i + 5] ?? 0) << 8) | (bytes[i + 6] ?? 0);
      const width = ((bytes[i + 7] ?? 0) << 8) | (bytes[i + 8] ?? 0);
      if (width < 1 || height < 1) return null;
      return { width, height };
    }
    i += 2 + length;
  }
  return null;
}

type BuiltPage = { ops: string[]; photo: PdfPhoto | null };

export function buildCasePdf(input: PdfReportInput): Uint8Array {
  const footer = `Plumbline: Origin Point. Measurement and documentation aid. Not courtroom evidence.  ${APP_VERSION}  ${input.packageSha256}`;
  const file = input.file;
  const examiner = file.people.find((person) => person.role === "examiner");
  const cover = [
    "Measurement and documentation aid. Not courtroom evidence.",
    `Case ${file.caseNumber}`,
    `Agency ${file.agency}`,
    `Address ${file.address}`,
    `Examiner ${examiner?.name ?? "—"}  ${examiner?.badge ?? ""}`,
    `Contributors ${file.people.filter((person) => person.role === "contributor").map((person) => person.name).join(", ") || "none"}`,
    `App ${APP_VERSION}`,
    `Model ${MODEL_VERSION}`,
    `Generated ${new Date().toISOString()}`,
    "This report records measurements. It states no cause, no weapon, and no person.",
  ];
  const pages: BuiltPage[] = [{ ops: textPage("Plumbline: Origin Point", cover.flatMap((line) => wrap(line)), footer), photo: null }];
  for (const stain of file.stains) {
    const photo = input.photos?.find((item) => item.stainId === stain.id) ?? null;
    const body = [
      `Stain ${stain.id}`,
      `Photo SHA-256 ${stain.photoSha256 ?? "no photograph"}`,
      photo ? "Photograph thumbnail is on this page. The stored file is hashed and is not drawn on." : stain.photoSha256 ? "Photograph is stored. A thumbnail is included only for a JPEG." : "No photograph.",
      stain.scale ? `Scale ${shown(stain.scale.knownMm, 1)} mm over ${shown(Math.hypot(stain.scale.x2 - stain.scale.x1, stain.scale.y2 - stain.scale.y1), 1)} px, confirmed by ${stain.scale.confirmedBy}` : "Scale not confirmed",
      `Width ${shown(stain.widthMm, 2)} mm   Length ${shown(stain.lengthMm, 2)} mm`,
      stain.widthMm != null && stain.lengthMm != null && Number.isFinite(stain.widthMm) && Number.isFinite(stain.lengthMm) && stain.lengthMm !== 0 ? `W/L ${shown(stain.widthMm / stain.lengthMm, 3)}` : "W/L —",
      `Alpha ${shown(stain.invalid ? null : stain.alphaDeg, 1)} deg   Gamma ${shown(stain.gammaDeg, 1)} deg`,
      `Uncertainty width ${shown(stain.uncertainty.widthMm, 2)} mm, length ${shown(stain.uncertainty.lengthMm, 2)} mm, direction ${shown(stain.uncertainty.gammaDeg, 1)} deg, position ${shown(stain.uncertainty.positionM, 3)} m`,
      `Placement ${stain.surface}  x ${shown(stain.x, 3)} m  y ${shown(stain.y, 3)} m  z ${shown(stain.z, 3)} m`,
      stain.label ? `Label ${stain.label} entered by ${stain.labeledBy}` : "No pattern label",
      stain.note ? `Note ${stain.note}` : "No note",
    ];
    const ops = textPage(stain.id, body.flatMap((line) => wrap(line)), footer, photo ? 230 : 64);
    if (photo) ops.push("q", "180 0 0 130 48 80 cm", "/Im0 Do", "Q");
    pages.push({ ops, photo });
  }
  pages.push({ ops: originPage(input, footer), photo: null });
  pages.push({
    ops: textPage(
      "Assumptions and limits",
      [
        "sin alpha = W/L, measured from the surface. The tail is not part of the ellipse.",
        "Strings ignore gravity and drag and tend to place the source too high.",
        "Curved paths are computed only when a drop diameter was measured.",
        "The region is the central 95 percent of refits. It is not a probability that an event occurred.",
        "The app does not classify pattern cause and does not identify a weapon or a person.",
        "Laan et al. 2014 and 2015. Attinger et al. 2019. Hicklin et al. 2021.",
      ].flatMap((line) => wrap(line)),
      footer,
    ),
    photo: null,
  });
  const custody = file.custody.length
    ? file.custody.flatMap((entry) => wrap(`${entry.at}  ${entry.releasedBy} to ${entry.receivedBy}. ${entry.purpose}. ${entry.method}. ${entry.notes}`))
    : ["No custody entries."];
  pages.push({ ops: textPage("Chain of custody", custody, footer), photo: null });
  const audit = file.audit.flatMap((event) => wrap(`${event.seq}. ${event.at} ${event.actor} ${event.action} ${event.hash.slice(0, 12)}`));
  pages.push({ ops: textPage("Audit log", audit.length ? audit : ["No audit events."], footer), photo: null });

  const imageCount = pages.filter((page) => page.photo).length;
  const fontId = 3 + pages.length * 2 + imageCount;
  const objects: { head: string; body?: Uint8Array; tail?: string }[] = [];
  const kids: string[] = [];
  let id = 3;
  for (const page of pages) {
    const content = `${page.ops.join("\n")}\n`;
    const contentId = id + 1;
    const imageId = page.photo ? id + 2 : 0;
    const xobject = page.photo ? ` /XObject << /Im0 ${imageId} 0 R >>` : "";
    kids.push(`${id} 0 R`);
    objects.push({
      head: `${id} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >>${xobject} >> >> endobj\n`,
    });
    objects.push({ head: `${contentId} 0 obj << /Length ${content.length} >> stream\n${content}\nendstream endobj\n` });
    if (page.photo) {
      objects.push({
        head: `${imageId} 0 obj << /Type /XObject /Subtype /Image /Width ${page.photo.width} /Height ${page.photo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.photo.jpeg.length} >> stream\n`,
        body: page.photo.jpeg,
        tail: "\nendstream endobj\n",
      });
      id += 3;
    } else id += 2;
  }
  objects.push({ head: `${fontId} 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n` });

  const chunks: Uint8Array[] = [];
  let size = 0;
  const push = (text: string) => {
    const bytes = new TextEncoder().encode(text);
    chunks.push(bytes);
    size += bytes.length;
  };
  const pushRaw = (bytes: Uint8Array) => {
    chunks.push(bytes);
    size += bytes.length;
  };
  push("%PDF-1.4\n");
  const offsets = [0];
  const pushObject = (write: () => void) => {
    offsets.push(size);
    write();
  };
  pushObject(() => push("1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n"));
  pushObject(() => push(`2 0 obj << /Type /Pages /Count ${pages.length} /Kids [${kids.join(" ")}] >> endobj\n`));
  for (const object of objects) {
    pushObject(() => {
      push(object.head);
      if (object.body) pushRaw(object.body);
      if (object.tail) push(object.tail);
    });
  }
  const xref = size;
  let trailer = `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) trailer += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  trailer += `trailer << /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  push(trailer);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function pdfPlainText(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

/** A copy whose buffer is a plain ArrayBuffer, so Blob accepts it. */
export function pdfBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(bytes.byteLength);
  const copy = new Uint8Array(buffer);
  copy.set(bytes);
  return copy;
}
