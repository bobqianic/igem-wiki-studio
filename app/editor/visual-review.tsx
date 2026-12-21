'use client';
import { useEffect, useRef, useState } from 'react';
import './visual-review.css';

const round = (x: number) => Math.round(x * 10) / 10;
export function measureCanvas(doc: Document) {
  const win = doc.defaultView!;
  const page = doc.documentElement;
  const rows = [
    ...doc.querySelectorAll<HTMLElement>(
      '.page-css-root [data-layer-id],.page-css-root [data-vector-id]',
    ),
  ]
    .slice(0, 3000)
    .map((el) => {
      const rect = el.getBoundingClientRect();
      const id =
        (el.closest<HTMLElement>('[data-layer-id]')?.dataset.layerId || '') +
        (el.dataset.vectorId ? '/' + el.dataset.vectorId : '');
      const x = rect.left + win.scrollX,
        y = rect.top + win.scrollY;
      const issues: string[] = [];
      const style = win.getComputedStyle(el);
      if (
        !el.getClientRects().length ||
        style.visibility === 'hidden' ||
        style.display === 'none'
      )
        issues.push('hidden');
      else {
        if (
          (rect.height < 2 || rect.width < 2) &&
          !el.dataset.vectorId &&
          !el.querySelector('.canvas-children')
        )
          issues.push('empty');
        if (
          (x + rect.width < 0 || x > page.clientWidth) &&
          !el.dataset.vectorId &&
          !el.parentElement?.closest('[data-canvas-behavior="marquee"]')
        )
          issues.push('off-page');
        if (
          el.dataset.layerKind === 'text' &&
          el.scrollWidth > el.clientWidth + 2 &&
          el.clientWidth > 0
        )
          issues.push('overflow');
        if (
          el.dataset.layerKind === 'image' &&
          [...el.querySelectorAll('img')].some(
            (img) => img.complete && !img.naturalWidth,
          )
        )
          issues.push('broken-image');
      }
      return {
        id,
        x: round(x),
        y: round(y),
        width: round(rect.width),
        height: round(rect.height),
        issues,
      };
    });
  return {
    width: win.innerWidth,
    height: win.innerHeight,
    pageWidth: page.scrollWidth,
    pageHeight: page.scrollHeight,
    scrollY: round(win.scrollY),
    rows,
  };
}
type Report = ReturnType<typeof measureCanvas>;
type Send = (data: Report | { image: string }) => Promise<void>;

