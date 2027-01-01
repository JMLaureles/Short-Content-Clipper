export function selectionAfterClick(
  selectedIds: ReadonlySet<string>,
  id: string,
  additive: boolean
): Set<string> {
  return additive ? new Set([...selectedIds, id]) : new Set([id]);
}

export function selectionForPointerDown(
  selectedIds: ReadonlySet<string>,
  id: string,
  additive: boolean
): ReadonlySet<string> {
  return selectedIds.has(id) ? selectedIds : selectionAfterClick(selectedIds, id, additive);
}
