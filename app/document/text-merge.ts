import {
  excerptContext,
  type Conflict,
  type MergeReview,
} from './merge-review';
import { diffChars, diffLines, diffWordsWithSpace } from 'diff';
import { joinRuns, normalized, styleAt } from './text-runs';
import type { TextRun, WordStyle } from './template-design';

// Half-open ranges refer to the common base. diffChars compares Unicode
// code points, while offsets into strings and text runs use UTF-16 units.
type Edit = {
  from: number;
  to: number;
  insert: string;
  offset: number;
  replacement?: Edit;
};
type Change = { added?: boolean; removed?: boolean; value: string };
function ranges(changes: Change[]): Edit[] {
  const edits: Edit[] = [];
  let from = 0,
    offset = 0,
    edit: Edit | undefined;
  for (const change of changes) {
    const n = change.value.length;
    if (!change.added && !change.removed) {
      edit = undefined;
      from += n;
      offset += n;
      continue;
    }
    if (!edit) {
      edit = { from, to: from, insert: '', offset };
      edits.push(edit);
    }
    if (change.removed) edit.to = from += n;
    else {
      edit.insert += change.value;
      offset += n;
    }
  }
  return edits;
}

function trimReplacement(
  base: string,
  next: string,
  from = 0,
  offset = 0,
): Edit {
  let prefix = 0,
    end = base.length,
    last = next.length;
  while (prefix < end && prefix < last && base[prefix] === next[prefix])
    prefix++;
  if (prefix && /[\uD800-\uDBFF]/.test(base[prefix - 1])) prefix--;
  while (end > prefix && last > prefix && base[end - 1] === next[last - 1]) {
    end--;
    last--;
  }
  if (end < base.length && /[\uDC00-\uDFFF]/.test(base[end])) {
    end++;
    last++;
  }
  return {
    from: from + prefix,
    to: from + end,
    offset: offset + prefix,
    insert: next.slice(prefix, last),
  };
}

function diffRanges(base: string, next: string): Edit[] {
  if (base === next) return [];
  // Bound worst-case work for generated HTML and pasted scripts. Skip the
  // unchanged edges before allocating tokens, especially for large files.
  const outer = trimReplacement(base, next);
  if (!outer.insert || outer.from === outer.to) return [outer];
  const old = base.slice(outer.from, outer.to);
  // Align words first so a common letter in two unrelated replacements
  // cannot match a letter in the next word. Refine *inside* those regions
  // for edits to different characters of one word or identifier.
  const tokens =
    diffWordsWithSpace(old, outer.insert, { maxEditLength: 512 }) ??
    diffLines(old, outer.insert, { maxEditLength: 512 });
  const blocks = tokens
    ? ranges(tokens).map((part) =>
        trimReplacement(
          old.slice(part.from, part.to),
          part.insert,
          outer.from + part.from,
          outer.offset + part.offset,
        ),
      )
    : [outer];
  let budget = 1536;
  return blocks.flatMap((block): Edit[] => {
    if (block.from === block.to || !block.insert || budget < 1) return [block];
    const chars = diffChars(base.slice(block.from, block.to), block.insert, {
      maxEditLength: Math.min(budget, 768),
    });
    if (!chars) {
      budget = 0;
      return [block];
    }
    const edits = ranges(chars);
    budget -= chars.reduce(
      (n, c) => (c.added || c.removed ? n + c.count : n),
      0,
    );
    // Short accidental matches can split a complete word replacement into
    // several fragments. If it loses a conflict, discard all its fragments
    // together. Independent changes still use the exact character spans.
    const weak =
      edits.length > 1 &&
      edits.some((e) => e.to - e.from !== e.insert.length) &&
      chars.reduce(
        (n, c) => n + (c.added || c.removed ? 0 : c.value.length),
        0,
      ) *
        2 <
        Math.max(block.to - block.from, block.insert.length);
    return edits.map((e) => ({
      ...e,
      from: e.from + block.from,
      to: e.to + block.from,
      offset: e.offset + block.offset,
      replacement: weak ? block : undefined,
    }));
  });
}

// An inserted word may be represented as " new" before the space or
// "new " after it. Choose the same boundary even when another edit on
// the line changed how the diff aligned the surrounding text.
function changesBetween(base: string, next: string): Edit[] {
  const edits = diffRanges(base, next);
  const result: Edit[] = [];
  for (const [i, edit] of edits.entries()) {
    const prev = result.at(-1);
    const n = edit.insert.length;
    if (edit.from === edit.to || !n) {
      const start = prev?.to ?? 0,
        end = edits[i + 1]?.from ?? base.length;
      // Shifting a gap over a matching character leaves the output identical.
      const { from, to, offset } = edit;
      let d = 0;
      while (
        from + d > start &&
        (n ? next[offset + n + d - 1] : base[to + d - 1]) === base[from + d - 1]
      )
        d--;
      let boundary: number | undefined;
      let last = 0;
      for (; ; d++) {
        const pos = from + d;
        if (!/[\uD800-\uDBFF]/.test(base[pos - 1] ?? '')) {
          last = d;
          if (pos === 0 || /\s/.test(base[pos - 1])) boundary = d;
        }
        if (
          to + d >= end ||
          (n ? next[offset + d] : base[from + d]) !== base[to + d]
        )
          break;
      }
      const shift = boundary ?? last;
      edit.from += shift;
      edit.to += shift;
      edit.offset += shift;
      edit.insert = next.slice(edit.offset, edit.offset + n);
    }
    // Equivalent gaps can meet after alignment. They form one edit.
    if (prev && prev.to === edit.from) {
      prev.to = edit.to;
      prev.insert += edit.insert;
    } else result.push(edit);
  }
  return result;
}

