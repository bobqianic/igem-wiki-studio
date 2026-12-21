import { validHeader } from '../header-schema';
import { validateDesign, type Design } from '../document/template-design';
import { validateLayout, type CanvasLayout } from '../document/schema';
import type { Note } from './brief/api';

export type Records = {
  reply: { page: string; thread: string; body: string };
  design: {
    page: string;
    version: number;
    design: Design;
    fromAi: boolean;
    mode: 'brief' | 'design';
  };
  layout: {
    page: string;
    version: number;
    layout: CanvasLayout;
    original?: CanvasLayout;
  };
  fields: {
    page: string;
    header?: { value: string; original: string; version: number };
    loading: boolean;
    text?: {
      id: string;
      property: 'title' | 'body' | 'linkLabel';
      value: string;
    };
  };

  request: { page: string; note: Note; original?: Note };
};
function validNote(n: Note) {
  return (
    n &&
    [
      'id',
      'element',
      'instance',
      'block',
      'label',
      'tag',
      'excerpt',
      'section',
      'style',
      'page',
      'body',
    ].every((k) => typeof n[k as keyof Note] === 'string') &&
    n.body.length <= 3000 &&
    (n.team === undefined || typeof n.team === 'boolean') &&
    typeof n.done === 'boolean' &&
    Number.isSafeInteger(n.revision) &&
    [n.viewport, n.box, n.point].every(
      (a) => Array.isArray(a) && a.every(Number.isFinite),
    )
  );
}

export function validDraft(kind: keyof Records, value: Records[keyof Records]) {
  if (
    !value ||
    typeof value.page !== 'string' ||
    !/^[a-z][a-z0-9-]{0,69}$/.test(value.page)
  )
    return false;
  if (kind === 'reply')
    return (
      'thread' in value &&
      typeof value.thread === 'string' &&
      /^[a-zA-Z0-9-]{1,80}$/.test(value.thread) &&
      typeof value.body === 'string' &&
      value.body.length <= 3000
    );
  if (kind === 'request')
    return (
      'note' in value &&
      validNote(value.note) &&
      value.note.page === value.page &&
      (!value.original || validNote(value.original))
    );
  if (kind === 'fields') {
    if (!('loading' in value) || typeof value.loading !== 'boolean')
      return false;
    const { header, text } = value;
    return (
      !!(header || text) &&
      (!header ||
        (typeof header.original === 'string' &&
          Number.isSafeInteger(header.version) &&
          typeof header.value === 'string' &&
          validHeader(JSON.parse(header.value)))) &&
      (!text ||
        (typeof text.id === 'string' &&
          typeof text.value === 'string' &&
          ['title', 'body', 'linkLabel'].includes(text.property)))
    );
  }
  if (!('version' in value) || !Number.isSafeInteger(value.version))
    return false;
  if (kind === 'layout')
    return (
      'layout' in value &&
      validateLayout(value.layout) &&
      (value.original === undefined || validateLayout(value.original))
    );
  if (
    kind !== 'design' ||
    !('design' in value) ||
    typeof value.fromAi !== 'boolean' ||
    !['brief', 'design'].includes(value.mode)
  )
    return false;
  validateDesign(value.design);
  return true;
}

export const draftKinds = [
  'design',
  'request',
  'layout',
  'fields',
  'reply',
] as const;