function Photo({
  name,
  set,
}: {
  name: string;
  set: (pic: HTMLImageElement | undefined) => void;
}) {
  const [error, errorTo] = useState(''),
    [src, show] = useState('');
  async function load(file: File | string) {
    try {
      if (typeof file !== 'string' && file.size > 8e6) throw Error();
      const data =
        typeof file === 'string'
          ? file
          : await new Promise<string>((res, rej) => {
              const f = new FileReader();
              f.onload = () => res(String(f.result));
              f.onerror = rej;
              f.readAsDataURL(file);
            });
      if (
        data.length > 12000000 ||
        !/^data:image\/(png|jpeg|webp);base64,[\w+/=]+$/.test(data)
      )
        throw Error();
      const img = new Image();
      img.src = data;
      await img.decode();
      if (img.width * img.height > 20000000) throw Error();
      show(data);
      set(img);
      errorTo('');
    } catch {
      errorTo('Choose a PNG, JPEG or WebP under 8 MB.');
    }
  }
  return (
    <div
      className="visual-photo"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files[0]) void load(e.dataTransfer.files[0]);
      }}
    >
      <label>
        {name}
        <input
          aria-label={name + ' file'}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            if (e.target.files?.[0]) void load(e.target.files[0]);
          }}
        />
        {src ? <img src={src} alt={name} /> : <span>Drop or choose</span>}
      </label>
      <input
        type="text"
        aria-label={'Paste ' + name}
        placeholder="Paste image"
        value=""
        onPaste={(e) => {
          const f = e.clipboardData.files[0];
          if (f) {
            e.preventDefault();
            void load(f);
          }
        }}
        onChange={(e) => {
          if (e.target.value.startsWith('data:image/'))
            void load(e.target.value);
        }}
      />
      {src && (
        <button
          type="button"
          onClick={() => {
            show('');
            set(undefined);
          }}
        >
          Remove
        </button>
      )}
      {error && <small>{error}</small>}
    </div>
  );
}
function Comparison({ send }: { send?: Send }) {
  const [original, left] = useState<HTMLImageElement>(),
    [test, right] = useState<HTMLImageElement>();
  const [result, status] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    status('');
    if (!canvas.current || !test) return;
    const c = canvas.current,
      ctx = c.getContext('2d')!;
    const scale = Math.min(
      1,
      3000 / (test.width + (original?.width || 0)),
      2200 / Math.max(test.height, original?.height || 0),
    );
    const w = Math.round(test.width * scale),
      a = Math.round((original?.width || 0) * scale);
    const gap = w > 700 ? 21 : 10,
      header = w > 700 ? 68 : 44;
    c.width = a + w + gap * (a ? 3 : 2);
    c.height =
      Math.round(Math.max(test.height, original?.height || 0) * scale) +
      header +
      gap;
    ctx.fillStyle = '#163e35';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.font = '600 ' + (w > 700 ? 24 : 16) + 'px system-ui';
    ctx.fillStyle = 'white';
    if (original) {
      ctx.fillText('Original', gap, header * 0.66);
      ctx.drawImage(
        original,
        gap,
        header,
        a,
        Math.round(original.height * scale),
      );
    }
    const x = gap + (a ? a + gap : 0);
    ctx.fillStyle = '#ffda83';
    ctx.fillText('Studio', x, header * 0.66);
    ctx.drawImage(test, x, header, w, Math.round(test.height * scale));
  }, [original, test]);
  async function save(share: boolean) {
    if (!canvas.current || !test) return;
    let data = canvas.current.toDataURL('image/jpeg', 0.94);
    if (share && send) {
      if (data.length > 1600000)
        data = canvas.current.toDataURL('image/jpeg', 0.73);
      if (data.length > 1600000)
        return status('Choose smaller screenshots to share.');
      try {
        await send({ image: data.split(',')[1] });
        status('Shared with this connection');
      } catch {
        status('Check expired or changed');
      }
    } else {
      const a = document.createElement('a');
      a.href = data;
      a.download = 'studio-comparison.jpg';
      a.click();
    }
  }
  return (
    <details>
      <summary>Compare screenshots</summary>
      <small>
        Use matching viewport sizes. Images stay in this browser until you share
        them.
      </small>
      <div className="visual-pair">
        <Photo name="Original" set={left} />
        <Photo name="Studio" set={right} />
      </div>
      {test && (
        <>
          <canvas ref={canvas} />
          <button type="button" onClick={() => save(false)}>
            Download JPG
          </button>
          {send && (
            <button type="button" onClick={() => save(true)}>
              Share with MCP
            </button>
          )}
        </>
      )}
      <div role="status">{result}</div>
    </details>
  );
}

