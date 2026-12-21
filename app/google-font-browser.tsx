import { useEffect, useState, useRef } from 'react';
import { Check, Plus, Search, LoaderCircle, Eye } from 'lucide-react';
import { updateFonts, useFonts } from './font-store';

type Family = {
  family: string;
  category: string;
  styles: string[];
  range?: [number, number];
};

function Sample({ entry, installed }: { entry: Family; installed?: string }) {
  const label = useRef<HTMLSpanElement>(null);
  const [family, setFamily] = useState('');
  useEffect(() => {
    const el = label.current;
    if (!el || installed) return;
    let active = true;
    const face = new FontFace(
      'Preview-' + entry.family.replace(/[^a-zA-Z0-9]/g, ''),
      'url("/api/fonts/google/preview?family=' +
        encodeURIComponent(entry.family) +
        '")',
    );
    const observer = new IntersectionObserver(([item]) => {
      if (!item.isIntersecting) return;
      observer.disconnect();
      void face
        .load()
        .then(() => {
          if (!active) return;
          document.fonts.add(face);
          setFamily(face.family);
        })
        .catch(() => {
          /* A failed sample does not prevent installation. */
        });
    });
    observer.observe(el);
    return () => {
      active = false;
      observer.disconnect();
      document.fonts.delete(face);
    };
  }, [entry.family, installed]);
  return (
    <span ref={label} style={{ fontFamily: installed || family || undefined }}>
      Aa Bb 123
    </span>
  );
}

const categories = [
  'All',
  'Sans Serif',
  'Serif',
  'Display',
  'Handwriting',
  'Monospace',
];

export function GoogleBrowser({
  working,
}: {
  working: (value: boolean) => void;
}) {
  const fonts = useFonts();
  const [rows, setRows] = useState<Family[]>();
  const [query, search] = useState('');
  const [category, filter] = useState('All');
  const [limit, more] = useState(16);
  const [adding, mark] = useState('');
  const [error, report] = useState('');
  const [attempt, retry] = useState(0);
  const [notice, say] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    report('');
    fetch('/api/fonts/google', { signal: controller.signal })
      .then(async (r) => {
        const result = await r.json();
        if (!Array.isArray(result)) throw Error();
        if (!controller.signal.aborted) setRows(result);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          report(
            'Could not load Google Fonts. Check your connection and try again.',
          );
      });
    return () => controller.abort();
  }, [attempt]);

  const matches =
    rows?.filter(
      (r) =>
        (category === 'All' || r.category === category) &&
        r.family.toLowerCase().includes(query.trim().toLowerCase()),
    ) || [];
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
    more(16);
  }, [category, query]);
  useEffect(() => {
    if (!bottom.current) return;
    const observer = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) more((n) => n + 16);
      },
      { root: list.current, rootMargin: '100px' },
    );
    observer.observe(bottom.current);
    return () => observer.disconnect();
  }, [limit, matches.length]);

  async function add(family: string, hiddenId?: string) {
    report('');
    say('');
    mark(family);
    working(true);
    try {
      await updateFonts(
        hiddenId
          ? { action: 'hidden', id: hiddenId, value: false }
          : { action: 'google', family },
      );
      say(family + ' is available in all projects.');
    } catch (e) {
      report(e instanceof Error ? e.message : 'Unable to add this font.');
    } finally {
      mark('');
      working(false);
    }
  }

  return (
    <>
      <div className="font-library-tools">
        <label>
          <Search size={16} />
          <input
            autoFocus
            type="search"
            aria-label="Search Google Fonts"
            placeholder="Search Google Fonts"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
      </div>
      <div className="font-filters" aria-label="Filter Google Fonts">
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={category === c}
            onClick={() => filter(c)}
          >
            {c}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert">
          {error}{' '}
          {!rows && <button onClick={() => retry((n) => n + 1)}>Retry</button>}
        </p>
      )}
      <div className="font-list google-fonts" ref={list}>
        {!rows && !error && (
          <p className="font-empty" role="status">
            Loading Google Fonts…
          </p>
        )}
        {rows && !matches.length && (
          <p className="font-empty">No matching families</p>
        )}
        {matches.slice(0, limit).map((entry) => {
          const { family } = entry;
          const current = fonts.find(
            (f) => f.label.toLowerCase() === family.toLowerCase(),
          );
          const busy = adding === family;
          return (
            <div key={family} className="font-row">
              <div>
                <strong>{family}</strong>
                <small>
                  {entry.category}
                  {entry.range ? ' · Variable' : ''}
                </small>
              </div>
              <Sample entry={entry} installed={current?.family} />
              {current && !current.hidden ? (
                <span className="google-added">
                  <Check size={15} />
                  Added
                </span>
              ) : (
                <button
                  className="google-add"
                  type="button"
                  aria-label={(current ? 'Show ' : 'Add ') + family}
                  disabled={!!adding}
                  onClick={() => add(family, current?.id)}
                >
                  {busy ? (
                    <LoaderCircle size={15} />
                  ) : current ? (
                    <Eye size={15} />
                  ) : (
                    <Plus size={15} />
                  )}
                  {busy ? 'Adding…' : current ? 'Show' : 'Add'}
                </button>
              )}
            </div>
          );
        })}
        {matches.length > limit && (
          <button
            ref={bottom}
            type="button"
            onClick={() => more((n) => n + 16)}
          >
            Show more fonts
          </button>
        )}
      </div>
      <p className="font-library-note" role="status">
        {adding
          ? 'Adding ' + adding + ' to this workspace…'
          : notice ||
            'Add a family once. Websites include the fonts they use and their licenses.'}
      </p>
    </>
  );
}
