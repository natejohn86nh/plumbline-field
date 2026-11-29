import { create } from "zustand";
import { scenarioById, type Scenario, type ScenarioId, type Stain } from "./model";

export type Tab = "measure" | "room" | "play" | "record" | "limits";

export type MeasureState = {
  widthMm: number;
  lengthMm: number;
  gammaDeg: number;
  d0Mm: number;
  rulerMm: number;
};

type Bench = {
  tab: Tab;
  scenarioId: ScenarioId;
  title: string;
  note: string;
  stains: Stain[];
  trueOrigin: Scenario["trueOrigin"];
  truths: Scenario["truths"];
  movingSource: Scenario["movingSource"];
  volumeMode: "known" | "unknown";
  selectedId: string | null;
  measure: MeasureState;
  setTab: (tab: Tab) => void;
  setVolumeMode: (mode: "known" | "unknown") => void;
  load: (id: ScenarioId) => void;
  select: (id: string | null) => void;
  patchStain: (id: string, patch: Partial<Stain>) => void;
  addStain: (x: number, z: number) => void;
  removeStain: (id: string) => void;
  patchMeasure: (patch: Partial<MeasureState>) => void;
};

function fromScenario(s: Scenario) {
  return {
    scenarioId: s.id,
    title: s.title,
    note: s.note,
    stains: s.stains,
    trueOrigin: s.trueOrigin,
    truths: s.truths,
    movingSource: s.movingSource,
    selectedId: s.stains[0]?.id ?? null,
  };
}

const opening = scenarioById("impact");

export const useBench = create<Bench>((set) => ({
  tab: "measure",
  ...fromScenario(opening),
  volumeMode: "known",
  measure: {
    widthMm: 7.18,
    lengthMm: 7.18,
    gammaDeg: 0,
    d0Mm: 2,
    rulerMm: 0.4,
  },
  setTab: (tab) => set({ tab }),
  setVolumeMode: (volumeMode) => set({ volumeMode }),
  load: (id) => set(fromScenario(scenarioById(id))),
  select: (selectedId) => set({ selectedId }),
  patchStain: (id, patch) =>
    set((state) => ({
      stains: state.stains.map((stain) => (stain.id === id ? { ...stain, ...patch } : stain)),
      trueOrigin: null,
      truths: null,
      movingSource: null,
      title: state.trueOrigin ? "Edited marks" : state.title,
      note: state.trueOrigin
        ? "The known release was cleared because a stain was edited. Reload the synthetic pattern to score the fit again."
        : state.note,
    })),
  addStain: (x, z) =>
    set((state) => {
      if (state.stains.length >= 24) return state;
      const id = `m${state.stains.length + 1}-${Math.round(x * 100)}`;
      const stain: Stain = {
        id,
        x: Math.round(x * 1000) / 1000,
        z: Math.round(z * 1000) / 1000,
        widthMm: 5,
        lengthMm: 10,
        gammaDeg: 0,
        d0Mm: 2,
      };
      return { stains: [...state.stains, stain], selectedId: id, scenarioId: "custom", trueOrigin: null, truths: null, movingSource: null, title: "Marked wall", note: "Stains you marked. There is no stored true source — a close fit is not a known event." };
    }),
  removeStain: (id) =>
    set((state) => {
      const stains = state.stains.filter((stain) => stain.id !== id);
      return { stains, selectedId: state.selectedId === id ? (stains[0]?.id ?? null) : state.selectedId };
    }),
  patchMeasure: (patch) => set((state) => ({ measure: { ...state.measure, ...patch } })),
}));
