// Native blocks have no AST children. Use the existing numeric child path
// format for their editable labels so page rules, undo and export all agree.
// Encode the stable ID, not a list index that changes when links are reordered.
const slots = { nav: 91, summary: 92, body: 93, caption: 94 } as const;
export function partAttributes(
  owner: string,
  kind: keyof typeof slots,
  id = '',
) {
  const path = id
    .split('')
    .map((c) => '.' + c.charCodeAt(0))
    .join('');
  return {
    'data-template-key': owner + ':0.' + slots[kind] + path,
    'data-canvas-part': kind,
  };
}

export function navOwner(target: string) {
  const at = target.indexOf(':0.' + slots.nav + '.');
  return at < 0 ? '' : target.slice(0, at);
}
