/** Explicit ownership only: no sheet title, visibility or first-frame heuristics. */
function roll20SheetOwner(node: Element | null): string {
  let current = node;
  const owners = new Set<string>();
  const visited = new Set<Element>();
  try {
    while (current && !visited.has(current)) {
      if (!current.isConnected) return '';
      visited.add(current);
      for (const attr of ['data-characterid', 'data-character-id']) {
        const owner = current.getAttribute(attr)?.trim();
        if (owner) owners.add(owner);
      }
      if (owners.size > 1) return '';
      if (current.parentElement) {
        current = current.parentElement;
      } else {
        const doc = current.ownerDocument;
        const frame = doc.defaultView?.frameElement;
        if (frame && (frame as HTMLIFrameElement).contentDocument !== doc) return '';
        current = frame ?? null;
      }
    }
    return owners.size === 1 ? [...owners][0] : '';
  } catch {
    return '';
  }
}
function roll20OwnedSheetNodes(documents: readonly Document[], selector: string, owner: string): Element[] {
  if (!owner) return [];
  const result = new Set<Element>();
  for (const doc of documents) {
    try {
      for (const node of Array.from(doc.querySelectorAll(selector))) {
        if (roll20SheetOwner(node) === owner) result.add(node);
      }
    } catch { /* inaccessible or invalid document */ }
  }
  return [...result];
}