type SideEdit = Edit & { live: boolean; other?: number; manual?: boolean };
export type TextRange = { from: number; to: number };

function plan(
  base: string,
  live: string,
  local: string,
  preferLive: boolean,
  review?: MergeReview,
  field = 'Text',
) {
  const left = changesBetween(base, live),
    right = changesBetween(base, local);
  const all: SideEdit[] = [
    ...left.map((e) => ({ ...e, live: true })),
    ...right.map((e) => ({ ...e, live: false })),
  ];
  all.sort((a, b) => a.from - b.from || a.to - b.to);
  // Keep the same edit spans for comparing, previewing and resolving.
  // A weakly matched letter inside a word replacement must not leave a
  // fragment of the rejected word behind.
  const spans: {
    from: number;
    to: number;
    edits: SideEdit[];
    overlap: boolean;
  }[] = [];
  const disputed = new Set<Edit>();
  const last = new Map<Edit, number>();
  for (let i = 0; i < all.length;) {
    const first = all[i];
    let end = first.to,
      j = i + 1;
    while (
      j < all.length &&
      (all[j].from < end ||
        (first.from === end && all[j].from === end && all[j].to === end))
    )
      end = Math.max(end, all[j++].to);
    const edits = all.slice(i, j);
    const equal =
      edits.length === 2 &&
      first.from === edits[1].from &&
      first.to === edits[1].to &&
      first.insert === edits[1].insert;
    const overlap = edits.length > 1 && !equal;
    for (const e of edits)
      if (e.replacement) {
        last.set(e.replacement, spans.length);
        if (overlap) disputed.add(e.replacement);
      }
    spans.push({ from: first.from, to: end, edits, overlap });
    i = j;
  }
  const selected: SideEdit[] = [],
    conflicts: TextRange[] = [];
  // The preview stores each independent edit just once, between adjacent
  // decisions. Replacing a highlight cannot change any of those intervals.
  let gapStart = 0,
    gapIndex = 0,
    lastIssue: Conflict | undefined;
  function gapUntil(end: number) {
    let pos = gapStart,
      text = '';
    for (const e of selected.slice(gapIndex)) {
      text += base.slice(pos, e.from) + e.insert;
      pos = e.to;
    }
    return text + base.slice(pos, end);
  }
  for (let i = 0; i < spans.length; i++) {
    const first = spans[i];
    let end = i;
    for (let j = i; j <= end; j++)
      for (const e of spans[j].edits)
        if (e.replacement && disputed.has(e.replacement))
          end = Math.max(end, last.get(e.replacement)!);
    if (end === i && !first.overlap) {
      const [one, two] = first.edits;
      selected.push(two ? { ...one, other: two.offset } : one);
      continue;
    }
    const from = first.from,
      to = spans[end].to;
    const edits = spans.slice(i, end + 1).flatMap((s) => s.edits);
    i = end;
    const mine = edits.filter((e) => !e.live),
      theirs = edits.filter((e) => e.live);
    function sample(changes: SideEdit[]) {
      let pos = from,
        out = '';
      for (const e of changes) {
        out += base.slice(pos, e.from) + e.insert;
        pos = e.to;
      }
      return out + base.slice(pos, to);
    }
    function context(text: string, side: SideEdit[]) {
      const start = side[0].offset - (side[0].from - from);
      return excerptContext(text, start, start + sample(side).length);
    }
    const choice = review?.text(
      field,
      base,
      from,
      to,
      sample(mine),
      sample(theirs),
      { mine: context(local, mine), theirs: context(live, theirs) },
      gapUntil(from),
    );
    if (!choice) conflicts.push({ from, to });
    if (
      choice?.side === 'manual' &&
      choice.text !== sample(mine) &&
      choice.text !== sample(theirs)
    ) {
      selected.push({
        from,
        to,
        insert: choice.text,
        offset: mine[0].offset,
        manual: true,
        live: false,
      });
    } else {
      const useLive = choice
        ? choice.side === 'theirs' ||
          (choice.side === 'manual' && choice.text === sample(theirs))
        : preferLive;
      selected.push(...(useLive ? theirs : mine));
    }
    gapIndex = selected.length;
    gapStart = to;
    lastIssue = review?.items.at(-1);
  }
  if (lastIssue) lastIssue.tail = gapUntil(base.length);
  let cursor = 0;
  const parts: string[] = [];
  for (const e of selected) {
    parts.push(base.slice(cursor, e.from), e.insert);
    cursor = e.to;
  }
  parts.push(base.slice(cursor));
  return { text: parts.join(''), conflicts, selected, left, right };
}

