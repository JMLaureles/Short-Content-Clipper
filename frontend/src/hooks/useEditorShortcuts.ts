import { useEffect } from "react";
import type { RefObject } from "react";

interface UseEditorShortcutsOptions {
  modalOpen: boolean;
  contextMenuOpen: boolean;
  closeContextMenu: () => void;
  clearSelection: () => void;
  deleteSelection: () => void;
  undo: () => void;
  redo: () => void;
  copy: () => void;
  cut: () => void;
  paste: () => void;
  duplicate: () => void;
  selectAll: () => void;
  selectedIdsCount: number;
  videoRef: RefObject<HTMLVideoElement | null>;
  setIsPlaying: (playing: boolean) => void;
  activeClipStart?: number;
  activeClipEnd?: number;
}

export function useEditorShortcuts({
  modalOpen,
  contextMenuOpen,
  closeContextMenu,
  clearSelection,
  deleteSelection,
  undo,
  redo,
  copy,
  cut,
  paste,
  duplicate,
  selectAll,
  selectedIdsCount,
  videoRef,
  setIsPlaying,
  activeClipStart,
  activeClipEnd,
}: UseEditorShortcutsOptions): void {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;

      if (event.key === " " && !event.repeat) {
        if (
          target instanceof HTMLElement &&
          (target.isContentEditable ||
            target.matches("input, textarea, select, [role='textbox'], button, [role='button']"))
        ) return;
        if (modalOpen) return;
        event.preventDefault();
        const video = videoRef.current;
        if (!video) return;
        if (video.paused) {
          if (
            activeClipStart !== undefined &&
            activeClipEnd !== undefined &&
            (video.currentTime < activeClipStart || video.currentTime >= activeClipEnd)
          ) {
            video.currentTime = activeClipStart;
          }
          setIsPlaying(true);
          void video.play().catch(() => setIsPlaying(false));
        } else {
          video.pause();
          setIsPlaying(false);
        }
        return;
      }

      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.matches("input, textarea, select, [role='textbox']"))
      ) return;
      if (modalOpen) return;

      if (event.key === "Escape") {
        if (contextMenuOpen) closeContextMenu();
        else clearSelection();
        return;
      }
      if (
        (event.key === "Delete" || event.key === "Backspace") &&
        selectedIdsCount > 0
      ) {
        event.preventDefault();
        deleteSelection();
        return;
      }
      if (!(event.ctrlKey || event.metaKey)) return;

      const key = event.key.toLowerCase();
      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (key === "y") {
        event.preventDefault();
        redo();
      } else if (key === "c") {
        if (window.getSelection()?.toString().trim()) return;
        event.preventDefault();
        copy();
      } else if (key === "x") {
        event.preventDefault();
        cut();
      } else if (key === "v") {
        event.preventDefault();
        paste();
      } else if (key === "d") {
        event.preventDefault();
        duplicate();
      } else if (key === "a") {
        event.preventDefault();
        selectAll();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    activeClipEnd,
    activeClipStart,
    clearSelection,
    closeContextMenu,
    contextMenuOpen,
    copy,
    cut,
    deleteSelection,
    duplicate,
    modalOpen,
    paste,
    redo,
    selectAll,
    selectedIdsCount,
    setIsPlaying,
    undo,
    videoRef,
  ]);
}
