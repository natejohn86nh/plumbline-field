import { useEffect, useMemo, useState } from "react";
import { APP_VERSION, ASSUMPTIONS, MODEL_VERSION, type CaseFile, type PatternLabel, type Person, type Stain, type Surface, type View } from "@/lib/field/types";
import { verifyChain, stableString, sha256Hex } from "@/lib/field/integrity";
import { PUBLISHED, runSameModelCheck, type BenchReport } from "@/lib/field/bench";
import { regionOfOrigin, type RegionResult } from "@/lib/field/region";
import { auditChange, blankStain, openCase, openTraining } from "@/lib/field/case";
import { createVault, getPhoto, lockVault, putPhoto, saveCases, unlockVault, vaultExists } from "@/lib/field/vault";
import { fitReadout, formatMeasure, metersToCm, PARALLEL_NOTE, parseCm, placementFromForm, SINGLE_NOTE } from "@/lib/field/numbers";
import { buildCasePdf, jpegSize, pdfBytes } from "@/lib/field/pdf";
import { StainCapture, type CaptureSave } from "./capture";
import { FieldStage, type StageView, type SurfaceHit } from "./stage";

const LABELS: { id: PatternLabel; name: string }[] = [
  { id: "", name: "No label" },
  { id: "impact", name: "Impact" },
  { id: "cast-off", name: "Cast-off" },
  { id: "transfer", name: "Transfer" },
  { id: "other", name: "Other" },
];

