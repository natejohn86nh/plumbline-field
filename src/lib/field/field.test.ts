import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runSameModelCheck, syntheticLaanStains } from "./bench.ts";
import { openCase } from "./case.ts";
import { cmToMeters, fitReadout, metersToCm, nearlyParallel, PARALLEL_NOTE, placementFromForm, SINGLE_NOTE } from "./numbers.ts";
import { buildCasePdf, pdfPlainText } from "./pdf.ts";
import { planMarkup } from "./plan.ts";
import { auditChange } from "./case.ts";
import { axesFromEllipse, defaultUncertainty, impactFromAxes, mmPerPx, pixelSpan, sealEvent, verifyChain } from "./integrity.ts";
import { regionOfOrigin } from "./region.ts";

describe("angle and scale", () => {
  it("recovers 30 degrees from W/L = 1/2", () => {
    const angle = impactFromAxes(5, 10);
    assert.equal(angle.invalid, false);
    assert.ok(Math.abs(angle.alphaDeg - 30) < 1e-9);
  });

  it("rejects a width greater than length", () => {
    assert.equal(impactFromAxes(10, 5).invalid, true);
  });

  it("calibrates a confirmed scale and refuses a zero span", () => {
    assert.equal(mmPerPx(pixelSpan(0, 0, 100, 0), 10), 0.1);
    assert.equal(mmPerPx(0, 10), null);
    const size = axesFromEllipse({ cx: 0, cy: 0, majorPx: 50, minorPx: 25, gammaDeg: 0 }, 0.1);
    assert.ok(Math.abs(size.lengthMm - 10) < 1e-9);
    assert.ok(Math.abs(size.widthMm - 5) < 1e-9);
    assert.equal(size.invalid, false);
  });

  it("sets a default uncertainty from two pixels of the scale", () => {
    const uncertainty = defaultUncertainty(0.05);
    assert.equal(uncertainty.widthMm, 0.1);
    assert.equal(uncertainty.gammaDeg, 2);
  });
});

describe("audit chain", () => {
  it("verifies a chain and detects a changed value", async () => {
    const first = await sealEvent("GENESIS", 1, "2026-11-16T00:00:00Z", "Ada", "opened", null, { n: 1 });
    const second = await sealEvent(first.hash, 2, "2026-11-16T00:01:00Z", "Ada", "measured", { w: 4 }, { w: 4.2 });
    assert.equal(await verifyChain([first, second]), true);
    const tampered = { ...second, after: JSON.stringify({ w: 9 }) };
    assert.equal(await verifyChain([first, tampered]), false);
  });
});

describe("same-model bench", () => {
  it("puts the string farther from the known release than drag", () => {
    const report = runSameModelCheck();
    assert.ok(Math.abs(report.reference.we - 562) < 1);
    assert.ok(Math.abs(report.reference.re - 1688) < 2);
    assert.ok(report.reversalMm < 5);
    assert.ok(report.stainCount >= 3);
    assert.ok(report.stringMissCm != null && report.dragMissCm != null);
    assert.ok(report.stringMissCm > report.dragMissCm);
    assert.ok(report.stringHeightCm != null && report.stringHeightCm > 63.7);
    assert.ok(report.dragHeightCm != null && Math.abs(report.dragHeightCm - 63.7) < 2);
  });

  it("builds a drag region when every wall stain has a diameter", () => {
    const { stains, trueOrigin } = syntheticLaanStains();
    const region = regionOfOrigin(stains, { samples: 8, seed: 3 });
    assert.equal(region.used, stains.length);
    assert.ok(region.dragFit);
    assert.ok(region.cloud.length >= 4);
    const drag = region.dragFit;
    const strings = region.stringFit;
    if (!drag || !strings) throw new Error("expected both fits");
    const dragMiss = Math.hypot(drag.point.x - trueOrigin.x, drag.point.y - trueOrigin.y, drag.point.z - trueOrigin.z);
    const stringMiss = Math.hypot(strings.point.x - trueOrigin.x, strings.point.y - trueOrigin.y, strings.point.z - trueOrigin.z);
    assert.ok(dragMiss < stringMiss);
  });
});

describe("numbers and guards", () => {
  it("round-trips tape centimetres and refuses an empty left/right", () => {
    for (const cm of [0, 1, -40, 12, 12.5, 90, 240]) {
      assert.equal(metersToCm(cmToMeters(cm)), cm);
    }
    const placed = placementFromForm({ surface: "wall", across: "12.5", out: "", height: "90" });
    assert.equal(placed.ok, true);
    if (placed.ok) {
      assert.equal(metersToCm(placed.x), 12.5);
      assert.equal(placed.y, 0);
      assert.equal(metersToCm(placed.z), 90);
      assert.equal(JSON.parse(JSON.stringify(placed)).x, placed.x);
    }
    const empty = placementFromForm({ surface: "wall", across: "", out: "", height: "90" });
    assert.equal(empty.ok, false);
  });

  it("does not emit NaN for one stain, parallel stains, or zero uncertainty", () => {
    const { stains } = syntheticLaanStains();
    const one = regionOfOrigin([stains[0]!], { samples: 4, seed: 1 });
    assert.equal(one.stringFit, null);
    assert.equal(one.note, SINGLE_NOTE);
    assert.equal(containsNaN(one), false);

    const parallel = stains.slice(0, 2).map((stain) => ({ ...stain, gammaDeg: 0, alphaDeg: 30, widthMm: 4, lengthMm: 8 }));
    const parallelRegion = regionOfOrigin(parallel, { samples: 4, seed: 2 });
    assert.equal(nearlyParallel(parallelRegion.stringPaths), true);
    assert.equal(parallelRegion.note, PARALLEL_NOTE);
    assert.equal(parallelRegion.stringFit, null);
    assert.equal(parallelRegion.cloud.length, 0);
    assert.equal(fitReadout(parallelRegion.stringFit), "Not computed");
    assert.equal(fitReadout({ point: { x: Number.NaN, y: 1, z: 1 } }), "Not computed");
    assert.equal(containsNaN(parallelRegion), false);

    const tight = stains.map((stain) => ({ ...stain, uncertainty: { widthMm: 0, lengthMm: 0, gammaDeg: 0, positionM: 0 } }));
    const zero = regionOfOrigin(tight, { samples: 4, seed: 4 });
    assert.equal(containsNaN(zero), false);
    assert.ok(zero.dragFit);
  });
});

