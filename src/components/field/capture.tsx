import { useEffect, useRef, useState } from "react";
import { axesFromEllipse, defaultUncertainty, mmPerPx, pixelSpan } from "@/lib/field/integrity";
import { formatMeasure } from "@/lib/field/numbers";
import type { EllipseRecord, ScaleRecord, Uncertainty } from "@/lib/field/types";

type ImageInfo = { url: string; width: number; height: number; bytes: ArrayBuffer | null };

export type CaptureSave = {
  bytes: ArrayBuffer | null;
  scale: ScaleRecord;
  ellipse: EllipseRecord;
  widthMm: number;
  lengthMm: number;
  alphaDeg: number;
  gammaDeg: number;
  invalid: boolean;
  uncertainty: Uncertainty;
};

type Props = {
  actor: string;
  existing: ImageInfo | null;
  scale: ScaleRecord | null;
  ellipse: EllipseRecord | null;
  uncertainty: Uncertainty;
  onSave: (result: CaptureSave) => void;
  onCancel: () => void;
};

export function StainCapture({ actor, existing, scale, ellipse, uncertainty, onSave, onCancel }: Props) {
  const [image, setImage] = useState<ImageInfo | null>(existing);
  const [a, setA] = useState({ x: scale?.x1 ?? 40, y: scale?.y1 ?? 40 });
  const [b, setB] = useState({ x: scale?.x2 ?? 180, y: scale?.y2 ?? 40 });
  const [knownMm, setKnownMm] = useState(scale?.knownMm ?? 10);
  const [confirmed, setConfirmed] = useState(scale);
  const [ell, setEll] = useState<EllipseRecord>(
    ellipse ?? { cx: 160, cy: 180, majorPx: 70, minorPx: 36, gammaDeg: 12 },
  );
  const [unc, setUnc] = useState(uncertainty);
  const drag = useRef<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (existing) setImage(existing);
  }, [existing?.url, existing?.width, existing?.height]);

  const span = pixelSpan(a.x, a.y, b.x, b.y);
  const liveScale = mmPerPx(span, knownMm);
  const metrics = confirmed ? axesFromEllipse(ell, confirmed.mmPerPx) : null;

  function point(event: React.PointerEvent) {
    const svg = svgRef.current;
    if (!svg || !image) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * image.width,
      y: ((event.clientY - rect.top) / rect.height) * image.height,
    };
  }

  function onFile(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const bytes = reader.result as ArrayBuffer;
      const url = URL.createObjectURL(new Blob([bytes], { type: file.type || "image/jpeg" }));
      const img = new Image();
      img.onload = () => {
        setImage({ url, width: img.naturalWidth, height: img.naturalHeight, bytes });
        setA({ x: img.naturalWidth * 0.15, y: img.naturalHeight * 0.12 });
        setB({ x: img.naturalWidth * 0.55, y: img.naturalHeight * 0.12 });
        setEll({
          cx: img.naturalWidth * 0.5,
          cy: img.naturalHeight * 0.55,
          majorPx: img.naturalWidth * 0.12,
          minorPx: img.naturalWidth * 0.06,
          gammaDeg: 0,
        });
        setConfirmed(null);
      };
      img.src = url;
    };
    reader.readAsArrayBuffer(file);
  }

  function move(event: React.PointerEvent) {
    if (!drag.current) return;
    const p = point(event);
    if (drag.current === "a") setA(p);
    if (drag.current === "b") setB(p);
    if (drag.current === "center") setEll((prev) => ({ ...prev, cx: p.x, cy: p.y }));
    if (drag.current === "major") {
      setEll((prev) => {
        const dx = p.x - prev.cx;
        const dy = p.y - prev.cy;
        const gammaDeg = (Math.atan2(dx, dy) * 180) / Math.PI;
        return { ...prev, majorPx: Math.max(8, Math.hypot(dx, dy)), gammaDeg };
      });
    }
    if (drag.current === "minor") {
      setEll((prev) => {
        const rad = (prev.gammaDeg * Math.PI) / 180;
        const nx = Math.cos(rad);
        const ny = -Math.sin(rad);
        const minorPx = Math.abs((p.x - prev.cx) * nx + (p.y - prev.cy) * ny);
        return { ...prev, minorPx: Math.max(4, minorPx) };
      });
    }
  }

  const rad = (ell.gammaDeg * Math.PI) / 180;
  const major = { x: ell.cx + Math.sin(rad) * ell.majorPx, y: ell.cy + Math.cos(rad) * ell.majorPx };
  const minor = { x: ell.cx + Math.cos(rad) * ell.minorPx, y: ell.cy - Math.sin(rad) * ell.minorPx };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <label className="inline-flex min-h-14 flex-1 cursor-pointer items-center justify-center rounded-lg bg-brass px-4 text-base font-medium text-brass-ink">
          Take or choose photo
          <input
            className="sr-only"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(event) => onFile(event.target.files?.[0])}
          />
        </label>
        <button
          type="button"
          className="min-h-14 rounded-lg border border-line px-4 text-base"
          onClick={() => {
            void import("@/lib/field/native").then(async (native) => {
              const photo = await native.takeRearPhoto();
              if (!photo) return;
              const url = URL.createObjectURL(new Blob([photo.bytes], { type: photo.type }));
              const img = new Image();
              img.onload = () => {
                setImage({ url, width: img.naturalWidth, height: img.naturalHeight, bytes: photo.bytes });
                setA({ x: img.naturalWidth * 0.15, y: img.naturalHeight * 0.12 });
                setB({ x: img.naturalWidth * 0.55, y: img.naturalHeight * 0.12 });
                setEll({
                  cx: img.naturalWidth * 0.5,
                  cy: img.naturalHeight * 0.55,
                  majorPx: img.naturalWidth * 0.12,
                  minorPx: img.naturalWidth * 0.06,
                  gammaDeg: 0,
                });
                setConfirmed(null);
              };
              img.src = url;
            });
          }}
        >
          Rear camera
        </button>
        <button type="button" className="min-h-14 rounded-lg border border-line px-4 text-base" onClick={onCancel}>
          Back
        </button>
      </div>
      <p className="text-sm leading-6 text-muted">
        Put an L scale in the frame. Mark a known distance on it, confirm that reading, then fit the ellipse to the stain body. The tail stays outside the ellipse. The stored photo is never drawn on.
      </p>
      {!image && <p className="rounded-lg border border-line px-4 py-6 text-base">No photo yet. A measurement without a confirmed scale is refused.</p>}
      {image && (
        <div className="relative w-full" style={{ aspectRatio: `${image.width} / ${image.height}` }}>
          <img src={image.url} alt="Stain photograph, unmarked" className="absolute inset-0 h-full w-full rounded-lg object-fill" />
          <svg
            ref={svgRef}
            className="field-canvas absolute inset-0 h-full w-full"
            viewBox={`0 0 ${image.width} ${image.height}`}
            onPointerMove={move}
            onPointerUp={() => (drag.current = null)}
            onPointerLeave={() => (drag.current = null)}
          >
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#d4b072" strokeWidth={Math.max(2, image.width / 180)} />
            <circle cx={a.x} cy={a.y} r={image.width / 28} fill="#d4b072" onPointerDown={() => (drag.current = "a")} />
            <circle cx={b.x} cy={b.y} r={image.width / 28} fill="#d4b072" onPointerDown={() => (drag.current = "b")} />
            {confirmed && (
              <g>
                <ellipse
                  cx={ell.cx}
                  cy={ell.cy}
                  rx={ell.majorPx}
                  ry={ell.minorPx}
                  transform={`rotate(${90 - ell.gammaDeg} ${ell.cx} ${ell.cy})`}
                  fill="none"
                  stroke="#c45448"
                  strokeWidth={Math.max(2, image.width / 200)}
                />
                <circle cx={ell.cx} cy={ell.cy} r={image.width / 32} fill="#ece7db" onPointerDown={() => (drag.current = "center")} />
                <circle cx={major.x} cy={major.y} r={image.width / 30} fill="#c45448" onPointerDown={() => (drag.current = "major")} />
                <circle cx={minor.x} cy={minor.y} r={image.width / 30} fill="#ece7db" onPointerDown={() => (drag.current = "minor")} />
              </g>
            )}
          </svg>
        </div>
      )}
      {image && !confirmed && (
        <div className="space-y-3 rounded-lg border border-line p-4">
          <label className="block text-sm text-muted" htmlFor="known-mm">
            Known distance on the scale, millimetres
          </label>
          <input
            id="known-mm"
            className="min-h-14 w-full rounded-lg border border-line bg-surface px-3 text-lg"
            inputMode="decimal"
            value={knownMm}
            onChange={(event) => setKnownMm(Number(event.target.value))}
          />
          <p className="text-base">
            {liveScale ? `${formatMeasure(liveScale, 4, " mm")} per pixel over ${formatMeasure(span, 0, " pixels")}.` : "The two brass handles have to be apart."}
          </p>
          <button
            type="button"
            className="min-h-14 w-full rounded-lg bg-brass text-base font-medium text-brass-ink disabled:opacity-40"
            disabled={!liveScale}
            onClick={() => {
              if (!liveScale) return;
              const next: ScaleRecord = {
                x1: a.x,
                y1: a.y,
                x2: b.x,
                y2: b.y,
                knownMm,
                mmPerPx: liveScale,
                confirmedBy: actor,
                confirmedAt: new Date().toISOString(),
              };
              setConfirmed(next);
              setUnc(defaultUncertainty(liveScale));
            }}
          >
            Confirm scale
          </button>
        </div>
      )}
      {confirmed && metrics && (
        <div className="space-y-3">
          <p className="text-base leading-6">
            Width {formatMeasure(metrics.widthMm, 2, " mm")}, length {formatMeasure(metrics.lengthMm, 2, " mm")}, W/L{" "}
            {Number.isFinite(metrics.lengthMm) && metrics.lengthMm !== 0 ? formatMeasure(metrics.widthMm / metrics.lengthMm, 3) : "—"}, α {metrics.invalid ? "invalid" : formatMeasure(metrics.alphaDeg, 1, "°")}, γ{" "}
            {formatMeasure(metrics.gammaDeg, 1, "°")}.
          </p>
          {metrics.invalid && (
            <p className="text-base text-oxide">Width is greater than length. That ellipse cannot be an impact angle. Drag the red handle out past the white one.</p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Num label="Width uncertainty, mm" value={unc.widthMm} onChange={(widthMm) => setUnc({ ...unc, widthMm })} />
            <Num label="Length uncertainty, mm" value={unc.lengthMm} onChange={(lengthMm) => setUnc({ ...unc, lengthMm })} />
            <Num label="Direction uncertainty, °" value={unc.gammaDeg} onChange={(gammaDeg) => setUnc({ ...unc, gammaDeg })} />
          </div>
          <button
            type="button"
            className="min-h-14 w-full rounded-lg bg-brass text-base font-medium text-brass-ink disabled:opacity-40"
            disabled={metrics.invalid}
            onClick={() =>
              onSave({
                bytes: image?.bytes ?? null,
                scale: confirmed,
                ellipse: ell,
                widthMm: metrics.widthMm,
                lengthMm: metrics.lengthMm,
                alphaDeg: metrics.alphaDeg,
                gammaDeg: metrics.gammaDeg,
                invalid: metrics.invalid,
                uncertainty: unc,
              })
            }
          >
            Save measurement
          </button>
          <button type="button" className="min-h-12 text-base text-muted" onClick={() => setConfirmed(null)}>
            Correct the scale
          </button>
        </div>
      )}
    </div>
  );
}

function Num({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="block text-sm text-muted">
      {label}
      <input
        className="mt-1 min-h-14 w-full rounded-lg border border-line bg-surface px-3 text-lg text-fg"
        inputMode="decimal"
        value={Number.isFinite(value) ? value : 0}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}
