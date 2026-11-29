import { sealEvent } from "./integrity.ts";
import { syntheticLaanStains } from "./bench.ts";
import type { CaseFile, Person, Stain } from "./types";

export function blankStain(id: string): Stain {
  return {
    id,
    photoId: null,
    photoSha256: null,
    scale: null,
    ellipse: null,
    widthMm: null,
    lengthMm: null,
    alphaDeg: null,
    gammaDeg: null,
    invalid: false,
    uncertainty: { widthMm: 0.2, lengthMm: 0.2, gammaDeg: 2, positionM: 0.01 },
    surface: "wall",
    x: 0,
    y: 0,
    z: 1,
    positionConfirmed: false,
    d0Mm: null,
    label: "",
    labeledBy: "",
    note: "",
  };
}

export async function openCase(input: {
  kind: CaseFile["kind"];
  caseNumber: string;
  agency: string;
  address: string;
  examiner: Person;
  at: string;
}): Promise<CaseFile> {
  const file: CaseFile = {
    id: crypto.randomUUID(),
    kind: input.kind,
    caseNumber: input.caseNumber,
    agency: input.agency,
    address: input.address,
    createdAt: input.at,
    clockNote: "Device clock. This browser cannot read GPS time.",
    gps: null,
    people: [{ ...input.examiner, role: "examiner" }],
    stains: [],
    audit: [],
    custody: [],
    trueOrigin: null,
  };
  file.audit.push(
    await sealEvent("GENESIS", 1, input.at, input.examiner.name, "case opened", null, {
      caseNumber: file.caseNumber,
      kind: file.kind,
    }),
  );
  return file;
}

export async function openTraining(at: string): Promise<CaseFile> {
  const { stains, trueOrigin } = syntheticLaanStains();
  const file = await openCase({
    kind: "training",
    caseNumber: "TRAINING-LAAN",
    agency: "Training sandbox",
    address: "Not a scene",
    examiner: { name: "Training", badge: "—", role: "examiner" },
    at,
  });
  file.trueOrigin = trueOrigin;
  file.stains = stains;
  file.audit.push(
    await sealEvent(file.audit.at(-1)!.hash, file.audit.length + 1, at, "Training", "synthetic stains loaded", null, {
      count: stains.length,
      trueOrigin,
      note: "Same-model stains. Not the laboratory photographs.",
    }),
  );
  return file;
}

export async function auditChange(
  file: CaseFile,
  actor: string,
  action: string,
  before: unknown,
  after: unknown,
  at: string,
): Promise<CaseFile> {
  const prev = file.audit.at(-1)?.hash ?? "GENESIS";
  const event = await sealEvent(prev, file.audit.length + 1, at, actor, action, before, after);
  return { ...file, audit: [...file.audit, event] };
}