describe("custody, pdf, and the flat drawing", () => {
  it("puts a custody entry on the hash chain", async () => {
    const file = await openCase({
      kind: "casework",
      caseNumber: "24-100",
      agency: "Example",
      address: "1 Main",
      examiner: { name: "Ada", badge: "A1", role: "examiner" },
      at: "2026-11-16T18:00:00.000Z",
    });
    const entry = { at: "2026-11-16T19:00:00.000Z", releasedBy: "Ada", receivedBy: "Bea", purpose: "review", method: "in person", notes: "" };
    const next = await auditChange({ ...file, custody: [entry] }, "Ada", "custody entry", null, entry, entry.at);
    assert.equal(next.custody.length, 1);
    assert.equal(await verifyChain(next.audit), true);
    const tampered = { ...next, audit: next.audit.map((event, index) => (index === 1 ? { ...event, after: "\"changed\"" } : event)) };
    assert.equal(await verifyChain(tampered.audit), false);
  });

  it("writes every stain and the package hash into the PDF", () => {
    const { stains } = syntheticLaanStains();
    const hash = "abc123packagehash";
    const bytes = buildCasePdf({
      file: {
        id: "1",
        kind: "casework",
        caseNumber: "24-100",
        agency: "Example",
        address: "1 Main",
        createdAt: "2026-11-16T18:00:00.000Z",
        clockNote: "Device clock",
        gps: null,
        people: [{ name: "Ada", badge: "A1", role: "examiner" }],
        stains,
        audit: [],
        custody: [{ at: "2026-11-16T19:00:00.000Z", releasedBy: "Ada", receivedBy: "Bea", purpose: "review", method: "in person", notes: "sealed" }],
        trueOrigin: null,
      },
      packageSha256: hash,
      note: "Strings sit high.",
      methods: [{ name: "Strings", line: "not computed" }],
      strokes: [],
      cloud: [],
    });
    const text = pdfPlainText(bytes);
    assert.ok(text.startsWith("%PDF"));
    for (const stain of stains) assert.ok(text.includes(stain.id));
    assert.ok(text.includes(hash));
    assert.ok(text.includes("Measurement and documentation aid"));
    assert.ok(text.includes("Plumbline: Origin Point"));
    assert.ok(text.includes("Ada"));
    assert.equal(text.includes("NaN"), false);
  });

  it("writes the parallel-string message into the PDF and does not write NaN", () => {
    const { stains } = syntheticLaanStains();
    const parallel = stains.slice(0, 2).map((stain) => ({ ...stain, gammaDeg: 0, alphaDeg: 30, widthMm: 4, lengthMm: 8 }));
    const region = regionOfOrigin(parallel, { samples: 4, seed: 2 });
    const bytes = buildCasePdf({
      file: {
        id: "1",
        kind: "casework",
        caseNumber: "24-200",
        agency: "Example",
        address: "1 Main",
        createdAt: "2026-11-16T18:00:00.000Z",
        clockNote: "Device clock",
        gps: null,
        people: [{ name: "Ada", badge: "A1", role: "examiner" }],
        stains: parallel,
        audit: [],
        custody: [],
        trueOrigin: null,
      },
      packageSha256: "parallelhash",
      note: region.note,
      methods: [
        { name: "Strings", line: fitReadout(region.stringFit) },
        { name: "Gravity", line: fitReadout(region.gravityFit) },
        { name: "Gravity and drag", line: fitReadout(region.dragFit) },
      ],
      strokes: region.stringPaths.map((pts) => ({ kind: "string" as const, pts })),
      cloud: region.cloud,
    });
    const text = pdfPlainText(bytes);
    assert.equal(region.note, PARALLEL_NOTE);
    assert.ok(text.includes("nearly parallel"));
    assert.ok(text.includes("don't converge"));
    assert.ok(text.includes("Not computed"));
    assert.ok(text.includes("Plumbline: Origin Point"));
    assert.equal(text.includes("NaN"), false);
  });

  it("draws a flat front view with the stain and the grid", () => {
    const svg = planMarkup({
      view: "front",
      stains: [{ id: "S9", x: 0.2, y: 0, z: 1 }],
      strokes: [{ kind: "string", pts: [{ x: 0.2, y: 0, z: 1 }, { x: 0.2, y: 1, z: 1.4 }] }],
      cloud: [{ x: 0, y: 0.8, z: 1.2 }, { x: 0.1, y: 1, z: 1.3 }],
      truth: null,
    });
    assert.ok(svg.includes("<svg"));
    assert.ok(svg.includes("S9"));
    assert.ok(svg.includes("20 cm grid"));
    assert.ok(svg.includes("front") || svg.includes("Front"));
  });
});

function containsNaN(value: unknown): boolean {
  if (typeof value === "number") return !Number.isFinite(value);
  if (Array.isArray(value)) return value.some(containsNaN);
  if (value && typeof value === "object") return Object.values(value).some(containsNaN);
  return false;
}