export function FieldApp() {
  const [booted, setBooted] = useState(false);
  const [hasVault, setHasVault] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [cases, setCases] = useState<CaseFile[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [view, setView] = useState<View>("list");
  const [phrase, setPhrase] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stainId, setStainId] = useState<string | null>(null);
  const [actor, setActor] = useState("");
  const [contrast, setContrast] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoSize, setPhotoSize] = useState({ width: 1, height: 1 });
  const [stageView, setStageView] = useState<StageView>("front");
  const [plan, setPlan] = useState(false);
  const [chainOk, setChainOk] = useState<boolean | null>(null);
  const [bench, setBench] = useState<BenchReport | null>(null);

  const active = cases.find((item) => item.id === activeId) ?? null;
  const moreOpen =
    unlocked && (view === "limits" || view === "check" || view === "audit" || view === "export" || view === "custody" || view === "privacy");
  const stain = active?.stains.find((item) => item.id === stainId) ?? null;

  useEffect(() => {
    setHasVault(vaultExists());
    setBooted(true);
    void import("@/lib/field/native")
      .then((mod) => mod.hydrateNativeVault())
      .then(() => setHasVault(vaultExists()))
      .catch(() => undefined);
    if (import.meta.env.PROD && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.contrast = contrast ? "high" : "normal";
  }, [contrast]);

  async function persist(next: CaseFile[]) {
    setCases(next);
    await saveCases(next);
  }

  async function replace(file: CaseFile) {
    const next = cases.map((item) => (item.id === file.id ? file : item));
    await persist(next);
  }

  const region: RegionResult | null = useMemo(
    () => (active && view === "origin" ? regionOfOrigin(active.stains, { samples: 14, seed: 11461 }) : null),
    [active, view],
  );

  async function openWith(nextPhrase: string) {
    setBusy(true);
    setError(null);
    try {
      if (!hasVault && !vaultExists()) {
        await createVault(nextPhrase);
        setCases([]);
        setHasVault(true);
      } else {
        setCases(await unlockVault(nextPhrase));
      }
      const { rememberPassphrase } = await import("@/lib/field/native");
      await rememberPassphrase(nextPhrase);
      setUnlocked(true);
      setView("list");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open the notebook.");
    } finally {
      setBusy(false);
    }
  }

  async function unlock(event: React.FormEvent) {
    event.preventDefault();
    await openWith(phrase);
  }

  async function unlockWithFace() {
    setError(null);
    const { loadPassphrase, unlockWithBiometric } = await import("@/lib/field/native");
    const result = await unlockWithBiometric();
    if (result !== "ok") {
      setError("Face ID and Touch ID unlock the installed app, after the passphrase has been saved to the Keychain or Keystore. Use the passphrase here.");
      return;
    }
    const saved = await loadPassphrase();
    if (!saved) {
      setError("Enter the passphrase once on this phone. After that, Face ID can unlock it.");
      return;
    }
    await openWith(saved);
  }

  async function addCase(input: { caseNumber: string; agency: string; address: string; name: string; badge: string }) {
    const file = await openCase({
      kind: "casework",
      caseNumber: input.caseNumber,
      agency: input.agency,
      address: input.address,
      examiner: { name: input.name, badge: input.badge, role: "examiner" },
      at: new Date().toISOString(),
    });
    await persist([file, ...cases]);
    setActiveId(file.id);
    setActor(input.name);
    setView("case");
  }

  async function addTraining() {
    const file = await openTraining(new Date().toISOString());
    await persist([file, ...cases]);
    setActiveId(file.id);
    setActor("Training");
    setView("case");
  }

  function openFile(file: CaseFile) {
    setActiveId(file.id);
    setActor(file.people[0]?.name ?? "");
    setView("case");
  }

  async function saveCapture(result: CaptureSave) {
    if (!active || !stain) return;
    let photoId = stain.photoId;
    let photoSha256 = stain.photoSha256;
    if (result.bytes) {
      photoId = crypto.randomUUID();
      photoSha256 = await putPhoto(photoId, result.bytes);
    }
    const nextStain: Stain = {
      ...stain,
      photoId,
      photoSha256,
      scale: result.scale,
      ellipse: result.ellipse,
      widthMm: result.widthMm,
      lengthMm: result.lengthMm,
      alphaDeg: result.alphaDeg,
      gammaDeg: result.gammaDeg,
      invalid: result.invalid,
      uncertainty: { ...result.uncertainty, positionM: stain.uncertainty.positionM },
    };
    const stamped = await auditChange(
      { ...active, stains: active.stains.map((item) => (item.id === stain.id ? nextStain : item)) },
      actor,
      "measurement saved",
      { widthMm: stain.widthMm, lengthMm: stain.lengthMm },
      { widthMm: nextStain.widthMm, lengthMm: nextStain.lengthMm, photoSha256 },
      new Date().toISOString(),
    );
    await replace(stamped);
    setView("place");
  }

  async function savePlace(patch: Partial<Stain>) {
    if (!active || !stain) return;
    const nextStain = { ...stain, ...patch };
    if (nextStain.label && nextStain.label !== stain.label) nextStain.labeledBy = actor;
    if (!nextStain.label) nextStain.labeledBy = "";
    const stamped = await auditChange(
      { ...active, stains: active.stains.map((item) => (item.id === stain.id ? nextStain : item)) },
      actor,
      "placement saved",
      { x: stain.x, y: stain.y, z: stain.z, surface: stain.surface, label: stain.label },
      { x: nextStain.x, y: nextStain.y, z: nextStain.z, surface: nextStain.surface, label: nextStain.label, labeledBy: nextStain.labeledBy },
      new Date().toISOString(),
    );
    await replace(stamped);
    setView("case");
  }

  async function removeStain(id: string) {
    if (!active) return;
    const stamped = await auditChange(
      { ...active, stains: active.stains.filter((item) => item.id !== id) },
      actor,
      "stain removed",
      { id },
      null,
      new Date().toISOString(),
    );
    await replace(stamped);
  }

  async function startStain(at?: { x: number; z: number }) {
    if (!active) return;
    const id = `S${active.stains.length + 1}`;
    const fresh = blankStain(id);
    if (at) {
      fresh.x = at.x;
      fresh.z = at.z;
      fresh.y = 0;
      fresh.surface = "wall";
      fresh.positionConfirmed = true;
    }
    const stamped = await auditChange(
      { ...active, stains: [...active.stains, fresh] },
      actor,
      "stain started",
      null,
      { id, x: fresh.x, z: fresh.z },
      new Date().toISOString(),
    );
    await replace(stamped);
    setStainId(id);
    setPhotoUrl(null);
    setView("photo");
  }

  async function placeFromSurface(hit: SurfaceHit) {
    if (!active) return;
    const at = new Date().toISOString();
    const existing = (stainId ? active.stains.find((item) => item.id === stainId) : null) ?? active.stains.at(-1) ?? null;
    if (!existing) {
      const id = `S${active.stains.length + 1}`;
      const fresh = { ...blankStain(id), surface: hit.surface, x: hit.x, y: hit.y, z: hit.z, positionConfirmed: true };
      const stamped = await auditChange(
        { ...active, stains: [...active.stains, fresh] },
        actor || "Examiner",
        "position set from surface tap",
        null,
        { id, ...hit },
        at,
      );
      await replace(stamped);
      setStainId(id);
      setView("place");
      return;
    }
    const next = { ...existing, surface: hit.surface, x: hit.x, y: hit.y, z: hit.z, positionConfirmed: true };
    const stamped = await auditChange(
      { ...active, stains: active.stains.map((item) => (item.id === existing.id ? next : item)) },
      actor || existing.labeledBy || "Examiner",
      "position set from surface tap",
      { x: existing.x, y: existing.y, z: existing.z, surface: existing.surface },
      hit,
      at,
    );
    await replace(stamped);
    setStainId(existing.id);
    setView("place");
  }

  async function addCustody(entry: { releasedBy: string; receivedBy: string; purpose: string; method: string; notes: string }) {
    if (!active) return;
    const at = new Date().toISOString();
    const row = { at, ...entry };
    const stamped = await auditChange(
      { ...active, custody: [...active.custody, row] },
      actor,
      "custody entry",
      null,
      row,
      at,
    );
    await replace(stamped);
  }

  async function downloadPdf() {
    if (!active || active.kind === "training") return;
    const fit = regionOfOrigin(active.stains, { samples: 8, seed: 11 });
    const photos = [];
    for (const stain of active.stains) {
      if (!stain.photoId) continue;
      const raw = await getPhoto(stain.photoId);
      if (!raw) continue;
      const jpeg = new Uint8Array(raw);
      const size = jpegSize(jpeg);
      if (!size) continue;
      photos.push({ stainId: stain.id, jpeg, width: size.width, height: size.height });
    }
    const hash = await sha256Hex(stableString({ appVersion: APP_VERSION, modelVersion: MODEL_VERSION, case: active }));
    const bytes = buildCasePdf({
      file: active,
      packageSha256: hash,
      note: fit.note,
      methods: [
        { name: "Strings", line: fitReadout(fit.stringFit) },
        { name: "Gravity", line: fitReadout(fit.gravityFit) },
        { name: "Gravity and drag", line: fitReadout(fit.dragFit) },
      ],
      strokes: [
        ...fit.stringPaths.map((pts) => ({ kind: "string" as const, pts })),
        ...fit.gravityPaths.map((pts) => ({ kind: "gravity" as const, pts })),
        ...fit.dragPaths.map((pts) => ({ kind: "drag" as const, pts })),
      ],
      cloud: fit.cloud,
      photos,
    });
    const filename = `${active.caseNumber || "case"}-origin-point.pdf`;
    const { shareFile } = await import("@/lib/field/native");
    const shared = await shareFile("Plumbline: Origin Point report", filename, bytesToB64(pdfBytes(bytes)));
    if (shared) return;
    const blob = new Blob([pdfBytes(bytes)], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${active.caseNumber || "case"}-origin-point.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function attachGps() {
    if (!active) return;
    const { deviceLocation } = await import("@/lib/field/native");
    const nativeFix = await deviceLocation();
    const apply = async (gps: { lat: number; lon: number; accuracy: number }) => {
      const stamped = await auditChange({ ...active, gps }, actor, "location attached", active.gps, gps, new Date().toISOString());
      await replace(stamped);
    };
    if (nativeFix) {
      await apply(nativeFix);
      return;
    }
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(async (pos) => {
      await apply({ lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy });
    });
  }

  async function addContributor(person: Person) {
    if (!active) return;
    const stamped = await auditChange(
      { ...active, people: [...active.people, person] },
      actor,
      "contributor added",
      null,
      person,
      new Date().toISOString(),
    );
    await replace(stamped);
  }

  async function exportPackage() {
    if (!active) return;
    if (active.kind === "training") return;
    const photos = [];
    for (const item of active.stains) {
      if (!item.photoId) continue;
      const bytes = await getPhoto(item.photoId);
      if (!bytes) continue;
      let binary = "";
      const viewBytes = new Uint8Array(bytes);
      for (let i = 0; i < viewBytes.length; i += 0x8000) {
        binary += String.fromCharCode(...viewBytes.subarray(i, i + 0x8000));
      }
      photos.push({ id: item.photoId, sha256: item.photoSha256, base64: btoa(binary) });
    }
    const body = {
      appVersion: APP_VERSION,
      modelVersion: MODEL_VERSION,
      assumptions: ASSUMPTIONS,
      exportedAt: new Date().toISOString(),
      case: active,
      photos,
      signature: "Hashed, not signed. This browser has no agency certificate.",
    };
    const hash = await sha256Hex(stableString(body));
    const payload = { ...body, packageSha256: hash };
    const stamped = await auditChange(active, actor, "package exported", null, { packageSha256: hash }, payload.exportedAt);
    await replace(stamped);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const filename = `${active.caseNumber || "case"}-origin-point.json`;
    const { shareFile } = await import("@/lib/field/native");
    const shared = await shareFile("Plumbline: Origin Point package", filename, bytesToB64(new TextEncoder().encode(JSON.stringify(payload))));
    if (shared) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  useEffect(() => {
    if (view !== "audit" || !active) return;
    let cancel = false;
    verifyChain(active.audit).then((ok) => {
      if (!cancel) setChainOk(ok);
    });
    return () => {
      cancel = true;
    };
  }, [view, active]);

  useEffect(() => {
    if (!stain?.photoId || view !== "photo") return;
    let cancel = false;
    let url = "";
    getPhoto(stain.photoId).then((bytes) => {
      if (!bytes || cancel) return;
      url = URL.createObjectURL(new Blob([bytes]));
      const img = new Image();
      img.onload = () => {
        if (cancel) return;
        setPhotoUrl(url);
        setPhotoSize({ width: img.naturalWidth, height: img.naturalHeight });
      };
      img.src = url;
    });
    return () => {
      cancel = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [stain?.photoId, view]);

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="border-b border-line px-4 py-3">
        <p className="text-xs tracking-widest text-brass uppercase">Field notebook</p>
        <h1 className="font-serif text-3xl font-semibold tracking-tight">Plumbline: Origin Point</h1>
        <p className="mt-1 text-sm leading-5 text-muted">Training notebook for area of origin. Not courtroom evidence. Conclusions about pattern cause require a qualified analyst.</p>
      </header>
      <main className={"mx-auto max-w-3xl px-4 pt-4 " + (moreOpen ? "pb-48" : "pb-28")}>
        {!booted && <p className="text-base">Opening the notebook…</p>}
        {booted && !unlocked && (
          <form className="space-y-4" onSubmit={unlock}>
            <p className="text-base leading-6">
              Cases stay on this device, encrypted with a passphrase. This is not Face ID and not the phone’s Secure Enclave. LiDAR is not available in the browser, so positions are tape measurements or a tap on the wall model.
            </p>
            <label className="block text-sm text-muted" htmlFor="phrase">
              {hasVault ? "Passphrase" : "Choose a passphrase"}
              <input
                id="phrase"
                type="password"
                autoComplete="current-password"
                className="mt-1 min-h-14 w-full rounded-lg border border-line bg-surface px-3 text-lg"
                value={phrase}
                onChange={(event) => setPhrase(event.target.value)}
                minLength={4}
                required
              />
            </label>
            {error && <p className="text-base text-oxide">{error}</p>}
            <button type="submit" className="min-h-14 w-full rounded-lg bg-brass text-base font-medium text-brass-ink" disabled={busy}>
              {busy ? "Working…" : hasVault ? "Unlock" : "Create notebook"}
            </button>
            <button
              type="button"
              className="min-h-14 w-full rounded-lg border border-line text-base"
              onClick={() => void unlockWithFace()}
            >
              Use Face ID or Touch ID
            </button>
          </form>
        )}
        {unlocked && view === "list" && (
          <List
            cases={cases}
            onOpen={openFile}
            onNew={() => setView("new")}
            onTraining={() => void addTraining()}
          />
        )}
        {unlocked && view === "new" && <NewCase onCancel={() => setView("list")} onCreate={(input) => void addCase(input)} />}
        {unlocked && active && view === "case" && (
          <Desk
            file={active}
            actor={actor}
            onActor={setActor}
            onPhoto={(id) => {
              setStainId(id);
              setPhotoUrl(null);
              setView("photo");
            }}
            onPlace={(id) => {
              setStainId(id);
              setView("place");
            }}
            onRemove={(id) => void removeStain(id)}
            onAdd={() => void startStain()}
            onGps={() => void attachGps()}
            onContributor={(person) => void addContributor(person)}
          />
        )}
        {unlocked && active && stain && view === "photo" && (
          <StainCapture
            actor={actor}
            existing={photoUrl ? { url: photoUrl, width: photoSize.width, height: photoSize.height, bytes: null } : null}
            scale={stain.scale}
            ellipse={stain.ellipse}
            uncertainty={stain.uncertainty}
            onCancel={() => setView("case")}
            onSave={(result) => void saveCapture(result)}
          />
        )}
        {unlocked && active && stain && view === "place" && (
          <Place key={`${stain.id}-${stain.surface}-${stain.x}-${stain.y}-${stain.z}`} stain={stain} actor={actor} training={active.kind === "training"} onCancel={() => setView("case")} onSave={(patch) => void savePlace(patch)} />
        )}
        {unlocked && active && view === "origin" && region && (
          <Origin
            file={active}
            region={region}
            stageView={stageView}
            plan={plan}
            onStage={setStageView}
            onPlan={setPlan}
            onSurface={(hit) => void placeFromSurface(hit)}
          />
        )}
        {unlocked && active && view === "audit" && <Audit file={active} ok={chainOk} />}
        {unlocked && active && view === "export" && (
          <Export file={active} onExport={() => void exportPackage()} onPdf={() => void downloadPdf()} />
        )}
        {unlocked && active && view === "custody" && <Custody file={active} onAdd={(entry) => void addCustody(entry)} />}
        {unlocked && view === "privacy" && <Privacy />}
        {unlocked && view === "limits" && <Limits />}
        {unlocked && view === "check" && (
          <Check
            report={bench}
            onRun={() => setBench(runSameModelCheck())}
          />
        )}
      </main>
      {unlocked && (
        <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface" aria-label="Sections">
          <ul className="mx-auto grid max-w-3xl grid-cols-4">
            <Nav label="Cases" onClick={() => setView("list")} current={view === "list" || view === "new"} />
            <Nav label="Desk" onClick={() => setView(active ? "case" : "list")} current={view === "case" || view === "photo" || view === "place"} />
            <Nav label="Origin" onClick={() => active && setView("origin")} current={view === "origin"} />
            <Nav label="More" onClick={() => setView("limits")} current={view === "limits" || view === "check" || view === "audit" || view === "export" || view === "custody" || view === "privacy"} />
          </ul>
        </nav>
      )}
      {unlocked && (view === "limits" || view === "check" || view === "audit" || view === "export" || view === "custody" || view === "privacy") && (
        <div className="fixed inset-x-0 bottom-16 z-10 border-t border-line bg-bg">
          <div className="mx-auto flex max-w-3xl gap-2 overflow-x-auto px-3 py-2">
            <Mini label="Limits" onClick={() => setView("limits")} />
            <Mini label="Check" onClick={() => setView("check")} />
            <Mini label="Audit" onClick={() => active && setView("audit")} />
            <Mini label="Custody" onClick={() => active && setView("custody")} />
            <Mini label="Export" onClick={() => active && setView("export")} />
            <Mini label="Privacy" onClick={() => setView("privacy")} />
            <Mini label={contrast ? "Contrast on" : "High contrast"} onClick={() => setContrast((value) => !value)} />
            <Mini
              label="Lock"
              onClick={() => {
                lockVault();
                setUnlocked(false);
                setCases([]);
                setPhrase("");
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function Nav({ label, onClick, current }: { label: string; onClick: () => void; current: boolean }) {
  return (
    <li>
      <button type="button" className={"min-h-14 w-full text-base " + (current ? "text-brass" : "text-muted")} onClick={onClick} aria-current={current ? "page" : undefined}>
        {label}
      </button>
    </li>
  );
}

function Mini({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="min-h-12 shrink-0 rounded-lg border border-line px-3 text-base" onClick={onClick}>
      {label}
    </button>
  );
}

function List({
  cases,
  onOpen,
  onNew,
  onTraining,
}: {
  cases: CaseFile[];
  onOpen: (file: CaseFile) => void;
  onNew: () => void;
  onTraining: () => void;
}) {
  return (
    <div className="space-y-3">
      <button type="button" className="min-h-14 w-full rounded-lg bg-brass text-base font-medium text-brass-ink" onClick={onNew}>
        New case
      </button>
      <button type="button" className="min-h-14 w-full rounded-lg border border-line text-base" onClick={onTraining}>
        Open training sandbox
      </button>
      {cases.length === 0 && <p className="text-base leading-6 text-muted">No cases yet. Training stains are synthetic and cannot be exported as casework.</p>}
      <ul className="space-y-2">
        {cases.map((file) => (
          <li key={file.id}>
            <button type="button" className="min-h-14 w-full rounded-lg border border-line px-4 text-left" onClick={() => onOpen(file)}>
              <span className="block text-base">{file.caseNumber}</span>
              <span className="block text-sm text-muted">
                {file.kind === "training" ? "Training sandbox" : file.agency} · {file.stains.length} stains
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function NewCase({
  onCreate,
  onCancel,
}: {
  onCreate: (input: { caseNumber: string; agency: string; address: string; name: string; badge: string }) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState({ caseNumber: "", agency: "", address: "", name: "", badge: "" });
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onCreate(form);
      }}
    >
      <Field label="Case number" value={form.caseNumber} onChange={(caseNumber) => setForm({ ...form, caseNumber })} />
      <Field label="Agency" value={form.agency} onChange={(agency) => setForm({ ...form, agency })} />
      <Field label="Scene address" value={form.address} onChange={(address) => setForm({ ...form, address })} />
      <Field label="Examiner name" value={form.name} onChange={(name) => setForm({ ...form, name })} />
      <Field label="Badge or ID" value={form.badge} onChange={(badge) => setForm({ ...form, badge })} />
      <p className="text-sm leading-5 text-muted">Time is the device clock at the moment the case is created. This browser cannot read a GPS clock.</p>
      <button type="submit" className="min-h-14 w-full rounded-lg bg-brass text-base font-medium text-brass-ink">
        Open case
      </button>
      <button type="button" className="min-h-12 text-base text-muted" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const id = label.replace(/\s+/g, "-").toLowerCase();
  return (
    <label className="block text-sm text-muted" htmlFor={id}>
      {label}
      <input id={id} required className="mt-1 min-h-14 w-full rounded-lg border border-line bg-surface px-3 text-lg text-fg" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function Desk({
  file,
  actor,
  onActor,
  onPhoto,
  onPlace,
  onRemove,
  onAdd,
  onGps,
  onContributor,
}: {
  file: CaseFile;
  actor: string;
  onActor: (name: string) => void;
  onPhoto: (id: string) => void;
  onPlace: (id: string) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
  onGps: () => void;
  onContributor: (person: Person) => void;
}) {
  const [name, setName] = useState("");
  const [badge, setBadge] = useState("");
  return (
    <div className="space-y-4">
      {file.kind === "training" && (
        <p className="rounded-lg border border-brass px-4 py-3 text-base leading-6">
          Training sandbox. The release point was known before these stains were thrown, and only by this app’s own equations. It cannot be exported as casework.
        </p>
      )}
      <div>
        <h2 className="font-serif text-2xl">{file.caseNumber}</h2>
        <p className="text-sm leading-5 text-muted">
          {file.agency} · {file.address}
        </p>
        <p className="text-sm text-muted">{file.clockNote}</p>
        {file.gps && (
          <p className="text-sm text-muted">
            Location {formatMeasure(file.gps.lat, 5)}, {formatMeasure(file.gps.lon, 5)} ± {formatMeasure(file.gps.accuracy, 0, " m")}
          </p>
        )}
      </div>
      <label className="block text-sm text-muted" htmlFor="actor">
        Acting as
        <select id="actor" className="mt-1 min-h-14 w-full rounded-lg border border-line bg-surface px-3 text-lg text-fg" value={actor} onChange={(event) => onActor(event.target.value)}>
          {file.people.map((person) => (
            <option key={person.badge + person.name} value={person.name}>
              {person.name} · {person.role}
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm leading-5 text-muted">The acting name is chosen on this device. It is written into the log. It is not a verified identity.</p>
      <button type="button" className="min-h-14 w-full rounded-lg bg-brass text-base font-medium text-brass-ink" onClick={onAdd}>
        Add stain photo
      </button>
      <button type="button" className="min-h-14 w-full rounded-lg border border-line text-base" onClick={onGps}>
        Attach location
      </button>
      <ul className="space-y-2">
        {file.stains.map((item) => (
          <li key={item.id} className="rounded-lg border border-line p-3">
            <p className="text-base">
              {item.id} · {item.surface}
              {item.widthMm != null && Number.isFinite(item.widthMm) ? ` · ${formatMeasure(item.widthMm, 1)} × ${formatMeasure(item.lengthMm, 1)} mm` : " · not measured"}
            </p>
            <p className="text-sm text-muted">
              {item.alphaDeg != null && !item.invalid && Number.isFinite(item.alphaDeg) ? `α ${formatMeasure(item.alphaDeg, 1, "°")}` : "No angle"} · {item.positionConfirmed ? "position confirmed" : "position open"}
              {item.label ? ` · ${item.label} by ${item.labeledBy}` : ""}
            </p>
            <div className="mt-2 flex gap-2">
              <button type="button" className="min-h-12 flex-1 rounded-lg border border-line text-base" onClick={() => onPhoto(item.id)}>
                Photo
              </button>
              <button type="button" className="min-h-12 flex-1 rounded-lg border border-line text-base" onClick={() => onPlace(item.id)}>
                Place
              </button>
              <button type="button" className="min-h-12 rounded-lg px-3 text-base text-oxide" onClick={() => onRemove(item.id)}>
                Remove
              </button>
            </div>
          </li>
        ))}
      </ul>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          onContributor({ name: name.trim(), badge: badge.trim() || "—", role: "contributor" });
          setName("");
          setBadge("");
        }}
      >
        <h3 className="font-serif text-xl">Contributors</h3>
        <Field label="Contributor name" value={name} onChange={setName} />
        <Field label="Contributor ID" value={badge} onChange={setBadge} />
        <button type="submit" className="min-h-14 w-full rounded-lg border border-line text-base">
          Add contributor
        </button>
      </form>
    </div>
  );
}

function Place({
  stain,
  actor,
  training,
  onSave,
  onCancel,
}: {
  stain: Stain;
  actor: string;
  training: boolean;
  onSave: (patch: Partial<Stain>) => void;
  onCancel: () => void;
}) {
  const [surface, setSurface] = useState<Surface>(stain.surface);
  const [across, setAcross] = useState(cmText(stain.x));
  const [out, setOut] = useState(cmText(stain.y));
  const [height, setHeight] = useState(cmText(stain.z));
  const [posCm, setPosCm] = useState(cmText(stain.uncertainty.positionM));
  const [d0, setD0] = useState(stain.d0Mm == null ? "" : String(stain.d0Mm));
  const [label, setLabel] = useState<PatternLabel>(stain.label);
  const [note, setNote] = useState(stain.note);
  const [formError, setFormError] = useState<string | null>(null);
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const placed = placementFromForm({ surface, across, out, height });
        if (!placed.ok) {
          setFormError(placed.error);
          return;
        }
        const uncertaintyCm = parseCm(posCm);
        if (uncertaintyCm == null || uncertaintyCm < 0) {
          setFormError("Enter the position uncertainty in centimetres.");
          return;
        }
        let diameter: number | null = null;
        if (d0.trim()) {
          const parsed = Number(d0);
          if (!Number.isFinite(parsed) || parsed <= 0) {
            setFormError("Drop diameter must be a positive number, or left empty.");
            return;
          }
          diameter = parsed;
        }
        setFormError(null);
        onSave({
          surface,
          x: placed.x,
          y: placed.y,
          z: placed.z,
          positionConfirmed: true,
          uncertainty: { ...stain.uncertainty, positionM: uncertaintyCm / 100 },
          d0Mm: diameter,
          label,
          note,
        });
      }}
    >
      <h2 className="font-serif text-2xl">Place {stain.id}</h2>
      <p className="text-sm leading-6 text-muted">Tape measurements, in centimetres. A tap on the room fills these in. Empty fields are refused.</p>
      <div className="grid grid-cols-3 gap-2">
        {(["wall", "floor", "ceiling"] as Surface[]).map((item) => (
          <button key={item} type="button" className={"min-h-14 rounded-lg border text-base " + (surface === item ? "border-brass text-brass" : "border-line")} onClick={() => setSurface(item)}>
            {item}
          </button>
        ))}
      </div>
      <Stepper label="Left or right, cm" value={across} onChange={setAcross} />
      {surface !== "wall" && <Stepper label="Out from the wall, cm" value={out} onChange={setOut} />}
      {surface !== "floor" && <Stepper label="Height, cm" value={height} onChange={setHeight} />}
      <Stepper label="Position uncertainty, cm" value={posCm} onChange={setPosCm} />
      <label className="block text-sm text-muted" htmlFor="d0">
        Drop diameter, mm. Leave empty if it was not measured.
        <input id="d0" inputMode="decimal" className="mt-1 min-h-14 w-full rounded-lg border border-line bg-surface px-3 text-lg text-fg" value={d0} onChange={(event) => setD0(event.target.value)} />
      </label>
      <label className="block text-sm text-muted" htmlFor="label">
        Pattern label, entered by {actor}. The app will not choose one.
        <select id="label" className="mt-1 min-h-14 w-full rounded-lg border border-line bg-surface px-3 text-lg text-fg" value={label} onChange={(event) => setLabel(event.target.value as PatternLabel)}>
          {LABELS.map((item) => (
            <option key={item.name} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm text-muted" htmlFor="note">
        Note
        <textarea id="note" className="mt-1 min-h-24 w-full rounded-lg border border-line bg-surface px-3 py-2 text-base text-fg" value={note} onChange={(event) => setNote(event.target.value)} />
      </label>
      {formError && <p className="text-base text-oxide">{formError}</p>}
      {training && <p className="text-sm text-muted">Training positions came from the synthetic flight. Changing them is allowed, and the known release stays on the origin view.</p>}
      <button type="submit" className="min-h-14 w-full rounded-lg bg-brass text-base font-medium text-brass-ink">
        Confirm position
      </button>
      <button type="button" className="min-h-12 text-base text-muted" onClick={onCancel}>
        Back
      </button>
    </form>
  );
}

function Stepper({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const nudge = (delta: number) => {
    const current = parseCm(value) ?? 0;
    onChange(String(Math.round((current + delta) * 100) / 100));
  };
  return (
    <div>
      <p className="text-sm text-muted">{label}</p>
      <div className="mt-1 flex gap-2">
        <button type="button" className="min-h-14 min-w-14 rounded-lg border border-line text-2xl" onClick={() => nudge(-1)} aria-label={`Decrease ${label}`}>
          −
        </button>
        <input className="min-h-14 w-full rounded-lg border border-line bg-surface px-3 text-center text-lg" inputMode="decimal" value={value} onChange={(event) => onChange(event.target.value)} />
        <button type="button" className="min-h-14 min-w-14 rounded-lg border border-line text-2xl" onClick={() => nudge(1)} aria-label={`Increase ${label}`}>
          +
        </button>
      </div>
    </div>
  );
}

function bytesToB64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

function cmText(meters: number): string {
  return Number.isFinite(meters) ? String(metersToCm(meters)) : "";
}


function Origin({
  file,
  region,
  stageView,
  plan,
  onStage,
  onPlan,
  onSurface,
}: {
  file: CaseFile;
  region: RegionResult;
  stageView: StageView;
  plan: boolean;
  onStage: (view: StageView) => void;
  onPlan: (value: boolean) => void;
  onSurface: (hit: SurfaceHit) => void;
}) {
  return (
    <div className="space-y-3">
      <h2 className="font-serif text-2xl">Region, not a point</h2>
      <p className="text-sm leading-6 text-muted">{region.note}</p>
      {region.note !== PARALLEL_NOTE && region.note !== SINGLE_NOTE && (
        <p className="text-sm leading-6">Straight strings tend to sit high. {region.stringHigherCm == null ? "A curved comparison appears only when every used stain has a measured diameter." : `On this fit the string result is ${formatMeasure(region.stringHigherCm, 1, " cm")} ${region.stringHigherCm >= 0 ? "higher" : "lower"} than the curved fit.`}</p>
      )}
      <dl className="grid grid-cols-1 gap-2 text-base">
        <Point name="Strings" fit={region.stringFit} />
        <Point name="Gravity" fit={region.gravityFit} />
        <Point name="Gravity and drag" fit={region.dragFit} />
      </dl>
      {region.speeds.some((item) => item.speed) && (
        <ul className="text-sm leading-6 text-muted">
          {region.speeds.map((item) => (
            <li key={item.id}>
              {item.id} speed {item.speed == null ? "not solved" : `${formatMeasure(item.speed, 2, " m/s")}, model estimate`}
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-4 gap-2">
        {(["front", "side", "top", "orbit"] as StageView[]).map((item) => (
          <button key={item} type="button" className={"min-h-12 rounded-lg border text-base " + (stageView === item ? "border-brass text-brass" : "border-line")} onClick={() => onStage(item)}>
            {item}
          </button>
        ))}
      </div>
      <button type="button" className="min-h-12 w-full rounded-lg border border-line text-base" onClick={() => onPlan(!plan)}>
        {plan ? "Show the room" : "Show the flat drawing"}
      </button>
      <FieldStage
        view={stageView}
        forcePlan={plan}
        stains={file.stains.filter((item) => item.positionConfirmed).map((item) => ({ id: item.id, x: item.x, y: item.y, z: item.z, selected: false }))}
        strings={region.stringPaths}
        gravity={region.gravityPaths}
        drag={region.dragPaths}
        cloud={region.cloud}
        truth={file.trueOrigin}
        onSurfaceTap={onSurface}
      />
      <p className="text-sm leading-6 text-muted">Stains are drawn 8× for visibility. Oxide strings, brass gravity, bone lines for drag. The brass volume is the central 95% of the refits. Tap a surface to set the latest stain’s position and open Place. {file.trueOrigin ? "The brass sphere is the known training release, not a finding." : ""}</p>
      {region.skipped.length > 0 && (
        <ul className="text-sm leading-6 text-muted">
          {region.skipped.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Point({ name, fit }: { name: string; fit: RegionResult["stringFit"] }) {
  return (
    <div className="rounded-lg border border-line px-3 py-2">
      <dt className="text-sm text-muted">{name}</dt>
      <dd>{fitReadout(fit)}</dd>
    </div>
  );
}

function Audit({ file, ok }: { file: CaseFile; ok: boolean | null }) {
  return (
    <div className="space-y-3">
      <h2 className="font-serif text-2xl">Audit log</h2>
      <p className="text-base">{ok == null ? "Checking the chain…" : ok ? "The hash chain matches." : "The hash chain does not match. Treat the file as altered."}</p>
      <ul className="space-y-2">
        {file.audit.map((event) => (
          <li key={event.seq} className="rounded-lg border border-line px-3 py-2 text-sm leading-5">
            <span className="text-fg">{event.seq}. {event.action}</span>
            <span className="block text-muted">{event.actor} · {event.at}</span>
            <span className="block break-all text-muted">{event.hash.slice(0, 16)}</span>
          </li>
        ))}
      </ul>
      {file.custody.length > 0 && (
        <ul className="text-sm leading-6">
          {file.custody.map((event) => (
            <li key={event.at + event.releasedBy + event.receivedBy}>
              {event.releasedBy} released to {event.receivedBy} · {event.purpose} · {event.method}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Export({ file, onExport, onPdf }: { file: CaseFile; onExport: () => void; onPdf: () => void }) {
  return (
    <div className="space-y-3">
      <h2 className="font-serif text-2xl">Export</h2>
      {file.kind === "training" ? (
        <p className="text-base leading-6">Training cases cannot be exported as casework. The known answer would otherwise leave the sandbox looking like a scene.</p>
      ) : (
        <>
          <p className="text-base leading-6">
            The package contains the measurements, the audit log, photo hashes, and the original photo bytes. App {APP_VERSION}, model {MODEL_VERSION}. It is hashed. It is not signed with an agency certificate, and nothing here is uploaded.
          </p>
          <button type="button" className="min-h-14 w-full rounded-lg bg-brass text-base font-medium text-brass-ink" onClick={onExport}>
            Download data package
          </button>
          <button type="button" className="min-h-14 w-full rounded-lg border border-line text-base" onClick={onPdf}>
            Download PDF report
          </button>
        </>
      )}
    </div>
  );
}

function Custody({
  file,
  onAdd,
}: {
  file: CaseFile;
  onAdd: (entry: { releasedBy: string; receivedBy: string; purpose: string; method: string; notes: string }) => void;
}) {
  const [form, setForm] = useState({ releasedBy: "", receivedBy: "", purpose: "", method: "in person", notes: "" });
  return (
    <div className="space-y-4">
      <h2 className="font-serif text-2xl">Chain of custody</h2>
      <p className="text-sm leading-6 text-muted">Each transfer is appended to the audit hash chain and included in the export and the PDF.</p>
      <ul className="space-y-2">
        {file.custody.length === 0 && <li className="text-base text-muted">No transfers recorded.</li>}
        {file.custody.map((entry) => (
          <li key={entry.at + entry.receivedBy} className="rounded-lg border border-line px-3 py-2 text-sm leading-6">
            {entry.at}
            <span className="block">
              {entry.releasedBy} released to {entry.receivedBy}
            </span>
            <span className="block text-muted">
              {entry.purpose} · {entry.method}
              {entry.notes ? ` · ${entry.notes}` : ""}
            </span>
          </li>
        ))}
      </ul>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!form.releasedBy.trim() || !form.receivedBy.trim() || !form.purpose.trim() || !form.method.trim()) return;
          onAdd({
            releasedBy: form.releasedBy.trim(),
            receivedBy: form.receivedBy.trim(),
            purpose: form.purpose.trim(),
            method: form.method.trim(),
            notes: form.notes.trim(),
          });
          setForm({ releasedBy: "", receivedBy: "", purpose: "", method: "in person", notes: "" });
        }}
      >
        <Field label="Released by" value={form.releasedBy} onChange={(releasedBy) => setForm({ ...form, releasedBy })} />
        <Field label="Received by" value={form.receivedBy} onChange={(receivedBy) => setForm({ ...form, receivedBy })} />
        <Field label="Purpose" value={form.purpose} onChange={(purpose) => setForm({ ...form, purpose })} />
        <Field label="Method of transfer" value={form.method} onChange={(method) => setForm({ ...form, method })} />
        <label className="block text-sm text-muted" htmlFor="custody-notes">
          Notes
          <textarea id="custody-notes" className="mt-1 min-h-24 w-full rounded-lg border border-line bg-surface px-3 py-2 text-base text-fg" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
        </label>
        <button type="submit" className="min-h-14 w-full rounded-lg bg-brass text-base font-medium text-brass-ink">
          Record transfer
        </button>
      </form>
    </div>
  );
}

function Privacy() {
  return (
    <article className="space-y-3">
      <h2 className="font-serif text-2xl">Privacy</h2>
      <p className="text-base leading-7">Plumbline: Origin Point keeps the case on this device. Photographs, measurements, the audit log, and custody entries are not sent to a server. Nothing leaves the device unless you export a package or a PDF yourself, or you use the share sheet on a phone.</p>
      <p className="text-base leading-7">On the installed app the passphrase is kept in the iOS Keychain or the Android Keystore, and only to unlock the notebook. The copy kept on the phone is encrypted. It is not readable case text. This browser cannot use the Secure Enclave, so the passphrase stays in the session instead.</p>
      <p className="text-base leading-7">Location is stored only if you tap Attach location. Face ID or Touch ID, on the installed app, only unlocks the notebook. Neither one identifies a person in a case.</p>
      <p className="text-base leading-7">There is no account, no analytics, and no third-party cloud. A department that wants a copy asks the examiner to export one.</p>
    </article>
  );
}

function Limits() {
  return (
    <article className="space-y-4">
      <h2 className="font-serif text-2xl">What this notebook will not say</h2>
      <p className="text-base leading-7">Plumbline: Origin Point is a training and education notebook. It is not courtroom evidence. It does not identify a weapon, a suspect, a hand, or any trait of an attacker. It does not decide why a pattern exists. A label such as impact or cast-off is stored only when the examiner enters it, with that examiner’s name.</p>
      <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-muted">
        {ASSUMPTIONS.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <p className="text-sm leading-6 text-muted">
        Sources: sin α = W/L as used throughout the field; Laan et al., Phys. Rev. Applied 2, 044018 (2014) and Scientific Reports 5, 11461 (2015); Attinger et al., Forensic Sci. Int. 298 (2019); Hicklin et al., Forensic Sci. Int. 325, 110856 (2021), 11.2% wrong classification where the cause was known. The 61 beating scans and 68 gunshot scans have not been fitted here.
      </p>
      <p className="text-sm leading-6 text-muted">
        Not in this browser build: ARKit, LiDAR, Face ID, the Secure Enclave, and a digitally signed PDF. Positions are tape or a tap. The passphrase encrypts the notebook in this browser only.
      </p>
    </article>
  );
}

function Check({ report, onRun }: { report: BenchReport | null; onRun: () => void }) {
  return (
    <article className="space-y-4">
      <h2 className="font-serif text-2xl">Validation</h2>
      <p className="text-base leading-7">
        {PUBLISHED.source}. Eight patterns, source at {PUBLISHED.distanceM.toFixed(2)} m. Worked pattern true height {PUBLISHED.trueHeightCm} cm. Strings gave {PUBLISHED.stringHeightCm} cm ({PUBLISHED.stringOverCm} cm high). Their gravity-and-drag result was {PUBLISHED.modelHeightCm} cm ({PUBLISHED.modelErrorCm} cm).
      </p>
      <p className="text-base leading-7">The button reruns stains this app threw with its own equations, from that same 63.7 cm height. A tight drag miss is a consistency check. It is not their laboratory residual, and it is not a score against the open image sets.</p>
      <button type="button" className="min-h-14 w-full rounded-lg bg-brass text-base font-medium text-brass-ink" onClick={onRun}>
        Run the same-model check
      </button>
      {report && (
        <dl className="space-y-1 text-base">
          <div>Reference drop: Weber {formatMeasure(report.reference.we, 0)}, Reynolds {formatMeasure(report.reference.re, 0)}.</div>
          <div>Time-reversal miss {formatMeasure(report.reversalMm, 2, " mm")}.</div>
          <div>String miss {formatMeasure(report.stringMissCm, 1, " cm")}, height {formatMeasure(report.stringHeightCm, 1, " cm")}.</div>
          <div>Gravity miss {formatMeasure(report.gravityMissCm, 1, " cm")}.</div>
          <div>Drag miss {formatMeasure(report.dragMissCm, 1, " cm")}, height {formatMeasure(report.dragHeightCm, 1, " cm")}.</div>
        </dl>
      )}
    </article>
  );
}
