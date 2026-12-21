import type { TextRun, WordStyle } from './template-design';

export const joinRuns = (runs: TextRun[]) => runs.map((r) => r.text).join('');

export function normalized(runs: TextRun[]) {
  const result: TextRun[] = [];
  let last = '';
  for (const { text, style } of runs) {
    if (!text) continue;
    const entries = Object.entries(style || {})
      .filter(([, v]) => v !== undefined)
      .sort();
    const key = JSON.stringify(entries);
    if (last === key) result[result.length - 1].text += text;
    else
      result.push(
        entries.length
          ? { text, style: Object.fromEntries(entries) }
          : { text },
      );
    last = key;
  }
  return result;
}

export function sliceRuns(runs: TextRun[], start: number, end = Infinity) {
  const result: TextRun[] = [];
  let pos = 0;
  for (const run of runs) {
    const next = pos + run.text.length;
    if (next > start && pos < end)
      result.push({
        ...run,
        text: run.text.slice(Math.max(0, start - pos), end - pos),
      });
    if (next >= end) break;
    pos = next;
  }
  return result;
}

export function styleAt(runs: TextRun[], offset: number): WordStyle {
  for (const run of runs) {
    if (offset < run.text.length) return run.style || {};
    offset -= run.text.length;
  }
  return runs.at(-1)?.style || {};
}

export function replaceRuns(
  runs: TextRun[],
  start: number,
  end: number,
  insert: TextRun[],
) {
  return normalized([
    ...sliceRuns(runs, 0, start),
    ...insert,
    ...sliceRuns(runs, end),
  ]);
}

// Reconcile plain text changes (including IME commits) with the existing styles.
// A known insertion point disambiguates edits inside repeated words/letters.
export function reconcileRuns(
  runs: TextRun[],
  text: string,
  caret?: number,
  pending?: WordStyle,
) {
  const old = joinRuns(runs);
  let start = 0,
    a = old.length,
    b = text.length;
  while (b > (caret ?? 0) && a > 0 && old[a - 1] === text[b - 1]) {
    a--;
    b--;
  }
  while (start < a && start < b && old[start] === text[start]) start++;
  while (a > start && b > start && old[a - 1] === text[b - 1]) {
    a--;
    b--;
  }
  const style =
    pending ?? styleAt(runs, a > start ? start : Math.max(0, start - 1));
  return replaceRuns(runs, start, a, [{ text: text.slice(start, b), style }]);
}