export function VisualReview({
  doc,
  send,
  close,
}: {
  doc: Document;
  send?: Send;
  close?: () => void;
}) {
  const [open, toggle] = useState(!!close),
    [hide, hideButton] = useState(false);
  const [report, set] = useState<Report>(),
    [allLayers, showAllLayers] = useState(false),
    [query, search] = useState(''),
    [fail, error] = useState(false);
  const [active, select] = useState(''),
    [progress, scrub] = useState(50);
  useEffect(() => {
    const win = doc.defaultView!;
    let timer = 0,
      disposed = false,
      inFlight = false,
      again = false;
    async function check() {
      if (disposed) return;
      if (inFlight) {
        again = true;
        return;
      }
      if (!doc.querySelector('.page-css-root')) return;
      const value = measureCanvas(doc);
      set(value);
      if (!send) return;
      inFlight = true;
      try {
        await send(value);
        error(false);
      } catch {
        error(true);
      } finally {
        inFlight = false;
        if (again) {
          again = false;
          schedule();
        }
      }
    }
    function schedule() {
      if (disposed || (!send && !open)) return;
      clearTimeout(timer);
      timer = window.setTimeout(check, 220);
    }
    const key = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'v') {
        hideButton((v) => !v);
        toggle(false);
      }
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(doc.documentElement);
    const mutation = new MutationObserver((changes) => {
      if (
        changes.some((c) => (c.target as Element).closest?.('.page-css-root'))
      )
        schedule();
    });
    mutation.observe(doc.body, { childList: true, subtree: true });
    win.addEventListener('resize', schedule);
    win.addEventListener('scroll', schedule);
    doc.addEventListener('studio-scrub', schedule);
    doc.addEventListener('load', schedule, true);
    win.addEventListener('keydown', key);
    void doc.fonts.ready.then(() => {
      if (!disposed) schedule();
    });
    schedule();
    return () => {
      disposed = true;
      clearTimeout(timer);
      observer.disconnect();
      mutation.disconnect();
      win.removeEventListener('scroll', schedule);
      doc.removeEventListener('studio-scrub', schedule);
      win.removeEventListener('resize', schedule);
      doc.removeEventListener('load', schedule, true);
      win.removeEventListener('keydown', key);
    };
  }, [doc, send, open]);
  useEffect(() => {
    const emit = (detail?: object) =>
      doc.dispatchEvent(new CustomEvent('studio-scrub', { detail }));
    if (active && open) emit({ id: active, at: progress });
    return () => {
      if (active) emit();
    };
  }, [doc, progress, active, open]);
  if (hide) return null;
  if (!open)
    return (
      <button
        className="visual-toggle"
        onClick={() => toggle(true)}
        title="Hide or show with Alt+V"
      >
        Check layout
      </button>
    );
  const rows = report?.rows || [],
    issues = rows.filter(
      (i) => i.issues.length && !i.issues.includes('hidden'),
    );
  const known = new Map(
    [...doc.querySelectorAll<HTMLElement>('[data-layer-id]')].map((x) => [
      x.dataset.layerId,
      x,
    ]),
  );
  const scenes = [...known.values()].filter((n) => n.dataset.scrollScene);
  const label = (id: string) => {
    const [layer, part] = id.split('/');
    const owner = known.get(layer);
    const name = owner?.dataset.layerName || layer;
    if (!part) return name;
    const child = owner?.querySelector(
      '[data-vector-id="' + CSS.escape(part) + '"]',
    );
    return name + ' / ' + (child?.getAttribute('aria-label') || part);
  };
  const issueNames: Record<string, string> = {
    empty: 'No visible size',
    'off-page': 'Outside the page',
    overflow: 'Content overflows',
    'broken-image': 'Image failed to load',
    hidden: 'Hidden',
  };
  const finding = (row: (typeof rows)[number]) =>
    row.issues.map((key) => issueNames[key] || key).join(' · ');
  const results = (allLayers ? rows : issues).filter(
    (row) =>
      !query.trim() ||
      [row.id, label(row.id), row.issues, finding(row)]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <aside className="visual-check" aria-label="Check layout">
      <div>
        <strong>Check layout</strong>
        <button
          aria-label="Close layout check"
          onClick={() => (close ? close() : toggle(false))}
        >
          ×
        </button>
      </div>
      {fail && <p>Report unavailable. Start a fresh visual check.</p>}
      {report && (
        <>
          <p>
            {report.width} × {report.height} px
          </p>
          {report.pageWidth > report.width + 1 && (
            <p>
              Page extends {report.pageWidth - report.width} px beyond the
              viewport
            </p>
          )}
          {scenes.length > 0 && (
            <>
              <select
                aria-label="Preview scene"
                value={active}
                onChange={(e) => {
                  select(e.target.value);
                  known.get(e.target.value)?.scrollIntoView();
                }}
              >
                <option value="">Use page scroll</option>
                {scenes.map((n) => (
                  <option key={n.dataset.layerId} value={n.dataset.layerId}>
                    {label(n.dataset.layerId!)}
                  </option>
                ))}
              </select>
              {active && (
                <label>
                  Timeline · {progress}%
                  <input
                    type="range"
                    aria-label="Timeline"
                    min={0}
                    max={100}
                    value={progress}
                    onChange={(e) => {
                      scrub(Number(e.target.value));
                      requestAnimationFrame(() => set(measureCanvas(doc)));
                    }}
                  />
                </label>
              )}
            </>
          )}
          <Comparison send={send} />
          <div
            className="visual-filter"
            role="group"
            aria-label="Layout results"
          >
            <button
              aria-pressed={!allLayers}
              onClick={() => showAllLayers(false)}
            >
              To check · {issues.length}
            </button>
            <button
              aria-pressed={allLayers}
              onClick={() => showAllLayers(true)}
            >
              All layers · {rows.length}
            </button>
          </div>
          {(allLayers || !!issues.length || query) && (
            <input
              type="search"
              value={query}
              placeholder="Find a layer or issue"
              aria-label="Find a layer or issue"
              onChange={(e) => search(e.target.value)}
            />
          )}
          <div className="visual-rows" key={String(allLayers) + query}>
            {!results.length && (
              <small role="status">
                {query.trim()
                  ? 'No matches in this list.'
                  : allLayers
                    ? 'No layers found.'
                    : 'No visible layers flagged at this size.'}
              </small>
            )}
            {results.map((row, i) => (
              <button
                key={row.id + i}
                title={row.id}
                onClick={() =>
                  known
                    .get(row.id.split('/')[0])
                    ?.scrollIntoView({ block: 'center' })
                }
              >
                <b>{label(row.id)}</b>
                {row.issues.length > 0 && <small>{finding(row)}</small>}
                {allLayers && (
                  <small>
                    X {row.x} · Y {row.y} · {row.width} × {row.height}
                  </small>
                )}
              </button>
            ))}
          </div>
        </>
      )}
      {send && (
        <button
          onClick={() => {
            hideButton(true);
            toggle(false);
          }}
        >
          Hide for screenshot · Alt+V to return
        </button>
      )}
    </aside>
  );
}
