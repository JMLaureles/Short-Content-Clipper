export function retainActivePlacementOverrides<T>(
  overrides: Record<string, T>,
  activePlacementIds: Iterable<string>
): Record<string, T> {
  const activeIds = new Set(activePlacementIds);
  const next: Record<string, T> = {};
  for (const [id, override] of Object.entries(overrides)) {
    if (activeIds.has(id)) next[id] = override;
  }
  return next;
}
