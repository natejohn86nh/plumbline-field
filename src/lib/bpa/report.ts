import { cm, miss, type Reconstruction, type Stain } from "./model";
import type { Vec3 } from "./physics";

export function buildReport(input: {
  title: string;
  note: string;
  volumeMode: "known" | "unknown";
  stains: Stain[];
  rec: Reconstruction;
  trueOrigin: Vec3 | null;
}): string {
  const { rec, trueOrigin } = input;
  const lines: string[] = [
    "Plumbline: Origin Point — bloodstain physics note",
    "Training and education. Not a forensic report. Not for court. Not an identification.",
    "",
    input.title,
    input.note,
    "",
    `Volume: ${input.volumeMode === "known" ? "diameter taken from the stain record" : "diameter unknown, assumed near 2 mm for the nominal fit"}`,
    "",
    "Assumptions",
    ...rec.assumptions.map((item) => `- ${item}`),
    "",
    "Stains",
  ];
  for (const stain of input.stains) {
    const fit = rec.fits.find((item) => item.id === stain.id);
    lines.push(
      `- ${stain.id}: x ${stain.x.toFixed(3)} m, height ${stain.z.toFixed(3)} m, W ${stain.widthMm.toFixed(2)} mm, L ${stain.lengthMm.toFixed(2)} mm, γ ${stain.gammaDeg.toFixed(1)}°, D0 ${stain.d0Mm?.toFixed(2) ?? "unknown"} mm` +
        (fit
          ? `; α ${fit.alphaDeg.toFixed(1)}°; speed ${fit.speed ? `${fit.speed.toFixed(2)} m/s` : "not solved"}; We ${fit.we ? fit.we.toFixed(0) : "—"}; Re ${fit.re ? fit.re.toFixed(0) : "—"}`
          : ""),
    );
    if (fit?.note) lines.push(`  note: ${fit.note}`);
  }
  lines.push("", "Fitted regions (where the paths come closest — not a person)");
  lines.push(`- Straight strings: ${point(rec.stringOrigin?.point)}  residual ${cm(rec.stringOrigin?.rms ?? null)}`);
  lines.push(`- Gravity, no drag: ${point(rec.gravityOrigin?.point)}  residual ${cm(rec.gravityOrigin?.rms ?? null)}`);
  lines.push(`- Gravity and drag: ${point(rec.fullOrigin?.point)}  residual ${cm(rec.fullOrigin?.rms ?? null)}`);
  if (trueOrigin) {
    lines.push("");
    lines.push(`Known release in this synthetic set: ${point(trueOrigin)}`);
    lines.push(`Miss, strings: ${cm(miss(trueOrigin, rec.stringOrigin))}`);
    lines.push(`Miss, gravity: ${cm(miss(trueOrigin, rec.gravityOrigin))}`);
    lines.push(`Miss, gravity+drag: ${cm(miss(trueOrigin, rec.fullOrigin))}`);
    lines.push(
      "If gravity+drag lands on the release point, that is because this pattern was thrown with the same equations. On laboratory blood the published residual was still on the order of centimetres (Laan et al. 2015).",
    );
  } else {
    lines.push("No known release is stored. Do not read the fit as something that happened.");
  }
  if (rec.cloudStd) {
    lines.push(
      "",
      `Scatter of refits under measurement noise (1 sd): x ${cm(rec.cloudStd.x)}, distance ${cm(rec.cloudStd.y)}, height ${cm(rec.cloudStd.z)}.`,
      "This is not a 99% probability volume. Attinger et al. 2019 reported reconstruction errors under 10 cm on eight patterns, and the known origin was not always inside the region they assigned 99% probability.",
    );
  }
  lines.push(
    "",
    "What this note refuses",
    "- It does not name a person, a hand, a height, or a weapon.",
    "- It does not turn stains into a film of a crime.",
    "- Classification of pattern type is a separate, human, error-prone step (Hicklin et al. 2021: 11.2% of classification responses were wrong where the cause was known).",
    "",
    "Sources used in the arithmetic: Laan et al., Sci. Rep. 5, 11461 (2015); Laan et al., Phys. Rev. Applied 2, 044018 (2014); Attinger et al., Forensic Sci. Int. 298, 323 (2019); Hicklin et al., Forensic Sci. Int. 325, 110856 (2021); NAS, Strengthening Forensic Science in the United States (2009).",
    "Published sets not fitted stain by stain: Attinger et al., Data in Brief 18, 648 (2018), 61 beating spatters; Attinger et al., Data in Brief 22, 269 (2019), 68 gunshot backspatters; Siu et al., J. Forensic Sci. 62, 1166 (2017), 72 patterns; Attinger, Forensic Sci. Int. 298, 97 (2019), >5 million trajectories.",
    "Police reports and case photographs were not used.",
  );
  return lines.join("\n");
}

function point(p: Vec3 | null | undefined): string {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return "not fit";
  return `(x ${p.x.toFixed(2)} m, ${p.y.toFixed(2)} m from the wall, height ${p.z.toFixed(2)} m)`;
}
