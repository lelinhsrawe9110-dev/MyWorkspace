export function scopeFor(records, root) {
  const seen = new Set([root]);
  const pending = [root];
  const byParent = new Map();
  for (const item of records) {
    for (const parent of new Set([item.parent, ...(item.goals ?? [])])) {
      if (!byParent.has(parent)) byParent.set(parent, []);
      byParent.get(parent).push(item.id);
    }
  }
  for (const parent of pending) {
    for (const id of byParent.get(parent) ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      pending.push(id);
    }
  }
  return records.filter(item => seen.has(item.id));
}
