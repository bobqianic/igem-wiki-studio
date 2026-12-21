import { ToolPicker } from '../pickers';
import { SettingSwitch } from '../setting-switch';
import { useState, useMemo } from 'react';
import { Upload, Play, RotateCcw } from 'lucide-react';
import {
  type Part,
  type Artwork,
  type Motion,
  motions,
} from '../../document/template-design';
import { starter } from '../../document/artwork';
import { Group, Select } from './controls';

function VectorTools({
  value,
  set,
}: {
  value: string;
  set: (v: string) => void;
}) {
  const [i, choose] = useState(0);
  const doc = useMemo(
    () => new DOMParser().parseFromString(value, 'image/svg+xml'),
    [value],
  );
  if (
    doc.documentElement.localName !== 'svg' ||
    doc.querySelector('parsererror')
  )
    return <p role="alert">Check the SVG markup. Use one complete SVG.</p>;
  const shapes = Array.from(
    doc.querySelectorAll(
      'path,circle,rect,ellipse,line,polyline,polygon,text,g',
    ),
  );
  const el = shapes[i] || shapes[0];
  const patch = (key: string, next: string) => {
    const copy = doc.cloneNode(true) as Document;
    const shape = copy.querySelectorAll(
      'path,circle,rect,ellipse,line,polyline,polygon,text,g',
    )[shapes.indexOf(el)];
    if (key === 'text') shape.textContent = next;
    else if (!next) shape.removeAttribute(key);
    else shape.setAttribute(key, next);
    set(new XMLSerializer().serializeToString(copy.documentElement));
  };
  const keys = el
    ? (
        {
          path: ['d'],
          rect: ['x', 'y', 'width', 'height', 'rx'],
          circle: ['cx', 'cy', 'r'],
          ellipse: ['cx', 'cy', 'rx', 'ry'],
          line: ['x1', 'x2', 'y1', 'y2'],
          polyline: ['points'],
          polygon: ['points'],
          text: ['text', 'x', 'y', 'font-size'],
        } as Record<string, string[]>
      )[el.localName] || []
    : [];
  return el ? (
    <Group label={'Shapes · ' + shapes.length} open={false}>
      <ToolPicker
        name="SVG shape"
        value={String(shapes.indexOf(el))}
        onChange={(next) => choose(Number(next))}
        options={shapes.map((s, j) => ({
          value: String(j),
          label:
            j +
            1 +
            '. ' +
            s.localName +
            ' ' +
            (s.id || s.getAttribute('class') || ''),
        }))}
      />
      {['fill', 'stroke', 'stroke-width', ...keys, 'transform'].map((k) => {
        const text =
          k === 'text' ? el.textContent || '' : el.getAttribute(k) || '';
        return (
          <label key={k} className="ds-field">
            {k === 'd' ? 'Path data' : k}
            <div className="ds-inline">
              {(k === 'fill' || k === 'stroke') && (
                <input
                  type="color"
                  aria-label={'Choose ' + k}
                  value={/^#[\da-f]{6}$/i.test(text) ? text : '#243c66'}
                  onChange={(e) => patch(k, e.target.value)}
                />
              )}
              <input
                aria-label={'SVG ' + k}
                value={text}
                placeholder="Inherit"
                onChange={(e) => patch(k, e.target.value)}
              />
            </div>
          </label>
        );
      })}
    </Group>
  ) : (
    <p>This graphic is drawn by its script. Open JavaScript to change it.</p>
  );
}
type EffectsProps = {
  part: Part;
  base?: Part;
  kind: string;
  update: (patch: Part) => void;
  src?: string;
};
export function Graphic({ part, base, kind, update, src }: EffectsProps) {
  const art = part.artwork || base?.artwork;
  const vector = ['img', 'image', 'svg'].includes(kind);
  const [panel, setPanel] = useState(
    kind === 'widget' ? 'javascript' : 'markup',
  );
  const [error, setError] = useState('');
  const change = (patch: Partial<Artwork>) => {
    update({ artwork: { markup: '', ...art, ...patch } });
    setError('');
  };
  const load = (s: string) => {
    const root = new DOMParser().parseFromString(
      s,
      'image/svg+xml',
    ).documentElement;
    if (root.localName !== 'svg' || s.length > 160000)
      throw Error('Use a valid SVG under 160,000 characters.');
    update({
      artwork: { markup: new XMLSerializer().serializeToString(root) },
    });
    setError('');
    setPanel('markup');
  };
  const current = ['css', 'javascript'].includes(panel)
    ? (panel as 'css' | 'javascript')
    : 'markup';
  return (
    <>
      {vector && !art && (
        <div className="ds-inline">
          {src?.startsWith('/templates/') && /\.svg$/i.test(src) && (
            <button
              onClick={async () => {
                try {
                  const r = await fetch(src);
                  if (!r.ok) throw Error('SVG unavailable.');
                  load(await r.text());
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Edit SVG
            </button>
          )}
          <button onClick={() => update({ artwork: starter('svg') })}>
            Replace with SVG
          </button>
        </div>
      )}
      {art && (
        <div className="ds-art">
          <div className="ds-inline ds-segments">
            {['markup', 'css', 'javascript'].map((key, i) => (
              <button
                key={key}
                aria-pressed={panel === key}
                onClick={() => setPanel(key)}
              >
                {[vector ? 'SVG' : 'HTML', 'CSS', 'JavaScript'][i]}
              </button>
            ))}
          </div>
          {current === 'markup' && vector && (
            <>
              <label className="ds-file">
                <Upload size={14} /> Import SVG
                <input
                  aria-label="Import SVG"
                  type="file"
                  accept=".svg,image/svg+xml"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f)
                      try {
                        if (f.size > 640000)
                          throw Error('Choose a smaller SVG.');
                        load(await f.text());
                      } catch (e) {
                        setError((e as Error).message);
                      }
                  }}
                />
              </label>
              <VectorTools
                value={art.markup}
                set={(markup) => change({ markup })}
              />
            </>
          )}
          {current === 'javascript' && (
            <p>
              Runs inside this block. Use <code>root</code> to access its
              contents. Choose Preview to interact.
            </p>
          )}
          <textarea
            aria-label={
              current === 'markup'
                ? vector
                  ? 'SVG markup'
                  : 'HTML markup'
                : current === 'css'
                  ? 'Custom CSS'
                  : 'Custom JavaScript'
            }
            className="ds-code"
            spellCheck={false}
            rows={9}
            key={current}
            value={art[current] || ''}
            placeholder={
              current === 'javascript'
                ? 'root.onclick = () => { … }'
                : 'Enter ' + current
            }
            onChange={(e) => change({ [current]: e.target.value })}
          />
          <label className="ds-control">
            Height (px)
            <input
              type="number"
              aria-label="Graphic height"
              min="24"
              max="2400"
              placeholder="Auto"
              value={art.height ?? ''}
              onChange={(e) =>
                change({ height: e.target.value ? +e.target.value : undefined })
              }
            />
          </label>
          <label className="ds-control">
            Speed · {art.speed ?? 1}×
            <input
              aria-label="Playback speed"
              type="range"
              min="0"
              max="5"
              step=".25"
              value={art.speed ?? 1}
              onChange={(e) => change({ speed: Number(e.target.value) })}
            />
          </label>
          {part.artwork && (
            <button
              onClick={() => {
                update({
                  artwork:
                    base?.artwork || !['svg', 'widget'].includes(kind)
                      ? undefined
                      : starter(kind),
                });
                setPanel('markup');
              }}
            >
              <RotateCcw size={13} /> Restore graphic
            </button>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
export function Animation({
  part,
  base,
  update,
}: Pick<EffectsProps, 'part' | 'base' | 'update'>) {
  const motion = part.motion || base?.motion;
  const animate = (patch: Partial<Motion>) =>
    update({ motion: { preset: 'rise', ...motion, ...patch } });

  return (
    <Group label="Animation">
      <Select
        label="Effect"
        value={motion?.preset || 'none'}
        items={motions.map((k) => [k, k[0].toUpperCase() + k.slice(1)])}
        onChange={(k) =>
          animate({
            preset: k as Motion['preset'],
            loop: ['float', 'pulse', 'spin', 'bounce'].includes(k),
          })
        }
      />
      {motion && motion.preset !== 'none' && (
        <>
          <Select
            label="Start"
            value={motion.trigger || 'load'}
            items={[
              ['load', 'On load'],
              ['view', 'On scroll'],
              ['hover', 'On hover'],
              ['click', 'On click'],
            ]}
            onChange={(trigger) =>
              animate({ trigger: trigger as Motion['trigger'] })
            }
          />
          {(['duration', 'delay'] as const).map((k, i) => (
            <label className="ds-control" key={k}>
              {i ? 'Delay (ms)' : 'Duration (ms)'}
              <input
                type="number"
                min={i ? 0 : 100}
                step="100"
                max="60000"
                value={motion[k] ?? (i ? 0 : 900)}
                onChange={(e) => animate({ [k]: Number(e.target.value) })}
              />
            </label>
          ))}
          <label className="ds-inline">
            <SettingSwitch
              label="Repeat"
              checked={!!motion.loop}
              onChange={(loop) => animate({ loop })}
            />
            Repeat
          </label>
          <button
            onClick={(e) => {
              e.currentTarget
                .closest('.ds')
                ?.dispatchEvent(new Event('studio-replay', { bubbles: true }));
            }}
          >
            <Play size={13} /> Replay animations
          </button>
        </>
      )}
      {part.motion && (
        <button onClick={() => update({ motion: undefined })}>
          Reset animation
        </button>
      )}
    </Group>
  );
}
