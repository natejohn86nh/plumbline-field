export const APP_VERSION = "0.10.0-field";
export const MODEL_VERSION = "laan2014-spread + schiller-naumann-sphere";

export const ASSUMPTIONS = [
  "Impact angle uses sin α = W/L, with α measured from the surface. The tail is not part of the ellipse.",
  "Width is the minor axis of that ellipse. Length is the major axis. Width greater than length is invalid.",
  "A straight string follows that direction and ignores gravity and drag. Strings tend to place the source too high.",
  "A curved path is computed only when a drop diameter was measured. Speed is inverted from Laan et al. 2014 (A = 1.24).",
  "Drag is Schiller–Naumann on a sphere in still air. It is not the Wilhelm and Jermy calibration in the 2015 supplement.",
  "Blood properties are the essay reference (density 1050 kg/m³, so a 2 mm drop at 4 m/s is Weber 562 and Reynolds 1688).",
  "The shaded region is the central 95% of refits after perturbing the uncertainties you entered. It is not a probability that an event occurred.",
  "The app does not classify the cause of a pattern. A label is stored only when an examiner types one.",
] as const;

export type PatternLabel = "" | "impact" | "cast-off" | "transfer" | "other";
export type Surface = "wall" | "floor" | "ceiling";
export type CaseKind = "casework" | "training";

export type Person = { name: string; badge: string; role: "examiner" | "contributor" };

export type Uncertainty = {
  widthMm: number;
  lengthMm: number;
  gammaDeg: number;
  positionM: number;
};

export type ScaleRecord = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  knownMm: number;
  mmPerPx: number;
  confirmedBy: string;
  confirmedAt: string;
};

export type EllipseRecord = {
  cx: number;
  cy: number;
  majorPx: number;
  minorPx: number;
  gammaDeg: number;
};

export type Stain = {
  id: string;
  photoId: string | null;
  photoSha256: string | null;
  scale: ScaleRecord | null;
  ellipse: EllipseRecord | null;
  widthMm: number | null;
  lengthMm: number | null;
  alphaDeg: number | null;
  gammaDeg: number | null;
  invalid: boolean;
  uncertainty: Uncertainty;
  surface: Surface;
  x: number;
  y: number;
  z: number;
  positionConfirmed: boolean;
  d0Mm: number | null;
  label: PatternLabel;
  labeledBy: string;
  note: string;
};

export type AuditEvent = {
  seq: number;
  at: string;
  actor: string;
  action: string;
  before: string;
  after: string;
  prevHash: string;
  hash: string;
};

export type CustodyEvent = {
  at: string;
  releasedBy: string;
  receivedBy: string;
  purpose: string;
  method: string;
  notes: string;
};

export type GeoFix = { lat: number; lon: number; accuracy: number } | null;

export type CaseFile = {
  id: string;
  kind: CaseKind;
  caseNumber: string;
  agency: string;
  address: string;
  createdAt: string;
  clockNote: string;
  gps: GeoFix;
  people: Person[];
  stains: Stain[];
  audit: AuditEvent[];
  custody: CustodyEvent[];
  trueOrigin: { x: number; y: number; z: number } | null;
};

export type View =
  | "list"
  | "new"
  | "case"
  | "photo"
  | "place"
  | "origin"
  | "audit"
  | "export"
  | "custody"
  | "privacy"
  | "limits"
  | "check";
