export type EditorCommandName =
  | "copy"
  | "cut"
  | "paste"
  | "duplicate"
  | "delete"
  | "undo"
  | "redo"
  | "select-all"
  | "clear-selection";

export function useEditorCommands(handlers: Record<EditorCommandName, () => void>) {
  const run = (command: EditorCommandName) => {
    handlers[command]?.();
  };
  return { run };
}
