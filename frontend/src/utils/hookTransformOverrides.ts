import type { ClipModel } from "../types";

export type HookTransform = Partial<
  Pick<
    ClipModel,
    "hook_canvas_x" | "hook_canvas_y" | "hook_canvas_width" | "hook_canvas_height"
  >
>;

export interface HookTransformOverridesState {
  overrides: Record<string, HookTransform>;
  saveVersions: Record<string, number>;
  saveStates: Record<string, "pending" | "failed">;
}

export type HookTransformOverridesAction =
  | { type: "update"; clipId: string; patch: HookTransform }
  | { type: "save-started"; clipId: string; version: number; patch: HookTransform }
  | { type: "save-failed"; clipId: string; version: number }
  | { type: "save-succeeded"; clipId: string; version: number }
  | { type: "clear"; clipId: string }
  | { type: "retain-clips"; clipIds: Iterable<string> };

export const initialHookTransformOverridesState: HookTransformOverridesState = {
  overrides: {},
  saveVersions: {},
  saveStates: {},
};

export function hookTransformOverridesReducer(
  state: HookTransformOverridesState,
  action: HookTransformOverridesAction
): HookTransformOverridesState {
  switch (action.type) {
    case "update":
      return {
        ...state,
        overrides: {
          ...state.overrides,
          [action.clipId]: { ...state.overrides[action.clipId], ...action.patch },
        },
      };
    case "save-started":
      return {
        ...state,
        overrides: {
          ...state.overrides,
          [action.clipId]: { ...state.overrides[action.clipId], ...action.patch },
        },
        saveVersions: { ...state.saveVersions, [action.clipId]: action.version },
        saveStates: { ...state.saveStates, [action.clipId]: "pending" },
      };
    case "save-failed":
      if (state.saveVersions[action.clipId] !== action.version) return state;
      return {
        ...state,
        saveStates: { ...state.saveStates, [action.clipId]: "failed" },
      };
    case "save-succeeded": {
      if (state.saveVersions[action.clipId] !== action.version) return state;
      const overrides = { ...state.overrides };
      const saveStates = { ...state.saveStates };
      delete overrides[action.clipId];
      delete saveStates[action.clipId];
      return { ...state, overrides, saveStates };
    }
    case "clear": {
      if (!Object.hasOwn(state.overrides, action.clipId)) return state;
      const overrides = { ...state.overrides };
      delete overrides[action.clipId];
      return { ...state, overrides };
    }
    case "retain-clips": {
      const activeClipIds = new Set(action.clipIds);
      const overrides = Object.fromEntries(
        Object.entries(state.overrides).filter(([clipId]) => activeClipIds.has(clipId))
      );
      const saveStates = Object.fromEntries(
        Object.entries(state.saveStates).filter(([clipId]) => activeClipIds.has(clipId))
      );
      const saveVersions = Object.fromEntries(
        Object.entries(state.saveVersions).filter(([clipId]) => activeClipIds.has(clipId))
      );
      const removedClipState = [
        state.overrides,
        state.saveStates,
        state.saveVersions,
      ].some((record) => Object.keys(record).some((clipId) => !activeClipIds.has(clipId)));
      if (!removedClipState) {
        return state;
      }
      return { overrides, saveStates, saveVersions };
    }
  }
}

export function getHookTransformOverride(
  state: HookTransformOverridesState,
  clipId: string | null
): HookTransform | null {
  return clipId ? state.overrides[clipId] ?? null : null;
}
