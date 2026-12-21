// Conflict details are requested explicitly by the editor or an authenticated
// proposal owner. Ordinary save errors still report only field names and ranges.
export type ExcerptContext = { before: string; after: string };
export function excerptContext(
  text: string,
  from: number,
  to: number,
): ExcerptContext {
  const pre = Array.from(
    text
      .slice(Math.max(0, from - 320), from)
      .split('\n')
      .slice(-2)
      .join('\n'),
  )
    .slice(-150)
    .join('');
  const post = Array.from(
    text
      .slice(to, to + 320)
      .split('\n')
      .slice(0, 2)
      .join('\n'),
  )
    .slice(0, 150)
    .join('');
  return {
    before:
      (pre.length < from && text[from - pre.length - 1] !== '\n' ? '…' : '') +
      pre,
    after:
      post +
      (post.length < text.length - to && text[to + post.length] !== '\n'
        ? '…'
        : ''),
  };
}
export type Conflict = {
  sides?: { mine: ExcerptContext; theirs: ExcerptContext };
  gap?: string;
  tail?: string;
  id: string;
  field: string;
  kind: 'text' | 'value';
  original: string;
  mine: string;
  theirs: string;
  before: string;
  after: string;
  line?: number;
  column?: number;
  lastLine?: number;
};
export type Choice =
  | { side: 'mine' | 'theirs' }
  | { side: 'manual'; text: string };
export type Choices = Record<string, Choice>;

function show(value: unknown) {
  if (value === undefined) return 'Removed';
  if (typeof value === 'string') return value || 'Empty';
  return JSON.stringify(value, null, 2);
}

export class MergeReview {
  readonly items: Conflict[] = [];
  private seen = new Set<string>();
  private matched = 0;
  constructor(private choices?: Choices) {}

  private add(item: Conflict) {
    if (this.seen.has(item.id))
      throw Error('Duplicate conflict. Refresh the comparison.');
    this.seen.add(item.id);
    this.items.push(item);
    if (!this.choices || !Object.hasOwn(this.choices, item.id)) return;
    const c = this.choices[item.id];
    if (
      c?.side === 'mine' ||
      c?.side === 'theirs' ||
      (c?.side === 'manual' &&
        item.kind === 'text' &&
        typeof c.text === 'string')
    ) {
      this.matched++;
      return c;
    }
  }

  get complete() {
    return (
      !!this.choices &&
      this.items.length > 0 &&
      this.matched === this.items.length &&
      Object.keys(this.choices).length === this.matched
    );
  }

  value(field: string, original: unknown, theirs: unknown, mine: unknown) {
    return this.add({
      id: JSON.stringify([field]),
      field,
      kind: 'value',
      original: show(original),
      mine: show(mine),
      theirs: show(theirs),
      before: '',
      after: '',
    });
  }

  text(
    field: string,
    base: string,
    from: number,
    to: number,
    mine: string,
    theirs: string,
    sides: Conflict['sides'],
    gap: string,
  ) {
    const original = base.slice(from, to);
    const prior = base.slice(0, from);
    const line = prior.split('\n').length;
    const column =
      Array.from(prior.slice(prior.lastIndexOf('\n') + 1)).length + 1;
    return this.add({
      id: JSON.stringify([field, from, to]),
      field,
      kind: 'text',
      mine,
      theirs,
      original,
      line,
      column,
      lastLine: line + original.split('\n').length - 1,
      ...excerptContext(base, from, to),
      sides,
      gap,
    });
  }
}
