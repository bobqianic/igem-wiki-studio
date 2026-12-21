'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Monitor,
  Tablet,
  Smartphone,
  Diamond,
  Play,
  Pause,
  Plus,
  RotateCw,
  MoveUp,
  Blend,
  Maximize2,
} from 'lucide-react';
import { editorImageURL } from '../editor-image';
import { Choice } from './controls';
import { PlaybackControls } from './playback-controls';
import { Switch } from '@/components/ui/switch';
import type { CanvasNode } from '../canvas-schema';
import {
  validScenes,
  timed,
  trackWindow,
  roundTime,
  playbackPosition,
  applicable,
  interpolate,
  screenAt,
  type Screen,
  type Box,
  type Frame,
} from '../document/scenes';
import {
  initialVector,
  importVector,
  validVector,
  type Part,
  type Vector,
} from '../document/vector';
import { VectorGraphic } from '../vector-graphic';
import './scene-controls.css';

type Props = {
  node: CanvasNode;
  patch: (changes: Partial<CanvasNode>) => void;
};
function Field({
  label,
  value,
  set,
  text = false,
}: {
  label: string;
  value?: string | number;
  set: (v: any) => void;
  text?: boolean;
}) {
  const [draft, write] = useState<string>();
  function save() {
    if (draft === undefined) return;
    write(undefined);
    if (text) set(draft.trim() || undefined);
    else if (!draft.trim() || Number.isFinite(Number(draft)))
      set(draft.trim() ? Number(draft) : undefined);
  }
  return (
    <label className="scene-field">
      <span>{label}</span>
      <input
        type={text ? 'text' : 'number'}
        step={text ? undefined : 'any'}
        placeholder="Auto"
        value={draft ?? value ?? ''}
        onChange={(e) => write(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') write(undefined);
        }}
      />
    </label>
  );
}
function unset<T extends object>(obj: T) {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined),
  ) as T;
}
export function SceneControls({
  node,
  patch,
  viewport,
  sceneName,
  onCanvas,
  mode,
}: {
  mode: 'motion' | 'layout';
  viewport: number;
  sceneName?: string;
  onCanvas?: (at: number | undefined, size: Screen) => void;
} & Props) {
  const [size, change] = useState<Screen>(screenAt(viewport)),
    [index, pick] = useState(0),
    [error, warn] = useState('');
  useEffect(() => {
    change(screenAt(viewport));
    pick(0);
  }, [viewport]);
  const box = applicable(node.constraints || {}, size) || {};
  const frames = applicable(node.track || {}, size);
  const seconds = timed(node.playback);
  const timing = trackWindow(node.playback);
  const sourceTime = (pos: number) =>
    roundTime(timing.origin + (timing.span * pos) / 100);
  const keyLabel = (pos: number) =>
    Number(sourceTime(pos).toFixed(4)) + (seconds ? 's' : '%');
  const frame = frames?.[Math.min(index, frames.length - 1)];
  function edit(props: Partial<CanvasNode>) {
    if (!validScenes({ ...node, ...props })) {
      warn(
        'Check the range or conflicting pins. Keyframe times must be unique.',
      );
      return;
    }
    warn('');
    patch(props);
  }
  function pin(k: keyof Box, x: number | boolean | undefined) {
    const next = { ...box, [k]: x };
    if (x !== undefined) {
      if (k === 'width' && next.left !== undefined) delete next.right;
      if (k === 'height' && next.top !== undefined) delete next.bottom;
      if (next.left !== undefined && next.right !== undefined)
        delete next.width;
      if (next.top !== undefined && next.bottom !== undefined)
        delete next.height;
    }
    edit({ constraints: { ...node.constraints, [size]: unset(next) } });
  }
  function update(newFrames?: Frame[]) {
    const track = unset({ ...node.track, [size]: newFrames });
    edit({ track: Object.keys(track).length ? track : undefined });
  }
  function key(k: Exclude<keyof Frame, 'easing'>, x: number | undefined) {
    if (!frames || !frame) return;
    if (k === 'at' && x !== undefined)
      x = roundTime(((x - timing.origin) * 100) / timing.span);
    if (
      k === 'at' &&
      (x === undefined ||
        x < 0 ||
        x > 100 ||
        frames.some((other) => other !== frame && other.at === x))
    ) {
      warn(
        'Choose an unused position between ' +
          keyLabel(0) +
          ' and ' +
          keyLabel(100) +
          '.',
      );
      return;
    }
    const next = unset({ ...frame, [k]: x });
    const ordered = frames
      .map((f) => (f === frame ? next : f))
      .sort((a, b) => a.at - b.at);
    update(ordered);
    pick(ordered.indexOf(next));
  }
  function add() {
    if (!frames) return;
    const times = [
      timing.first,
      ...frames
        .map((f) => f.at)
        .filter((t) => t > timing.first && t < timing.last),
      timing.last,
    ];
    const gap = times
      .slice(1)
      .map((v, i) => [v - times[i], (v + times[i]) / 2])
      .sort((a, b) => b[0] - a[0])[0];
    const at = roundTime(gap[1]);
    const next = unset({ at, ...interpolate(frames, at) });
    const all = [...frames, next].sort((a, b) => a.at - b.at);
    update(all);
    pick(all.indexOf(next));
  }
  const boxFields = {
    left: 'Left %',
    right: 'Right %',
    top: 'Top %',
    bottom: 'Bottom %',
    width: 'Width %',
    height: 'Height px',
    minWidth: 'Min width px',
    maxWidth: 'Max width px',
    ratio: 'Aspect ratio',
  };
  const frameFields = {
    at: seconds ? 'Time (seconds)' : 'Scroll position %',
    x: 'Horizontal %',
    y: 'Vertical %',
    scale: 'Scale ×',
    rotate: 'Rotation °',
    opacity: 'Opacity 0–1',
    z: 'Layer order',
  };
  const [playhead, seek] = useState(0);
  const [playing, play] = useState(false);
  const [animate, setAnimate] = useState(false);
  const startPreset = useRef(false);
  useEffect(() => {
    if (!playing) return;
    const origin = performance.now();
    let id = requestAnimationFrame(step);
    function step(now: number) {
      const elapsed = Math.max(0, (now - origin) / 1000);
      seek(playbackPosition(node.playback, elapsed, seconds || 2.4));
      if (node.playback?.loop || elapsed < (seconds ? timing.end : 2.4))
        id = requestAnimationFrame(step);
      else play(false);
    }
    return () => cancelAnimationFrame(id);
  }, [playing, seconds, node.playback]);
  useEffect(() => {
    if (startPreset.current && frame) {
      startPreset.current = false;
      seek(0);
      play(true);
      return;
    }
    play(false);
    seek(frame?.at ?? 0);
  }, [frame?.at, size, animate]);
  const heading = (
    <div className="scene-devices" role="group" aria-label="Screen">
      {(
        [
          ['desktop', 'Desktop', Monitor],
          ['tablet', 'Tablet', Tablet],
          ['mobile', 'Phone', Smartphone],
        ] as const
      ).map(([id, name, Icon]) => (
        <button
          type="button"
          key={id}
          aria-pressed={size === id}
          onClick={() => {
            change(id);
            pick(0);
          }}
        >
          <Icon size={15} />
          {name}
        </button>
      ))}
    </div>
  );
  const feedback = error && <small role="alert">{error}</small>;
  const preset = (first: Frame) => {
    startPreset.current = true;
    update([first, { at: 100 }]);
    pick(0);
    setAnimate(false);
  };
  if (mode === 'layout') {
    const h = box.right !== undefined ? 'right' : 'left',
      vert = box.bottom !== undefined ? 'bottom' : 'top';
    function position(x: 'left' | 'right', y: 'top' | 'bottom') {
      const next = { ...box };
      delete next.left;
      delete next.right;
      delete next.top;
      delete next.bottom;
      next[x] = box[x] ?? 0;
      next[y] = box[y] ?? 0;
      edit({ constraints: { ...node.constraints, [size]: next } });
    }
    return (
      <div className="scene-settings">
        {heading}
        <small>
          {node.constraints?.[size]
            ? 'Custom layout for this screen'
            : size === 'desktop'
              ? 'Changes apply to smaller screens until you override them.'
              : 'Uses the wider layout until you make a change.'}
        </small>
        <label>
          Show on this screen
          <Switch
            checked={!box.hidden}
            onCheckedChange={(v) => pin('hidden', !v)}
          />
        </label>
        <fieldset disabled={!!box.hidden} className="scene-box" key={size}>
          <div className="scene-grid">
            <Field
              label="Width (%)"
              value={box.width}
              set={(v) => pin('width', v)}
            />
            <Field
              label="Height (px)"
              value={box.height}
              set={(v) => pin('height', v)}
            />
          </div>
          <div className="scene-pins">
            <div role="group" aria-label="Pin to a corner">
              {(['top', 'bottom'] as const).map((y) =>
                (['left', 'right'] as const).map((x) => (
                  <button
                    type="button"
                    key={x + y}
                    aria-label={'Pin to ' + y + ' ' + x}
                    title={'Pin to ' + y + ' ' + x}
                    aria-pressed={box[x] !== undefined && box[y] !== undefined}
                    onClick={() => position(x, y)}
                  >
                    <i />
                  </button>
                )),
              )}
            </div>
            <div>
              <Field
                key={h}
                label={boxFields[h]}
                value={box[h]}
                set={(v) => pin(h, v)}
              />
              <Field
                key={vert}
                label={boxFields[vert]}
                value={box[vert]}
                set={(v) => pin(vert, v)}
              />
            </div>
          </div>
          <small>
            Choose a corner to anchor the object. Offsets are relative to its
            container.
          </small>
          <details className="studio-subfold">
            <summary>Size limits & opposite edges</summary>
            <div className="scene-grid">
              {Object.entries(boxFields)
                .filter(([k]) => ![h, vert, 'width', 'height'].includes(k))
                .map(([k, l]) => (
                  <Field
                    key={k}
                    label={l}
                    value={box[k as keyof typeof boxFields]}
                    set={(v) => pin(k as keyof Box, v)}
                  />
                ))}
            </div>
          </details>
          <div className="scene-actions">
            <button
              type="button"
              onClick={() =>
                edit({ constraints: { ...node.constraints, [size]: {} } })
              }
            >
              Use page layout
            </button>
            <button
              type="button"
              disabled={!node.constraints?.[size]}
              onClick={() => {
                const constraints = unset({
                  ...node.constraints,
                  [size]: undefined,
                });
                edit({
                  constraints: Object.keys(constraints).length
                    ? constraints
                    : undefined,
                });
              }}
            >
              {size === 'desktop' ? 'Reset' : 'Inherit'}
            </button>
          </div>
        </fieldset>
        {feedback}
      </div>
    );
  }
  const f = frames && interpolate(frames, playhead);
  const presets = (
    <div className="scene-presets">
      {(
        [
          ['Fade in', Blend, { at: 0, opacity: 0 }],
          ['Rise', MoveUp, { at: 0, y: 40, opacity: 0 }],
          ['Zoom in', Maximize2, { at: 0, scale: 0.55 }],
          ['Turn', RotateCw, { at: 0, rotate: -90 }],
        ] as const
      ).map(([label, Icon, start]) => (
        <button key={label} type="button" onClick={() => preset(start)}>
          <Icon size={17} />
          {label}
        </button>
      ))}
      <button type="button" onClick={() => preset({ at: 0 })}>
        <Plus size={16} />
        Custom
      </button>
    </div>
  );
  return (
    <div className="scene-settings">
      {node.kind === 'section' && (
        <div className="scene-section">
          <label>
            Share scroll progress
            <Switch
              checked={!!node.scene}
              onCheckedChange={(v) =>
                edit({ scene: v ? { distance: 100, pin: true } : undefined })
              }
            />
          </label>
          <small>
            Objects inside this section can share the same scroll timing.
          </small>
          {node.scene && (
            <>
              <label>
                Keep section in view
                <Switch
                  checked={node.scene.pin}
                  onCheckedChange={(pin) =>
                    edit({ scene: { ...node.scene!, pin } })
                  }
                />
              </label>
              {node.scene.pin && (
                <>
                  <div className="scene-grid">
                    <Field
                      label="Scroll length"
                      value={node.scene.distance / 100}
                      set={(x) =>
                        edit({
                          scene: {
                            ...node.scene!,
                            distance:
                              x === undefined
                                ? 100
                                : Math.round(x * 10000) / 100,
                          },
                        })
                      }
                    />
                    <Field
                      label="Phone length"
                      value={
                        node.scene.mobileDistance === undefined
                          ? undefined
                          : node.scene.mobileDistance / 100
                      }
                      set={(x) =>
                        edit({
                          scene: unset({
                            ...node.scene!,
                            mobileDistance:
                              x === undefined
                                ? undefined
                                : Math.round(x * 10000) / 100,
                          }),
                        })
                      }
                    />
                  </div>
                  <small>
                    Measured in screens. A length of 1 keeps the section in
                    place for one full screen of scrolling.
                  </small>
                </>
              )}
            </>
          )}
        </div>
      )}
      {heading}
      {onCanvas && (
        <button
          className="motion-launch"
          type="button"
          onClick={() =>
            onCanvas(frames ? Math.round(playhead * 10) / 10 : undefined, size)
          }
        >
          <Maximize2 size={15} />
          Edit on canvas
        </button>
      )}
      <PlaybackControls
        key={node.id}
        value={node.playback}
        save={(playback) => edit({ playback })}
      />
      <small>
        {seconds
          ? ''
          : sceneName
            ? 'Follows “' + sceneName + '” as you scroll.'
            : 'Runs as this object travels through the screen.'}
        {size !== 'desktop' && !node.track?.[size] && frames
          ? ' Inherited from a wider screen.'
          : ''}
      </small>
      {!frames || !f ? (
        <>
          <strong>Choose a starting effect</strong>
          {presets}
        </>
      ) : (
        <>
          <div className="scene-preview" aria-label="Motion preview">
            <div
              style={{
                transform:
                  'translate(' +
                  f.x +
                  '%,' +
                  f.y +
                  '%) rotate(' +
                  f.rotate +
                  'deg) scale(' +
                  f.scale +
                  ')',
                opacity: f.opacity,
              }}
            >
              {node.vector ? (
                <VectorGraphic vector={node.vector} label="" />
              ) : node.kind === 'image' && node.src ? (
                <img src={editorImageURL(node.src, 160)} alt="" />
              ) : (
                <span>{(node.title || node.name || 'Aa').slice(0, 16)}</span>
              )}
            </div>
          </div>
          <div className="scene-playhead">
            <button
              type="button"
              aria-label={
                playing ? 'Pause animation preview' : 'Play animation preview'
              }
              onClick={() => play(!playing)}
            >
              {playing ? <Pause size={15} /> : <Play size={15} />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={playhead}
              step={seconds ? 'any' : 1}
              aria-label={
                seconds ? 'Preview animation time' : 'Preview scroll position'
              }
              aria-valuetext={keyLabel(playhead)}
              onChange={(e) => {
                play(false);
                seek(Number(e.target.value));
              }}
            />
            <output>{keyLabel(playhead)}</output>
          </div>
          <div className="scene-key-title">
            <strong>Keyframes</strong>
            <button type="button" onClick={add} disabled={frames.length >= 80}>
              <Plus size={14} /> Add
            </button>
          </div>
          <div className="scene-timepoints">
            {frames.map((k, i) => (
              <button
                type="button"
                key={i}
                aria-label={'Edit keyframe at ' + keyLabel(k.at)}
                aria-pressed={frame === k}
                onClick={() => {
                  pick(i);
                  seek(k.at);
                  play(false);
                }}
              >
                <Diamond
                  size={11}
                  fill={frame === k ? 'currentColor' : 'none'}
                />
                {keyLabel(k.at)}
                {(k.at < timing.first || k.at > timing.last) && (
                  <small>Trimmed</small>
                )}
              </button>
            ))}
          </div>
          <div className="scene-grid" key={size + index}>
            {Object.entries(frameFields).map(([k, l]) => (
              <Field
                label={l}
                key={k}
                value={
                  k === 'at' && frame
                    ? sourceTime(frame.at)
                    : (frame?.[k as keyof typeof frameFields] ??
                      (k === 'opacity' || k === 'scale'
                        ? 1
                        : k === 'z'
                          ? undefined
                          : 0))
                }
                set={(v) => key(k as keyof typeof frameFields, v)}
              />
            ))}
          </div>
          <div className="scene-actions">
            <button
              type="button"
              disabled={frames.length <= 2}
              onClick={() => {
                update(frames.filter((k) => k !== frame));
                pick(0);
              }}
            >
              Delete keyframe
            </button>
            <button
              type="button"
              disabled={!node.track?.[size]}
              onClick={() => {
                pick(0);
                update();
                play(false);
              }}
            >
              {size === 'desktop' ? 'Remove animation' : 'Inherit'}
            </button>
          </div>
          <button
            type="button"
            aria-expanded={animate}
            onClick={() => setAnimate(!animate)}
          >
            Replace animation
          </button>
          {animate && presets}
        </>
      )}
      {feedback}
    </div>
  );
}

export function VectorControls({ node, patch }: Props) {
  const [focus, choose] = useState(''),
    [error, warn] = useState(''),
    [source, setSource] = useState('');
  const v = node.vector,
    p = v?.parts.find((x) => x.id === focus) || v?.parts[0];
  function save(value: Vector) {
    if (!validVector(value)) {
      warn(
        'Check the path, color, dimensions and group order. The previous drawing is unchanged.',
      );
      return;
    }
    warn('');
    patch({ vector: value });
  }
  function convert(s: string) {
    try {
      save(importVector(s));
    } catch (e) {
      warn((e as Error).message);
    }
  }
  function change(key: string, value: unknown) {
    if (!v || !p) return;
    save({
      ...v,
      parts: v.parts.map((x) => (x === p ? unset({ ...x, [key]: value }) : x)),
    });
  }
  function add(tag: Part['tag']) {
    if (!v) return;
    const id = 'part-' + crypto.randomUUID().slice(0, 10);
    const [x, y, w, h] = v.viewBox.trim().split(/[ ,]+/).map(Number);
    const a = x + w * 0.25,
      b = y + h * 0.25,
      c = x + w * 0.75,
      d = y + h * 0.75;
    const triangle = [a, b, c, b, x + w / 2, d].join(' ');
    const defaults: Record<Part['tag'], Partial<Part>> = {
      g: {},
      path: { d: 'M' + triangle + 'Z' },
      polygon: { points: triangle },
      polyline: {
        points: triangle,
        fill: 'none',
        stroke: '#7755cc',
        strokeWidth: w / 50,
      },
      line: {
        x1: a,
        y1: b,
        x2: c,
        y2: d,
        stroke: '#7755cc',
        strokeWidth: w / 50,
      },
      rect: { x: a, y: b, width: w / 2, height: h / 2 },
      circle: { cx: x + w / 2, cy: y + h / 2, r: Math.min(w, h) / 4 },
      ellipse: { cx: x + w / 2, cy: y + h / 2, rx: w / 4, ry: h / 4 },
      text: { x: a, y: y + h / 2, fontSize: h / 8, text: 'Text' },
    };
    const item: Part = {
      id,
      tag,
      ...(tag === 'g' ? {} : { fill: '#7755cc' }),
      ...defaults[tag],
      parent: p?.tag === 'g' ? p.id : p?.parent,
    };
    save({ ...v, parts: [...v.parts, unset(item)] });
    choose(id);
  }
  function remove() {
    if (!v || !p) return;
    const parts = v.parts
      .filter((x) => x !== p)
      .map((x) => (x.parent === p.id ? unset({ ...x, parent: p.parent }) : x));
    if (parts.length) {
      save({ ...v, parts });
      choose('');
    }
  }
  function reorder(dir: number) {
    if (!p || !v) return;
    const peers = v.parts.filter((x) => x.parent === p.parent),
      i = peers.indexOf(p),
      other = peers[i + dir];
    if (!other) return;
    peers[i] = other;
    peers[i + dir] = p;
    const flatten = (parent?: string): Part[] =>
      (parent === p.parent
        ? peers
        : v.parts.filter((x) => x.parent === parent)
      ).flatMap((x) => [x, ...flatten(x.id)]);
    save({ ...v, parts: flatten() });
  }
  const attrs = p
    ? {
        path: ['d'],
        g: [],
        ellipse: ['cx', 'cy', 'rx', 'ry'],
        circle: ['cx', 'cy', 'r'],
        line: ['x1', 'x2', 'y1', 'y2'],
        polygon: ['points'],
        polyline: ['points'],
        text: ['text', 'x', 'y', 'fontSize', 'fontWeight'],
        rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
      }[p.tag]
    : [];
  return (
    <div className="scene-settings">
      {!v || !p ? (
        <>
          {node.kind === 'html' &&
            node.html?.includes('<svg') &&
            !node.javascript?.trim() && (
              <button onClick={() => convert(node.html!)}>
                Edit SVG paths
              </button>
            )}
          <button onClick={() => save(initialVector)}>
            Create vector drawing
          </button>
          <textarea
            rows={3}
            aria-label="SVG markup"
            placeholder="Paste SVG markup"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
          <button disabled={!source.trim()} onClick={() => convert(source)}>
            Import SVG
          </button>
        </>
      ) : (
        <>
          <div className="vector-drawing">
            <VectorGraphic
              vector={v}
              label="Choose a path"
              choose={choose}
              selected={p.id}
            />
          </div>
          <small>Click a part above to edit it.</small>
          <Choice
            label="SVG part"
            value={p.id}
            onChange={choose}
            options={v.parts.map((x, i) => [
              x.id,
              (x.parent ? '↳ ' : '') +
                (x.name ||
                  (x.tag === 'g'
                    ? 'Group'
                    : x.tag[0].toUpperCase() + x.tag.slice(1)) +
                    ' ' +
                    (i + 1)),
            ])}
          />
          <div key={p.id} className="scene-settings">
            {(['fill', 'stroke'] as const).map((k) => (
              <div className="scene-paint" key={k}>
                <input
                  aria-label={k + ' color'}
                  type="color"
                  value={p[k]?.match(/^#[\da-f]{6}$/i) ? p[k] : '#000000'}
                  onChange={(e) => change(k, e.target.value)}
                />
                <Field
                  label={k === 'fill' ? 'Fill' : 'Outline'}
                  value={p[k]}
                  text
                  set={(x) => change(k, x)}
                />
              </div>
            ))}
            <Field
              label="Line width"
              value={p.strokeWidth}
              set={(x) => change('strokeWidth', x)}
            />
            <Field
              label="Opacity 0–1"
              value={p.opacity}
              set={(x) => change('opacity', x)}
            />
            <label>
              Visible{' '}
              <Switch
                checked={!p.hidden}
                onCheckedChange={(x) => change('hidden', !x)}
              />
            </label>

            <details className="studio-subfold">
              <summary>Arrange & group</summary>
              <Field
                label="Name"
                value={p.name}
                text
                set={(x) => change('name', x)}
              />
              <Choice
                label="Group"
                value={p.parent || ''}
                options={[
                  ['', 'Root'],
                  ...v.parts
                    .slice(0, v.parts.indexOf(p))
                    .filter((x) => x.tag === 'g')
                    .map((x) => [x.id, x.name || x.id] as [string, string]),
                ]}
                onChange={(x) => change('parent', x || undefined)}
              />
              <Choice
                label="Insert"
                value=""
                onChange={(tag) => {
                  if (tag) add(tag as Part['tag']);
                }}
                options={[
                  ['', 'Add a part…'],
                  ['path', 'Path'],
                  ['g', 'Group'],
                  ['rect', 'Rectangle'],
                  ['circle', 'Circle'],
                  ['ellipse', 'Ellipse'],
                  ['line', 'Line'],
                  ['polygon', 'Polygon'],
                  ['polyline', 'Polyline'],
                  ['text', 'Text'],
                ]}
              />
              <div className="scene-actions">
                <button onClick={() => reorder(-1)}>↓ Move behind</button>
                <button onClick={() => reorder(1)}>↑ Move ahead</button>
              </div>
              <button disabled={v.parts.length === 1} onClick={remove}>
                {p.tag === 'g' ? 'Ungroup' : 'Remove part'}
              </button>
            </details>
            <details className="studio-subfold">
              <summary>Geometry & SVG data</summary>
              {attrs.map((k) => (
                <Field
                  key={k}
                  label={k === 'd' ? 'Path data' : k}
                  value={p[k as keyof Part] as string}
                  text={['d', 'points', 'text'].includes(k)}
                  set={(x) => change(k, x)}
                />
              ))}
              <Field
                label="Transform"
                value={p.transform}
                text
                set={(x) => change('transform', x)}
              />
              <Field
                label="View box"
                value={v.viewBox}
                text
                set={(viewBox) => save({ ...v, viewBox })}
              />
              <button onClick={() => patch({ vector: undefined })}>
                Restore original {node.kind === 'html' ? 'code' : 'shape'}
              </button>
            </details>
          </div>
        </>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