export function mergeText(
  base: string,
  live: string,
  local: string,
  preferLive = false,
  review?: MergeReview,
  field = 'Text',
) {
  if (live === local || base === local)
    return { text: live, conflicts: [] as TextRange[] };
  if (base === live) return { text: local, conflicts: [] as TextRange[] };
  const { text, conflicts } = plan(
    base,
    live,
    local,
    preferLive,
    review,
    field,
  );
  return { text, conflicts };
}

// Report positions in the revision both editors saw. Never disclose content
// (in particular script source) in errors or collaboration notifications.
export function locations(base: string, conflicts: TextRange[]) {
  return conflicts
    .slice(0, 4)
    .map(({ from, to }) => {
      const at = (n: number) => {
        const line = base.slice(0, n).split('\n');
        return line.length + ':' + (Array.from(line.at(-1)!).length + 1);
      };
      return from === to ? at(from) : at(from) + '–' + at(to);
    })
    .join(', ');
}

function styles(text: string, runs: TextRun[]) {
  const result: WordStyle[] = [];
  const empty = {};
  if (!runs.length || joinRuns(runs) !== text)
    return Array<WordStyle>(text.length).fill(empty);
  for (const run of runs)
    for (let i = 0; i < run.text.length; i++) result.push(run.style ?? empty);
  return result;
}
function anchored(base: string, side: WordStyle[], edits: Edit[]) {
  const result: Array<WordStyle | undefined> = new Array(base.length);
  let cursor = 0,
    offset = 0;
  for (const e of edits) {
    while (cursor < e.from) result[cursor++] = side[offset++];
    cursor = e.to;
    offset = e.offset + e.insert.length;
  }
  while (cursor < base.length) result[cursor++] = side[offset++];
  return result;
}

// The same edit script moves the words and their formatting. Formatting of
// unchanged characters is merged one style property at a time.
export function mergeRichText(
  values: [string, string, string],
  runs: [TextRun[], TextRun[], TextRun[]],
  preferLive: boolean,
  mergeStyle: (
    base: WordStyle,
    live: WordStyle,
    local: WordStyle,
    offset: number,
  ) => WordStyle,
  review?: MergeReview,
  field = 'Text',
) {
  const [base, live, local] = values;
  const result = plan(base, live, local, preferLive, review, field);
  const [b, l, p] = values.map((text, i) => styles(text, runs[i]));
  const left = anchored(base, l, result.left),
    right = anchored(base, p, result.right);
  const output: TextRun[] = [];
  let cursor = 0;
  function unchanged(end: number) {
    while (cursor < end) {
      const start = cursor++;
      while (
        cursor < end &&
        b[cursor] === b[start] &&
        left[cursor] === left[start] &&
        right[cursor] === right[start]
      )
        cursor++;
      output.push({
        text: base.slice(start, cursor),
        style: mergeStyle(
          b[start],
          left[start] ?? b[start],
          right[start] ?? b[start],
          start,
        ),
      });
    }
  }
  for (const e of result.selected) {
    unchanged(e.from);
    if (e.manual) {
      if (e.insert)
        output.push({
          text: e.insert,
          style: p[e.offset] ?? b[e.from] ?? p[e.offset - 1] ?? {},
        });
      cursor = e.to;
      continue;
    }
    const own = e.live ? l : p,
      other = e.live ? p : l;
    for (let i = 0; i < e.insert.length;) {
      const start = i++;
      while (
        i < e.insert.length &&
        own[e.offset + i] === own[e.offset + start] &&
        (e.other === undefined || other[e.other + i] === other[e.other + start])
      )
        i++;
      const style = own[e.offset + start];
      output.push({
        text: e.insert.slice(start, i),
        style:
          e.other === undefined
            ? style
            : mergeStyle({}, style, other[e.other + start], e.from),
      });
    }
    cursor = e.to;
  }
  unchanged(base.length);
  const merged = normalized(output);
  return {
    text: result.text,
    conflicts: result.conflicts,
    runs: merged.some((r) => r.style) ? merged : [],
  };
}

// MCP can submit several replacements at once. Keep the style of untouched
// words between them and inherit the surrounding style for new characters.
export function reconcileEdits(runs: TextRun[], text: string) {
  const base = joinRuns(runs);
  if (base === text) return runs;
  const old = styles(base, runs);
  const out: TextRun[] = [];
  let pos = 0;
  function keep(end: number) {
    while (pos < end) {
      const start = pos++;
      while (pos < end && old[pos] === old[start]) pos++;
      out.push({ text: base.slice(start, pos), style: old[start] });
    }
  }
  for (const e of changesBetween(base, text)) {
    keep(e.from);
    if (e.insert)
      out.push({
        text: e.insert,
        style: styleAt(runs, e.to > e.from ? e.from : Math.max(0, e.from - 1)),
      });
    pos = e.to;
  }
  keep(base.length);
  return normalized(out);
}
