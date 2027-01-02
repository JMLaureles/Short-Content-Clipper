import { useCallback, useRef, useState } from "react";
import type { AssetPlacementModel, CaptionCue, ClipModel } from "../types";

export interface EditorClipboard {
  clips: ClipModel[];
  captions: CaptionCue[];
  placements: AssetPlacementModel[];
  hooks: ClipModel[];
}

export function useEditorClipboard() {
  const clipboardRef = useRef<EditorClipboard | null>(null);
  const [clipboardVersion, setClipboardVersion] = useState(0);

  const setClipboard = useCallback((clipboard: EditorClipboard) => {
    clipboardRef.current = clipboard;
    setClipboardVersion((version) => version + 1);
  }, []);

  const preserveClipboard = useCallback(async <T,>(operation: () => Promise<T>): Promise<T> => {
    const previous = clipboardRef.current;
    try {
      return await operation();
    } finally {
      clipboardRef.current = previous;
      setClipboardVersion((version) => version + 1);
    }
  }, []);

  const clear = useCallback(() => {
    clipboardRef.current = null;
  }, []);

  return {
    clipboardRef,
    clipboardVersion,
    setClipboard,
    preserveClipboard,
    clear,
  };
}
