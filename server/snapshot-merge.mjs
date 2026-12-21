import { mergeText, locations } from './shared.mjs';
export { mergeSnapshot, sameSnapshot } from './shared.mjs';

// Only standalone editable strings. Layouts, design, navigation and settings
// have structured schemas and must never be merged as serialized JSON.
export function isTextField(id) {
  if (id.startsWith('layout:')) return false;
  return /^(?:template:|copy:|wiki:|home:|[^:]+:(?:title$|summary$|heading:)|headline$|intro$|feature(?:Body)?$|(?:title|body)[123]$|brand$|site:meta-(?:title|description)$)/.test(
    id,
  );
}

export function mergeField(base, live, desired, field, fail, offer) {
  if (![base, live, desired].every((v) => typeof v === 'string'))
    throw fail(
      409,
      'The field changed or the original text is unavailable. Read the current content.',
    );
  const result = mergeText(base, live, desired);
  if (result.conflicts.length)
    throw Object.assign(
      fail(
        409,
        'Conflict. Another editor changed the same text in ' +
          field +
          ' (line:column ' +
          locations(base, result.conflicts) +
          '). Read the current content before retrying.',
      ),
      offer ? { directEdit: offer(base, desired) } : {},
    );
  return result.text;
}
