import type { MergeReview } from './merge-review';
import { mergeText, mergeRichText, locations } from './text-merge';
import type { TextRun, WordStyle } from './template-design';
import { splitSelectionStyles, joinSelectionStyles } from '../selection-style';

type RecordValue = Record<string, unknown>;
const record = (v: unknown): v is RecordValue =>
  !!v && typeof v === 'object' && !Array.isArray(v);

// Snapshots are JSON. Property insertion order is irrelevant, array order isn't.
export function sameSnapshot(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a))
    return (
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, i) => sameSnapshot(item, b[i]))
    );
  if (!record(a) || !record(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && sameSnapshot(a[k], b[k]))
  );
}
function identity(item: unknown, path: string) {
  if (
    typeof item === 'string' &&
    (path.endsWith('/order') || path.endsWith('/pages'))
  )
    return item;
  if (!record(item)) return null;
  return (
    item.id ??
    item.key ??
    (item.scope && item.target
      ? item.scope + '/' + item.target
      : item.page && item.source
        ? item.page + '/' + item.source
        : null)
  );
}

// Compare against what the author saw. Never treat the current document as
// the base for a stale patch. Missing properties represent explicit deletions.
export function mergeSnapshot<T>(
  base: T,
  live: T,
  proposed: T,
  conflicts: string[] = [],
  path = '',
  preferLive = false,
  inherited?: (scope: string, target: string) => RecordValue | undefined,
  review?: MergeReview,
  editingPreview = false,
): T {
  function report(
    at: string,
    base: string,
    result: ReturnType<typeof mergeText>,
  ) {
    if (result.conflicts.length)
      conflicts.push(
        at + ' (line:column ' + locations(base, result.conflicts) + ')',
      );
    return result.text;
  }
  function merge(b: unknown, l: unknown, p: unknown, at: string): unknown {
    if (sameSnapshot(l, p) || sameSnapshot(b, p)) return l;
    if (sameSnapshot(b, l)) return p;
    // When projecting an inspector edit onto a local draft, the text the
    // editor actually saw is the starting value. Preserve the full input,
    // without promoting unrelated preview properties into their draft.
    if(editingPreview){
      if(typeof p==='string' || /\/(textRuns|headingRuns)$/.test(at)) return p;
      if(l===undefined && record(b) && record(p)){
        l=typeof p.scope==='string' && typeof p.target==='string'
          ? {scope:p.scope,target:p.target}
          : p.id ? p : {};
      }
    }
    // Resetting the last style clears its old properties. A new property
    // introduced by a collaborator can still survive that reset.
    if (record(b) && /\/(style|headingStyle|links|overrides)$/.test(at)) {
      if (l === undefined && record(p)) l = {};
      if (p === undefined && record(l)) p = {};
    }
    if (
      at.endsWith('/customCss') &&
      [b, l, p].every((x) => x === undefined || typeof x === 'string')
    ) {
      const parts = [b, l, p].map((x) => splitSelectionStyles(String(x ?? '')));
      const [a, c, d] = parts;
      if (a && c && d) {
        const result = merge(a, c, d, at + '/styles') as typeof a;
        return joinSelectionStyles(result);
      }
    }
    // Only merge human-readable text and code. IDs, links, file paths,
    // colours, enum strings and other structured values remain atomic.
    if (
      typeof b === 'string' &&
      typeof l === 'string' &&
      typeof p === 'string' &&
      (/\/(body|title|name|text|textHeading|caption|label|description|summary|alt|linkLabel|indexLabel|logoAlt|message|brand|footerHeading|html|css|javascript|customHtml|customJs|markup|latex)$/.test(
        at,
      ) ||
        at.endsWith('/customCss/styles/source'))
    ) {
      return report(at, b, mergeText(b, l, p, preferLive, review, at));
    }
    // An optional group of settings (e.g. a page rule) can be created on
    // both branches. Each side owns only the properties it actually set.
    if ((b === undefined || record(b)) && record(l) && record(p)) {
      const original: RecordValue = { ...b };
      if (
        inherited &&
        typeof l.target === 'string' &&
        typeof l.scope === 'string' &&
        l.target === p.target &&
        l.scope === p.scope
      ) {
        // Two first edits can create a rule over the same inherited text.
        for (const key of ['text', 'textHeading', 'artwork']) {
          if (
            original[key] === undefined &&
            l[key] !== undefined &&
            p[key] !== undefined &&
            !sameSnapshot(l[key], p[key])
          ) {
            const origin = inherited(l.scope, l.target);
            if (origin?.[key] !== undefined) original[key] = origin[key];
          }
        }
      }
      const fields = new Set([original, l, p].flatMap((x) => Object.keys(x)));
      const result: [string, unknown][] = [];
      for (const [key, runs] of [
        ['text', 'textRuns'],
        ['textHeading', 'headingRuns'],
      ]) {
        if (editingPreview) continue;
        const list = [original, l, p];
        if (!list.some((x) => Array.isArray(x[runs]) && x[runs].length))
          continue;
        if (
          !list.every(
            (x) =>
              typeof x[key] === 'string' &&
              (x[runs] === undefined || Array.isArray(x[runs])),
          )
        )
          continue;
        const values = list.map((x) => x[key]) as [string, string, string];
        const styles = list.map((x) => x[runs] ?? []) as [
          TextRun[],
          TextRun[],
          TextRun[],
        ];
        const rich = mergeRichText(
          values,
          styles,
          preferLive,
          (a, b, c, offset) =>
            merge(a, b, c, at + '/' + runs + '/' + offset) as WordStyle,
          review,
          at + '/' + key,
        );
        result.push(
          [key, report(at + '/' + key, values[0], rich)],
          [runs, rich.runs],
        );
        fields.delete(key);
        fields.delete(runs);
      }
      for (const k of fields) {
        const get = (x: RecordValue) =>
          Object.hasOwn(x, k) ? x[k] : undefined;
        const value = merge(get(original), get(l), get(p), at + '/' + k);
        if (value !== undefined) result.push([k, value]);
      }
      return Object.fromEntries(result);
    }
    if (
      (b === undefined || Array.isArray(b)) &&
      Array.isArray(l) &&
      Array.isArray(p)
    ) {
      const all = [b ?? [], l, p] as unknown[][];
      const maps = all.map(
        (list) => new Map(list.map((item) => [identity(item, at), item])),
      );
      if (maps.every((m, i) => m.size === all[i].length && !m.has(null))) {
        const [bm, lm, pm] = maps;
        const [bo, lo, po] = maps.map((m) =>
          [...m.keys()].filter((k) => bm.has(k) && lm.has(k) && pm.has(k)),
        );
        const diverged =
          !sameSnapshot(lo, bo) &&
          !sameSnapshot(po, bo) &&
          !sameSnapshot(lo, po);
        const orderPath = at.endsWith('/order') ? at : at + '/order';
        const orderChoice = diverged
          ? review?.value(orderPath, bo, lo, po)
          : undefined;
        if (diverged && !orderChoice) conflicts.push(orderPath);
        const remoteOrder = orderChoice
          ? orderChoice.side === 'theirs'
          : preferLive;
        // Keep the changed sequence, then weave new items in beside their
        // nearest predecessor. Removed entries are resolved below by ID.
        const [first, second] = (diverged ? !remoteOrder : sameSnapshot(lo, bo))
          ? [pm, lm]
          : [lm, pm];
        const keys = [...first.keys()];
        let previous;
        for (const k of second.keys()) {
          if (!first.has(k))
            keys.splice(
              previous === undefined ? 0 : keys.indexOf(previous) + 1,
              0,
              k,
            );
          previous = k;
        }
        return keys
          .map((k) =>
            merge(bm.get(k), lm.get(k), pm.get(k), at + '/' + String(k)),
          )
          .filter((v) => v !== undefined);
      }
    }
    // Unkeyed sequences, structural changes and delete-versus-edit are atomic.
    const choice = review?.value(at || '/', b, l, p);
    if (choice) return choice.side === 'theirs' ? l : p;
    conflicts.push(at || '/');
    return preferLive ? l : p;
  }
  return merge(base, live, proposed, path) as T;
}
