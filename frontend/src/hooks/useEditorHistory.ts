import { useCallback, useRef, useState } from "react";
import {
  beginEditorHistoryEdit,
  cancelEditorHistoryEdit,
  completeEditorHistoryEdit,
  createEditorHistory,
  hasPendingEditorHistoryEdits,
  resetEditorHistory,
} from "../utils/editorHistory";
import type { EditorHistory, EditorSnapshot } from "../utils/editorHistory";

export function useEditorHistory(initialPresent: EditorSnapshot | null = null) {
  const historyRef = useRef<EditorHistory>(createEditorHistory(initialPresent));
  const [historyVersion, setHistoryVersion] = useState(0);

  const initialize = useCallback((present: EditorSnapshot) => {
    historyRef.current = createEditorHistory(present);
    setHistoryVersion((version) => version + 1);
  }, []);

  const beginEdit = useCallback(() => {
    const sequence = beginEditorHistoryEdit(historyRef.current);
    setHistoryVersion((version) => version + 1);
    return sequence;
  }, []);

  const recordEdit = useCallback(
    (sequence: number, before: EditorSnapshot, after: EditorSnapshot) => {
      completeEditorHistoryEdit(historyRef.current, sequence, before, after);
      setHistoryVersion((version) => version + 1);
    },
    []
  );

  const cancelEdit = useCallback((sequence: number) => {
    cancelEditorHistoryEdit(historyRef.current, sequence);
    setHistoryVersion((version) => version + 1);
  }, []);

  const reset = useCallback((present: EditorSnapshot) => {
    resetEditorHistory(historyRef.current, present);
    setHistoryVersion((version) => version + 1);
  }, []);

  const hasPending = useCallback(
    () => hasPendingEditorHistoryEdits(historyRef.current),
    []
  );

  return {
    historyRef,
    historyVersion,
    initialize,
    beginEdit,
    recordEdit,
    cancelEdit,
    reset,
    hasPending,
  };
}
