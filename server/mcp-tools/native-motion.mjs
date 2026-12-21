import { parseCanvasStyle } from '../shared.mjs';

const presets = {
  fade: [
    { at: 0, opacity: 0 },
    { at: 100, opacity: 1 },
  ],
  rise: [
    { at: 0, y: 20, opacity: 0 },
    { at: 100, y: 0, opacity: 1 },
  ],
  slide: [
    { at: 0, x: -30, opacity: 0 },
    { at: 100, x: 0, opacity: 1 },
  ],
  zoom: [
    { at: 0, scale: 0.8 },
    { at: 100, scale: 1 },
  ],
  spin: [
    { at: 0, rotate: 0 },
    { at: 100, rotate: 360 },
  ],
  pulse: [
    { at: 0, scale: 1 },
    { at: 50, scale: 1.12 },
    { at: 100, scale: 1 },
  ],
};
export const animationSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    preset: { type: 'string', enum: Object.keys(presets) },
    trigger: {
      type: 'string',
      enum: ['enter', 'load', 'hover', 'click', 'scroll'],
    },
    duration: { type: 'number', minimum: 0.1, maximum: 600 },
    start: { type: 'number', minimum: 0 },
    loop: { type: 'boolean' },
    reverse: { type: 'boolean' },
    alternate: { type: 'boolean' },
    easing: {
      type: 'string',
      enum: ['linear', 'ease-in', 'ease-out', 'ease-in-out', 'hold'],
    },
  },
  required: ['preset'],
};

export function normalizeTrack(node, fail) {
  if (!node.track || typeof node.track !== 'object') return;
  for (const list of Object.values(node.track)) {
    if (!Array.isArray(list)) continue;
    for (const f of list) {
      if (!f || typeof f !== 'object' || !Object.hasOwn(f, 'seconds')) continue;
      const length = node.playback?.duration ?? 3;
      if (
        Object.hasOwn(f, 'at') ||
        !node.playback ||
        node.playback.trigger === 'scroll' ||
        !Number.isFinite(f.seconds) ||
        f.seconds < 0 ||
        f.seconds > length
      )
        throw fail(
          400,
          'Use seconds within the track duration on a timed animation, or at from 0 to 100.',
        );
      f.at = Math.round((f.seconds / length) * 1e10) / 1e8;
      delete f.seconds;
    }
  }
}
export function animate(props, settings, fail) {
  if (settings !== undefined) {
    if (
      !settings ||
      typeof settings !== 'object' ||
      !Object.hasOwn(presets, settings.preset) ||
      Object.keys(settings).some(
        (k) => !Object.hasOwn(animationSchema.properties, k),
      ) ||
      props.track ||
      props.playback
    )
      throw fail(
        400,
        'Supply one animation preset or a native track with playback.',
      );
    const { preset, easing, trigger = 'enter', ...options } = settings;
    props.track = {
      desktop: presets[preset].map((f) => ({
        ...f,
        ...(easing ? { easing } : {}),
      })),
    };
    props.playback = {
      trigger,
      ...(trigger === 'scroll' ? {} : { duration: 1 }),
      ...options,
    };
  }
  normalizeTrack(props, fail);
}

// Translate only effects with an exact timeline equivalent. Never evaluate CSS
// or try to recreate scripting, layout animation, or pixel-based translations.
const unsupported = () => {
  throw Error('Unsupported animation or CSS.');
};
function frame(rule) {
  const at =
    rule.selector === 'from'
      ? 0
      : rule.selector === 'to'
        ? 100
        : /^\d+(?:\.\d+)?%$/.test(rule.selector)
          ? parseFloat(rule.selector)
          : unsupported();
  const result = { at };
  for (const d of rule.nodes) {
    if (d.type === 'comment') continue;
    if (d.type !== 'decl' || d.important) unsupported();
    if (d.prop === 'opacity' && /^(?:\d*\.)?\d+$/.test(d.value))
      result.opacity = Number(d.value);
    else if (d.prop === 'transform') {
      if (d.value === 'none') {
        Object.assign(result, { scale: 1, x: 0, y: 0, rotate: 0 });
        continue;
      }
      const match =
        /^(scale|rotate|translateX|translateY)\((-?(?:\d*\.)?\d+)(%|deg)?\)$/.exec(
          d.value,
        );
      if (!match) unsupported();
      const [, fn, val, unit] = match;
      if (
        unit !==
        { scale: undefined, rotate: 'deg', translateX: '%', translateY: '%' }[
          fn
        ]
      )
        unsupported();
      result[
        { scale: 'scale', rotate: 'rotate', translateX: 'x', translateY: 'y' }[
          fn
        ]
      ] = Number(val);
    } else unsupported();
  }
  return result;
}
export function canvasStyles(css) {
  const rules = [],
    tracks = new Map();
  if (css)
    for (const r of parseCanvasStyle(css).nodes) {
      if (r.type === 'comment') continue;
      if (r.type === 'atrule' && r.name === 'keyframes' && r.nodes) {
        const keys = r.nodes.filter((n) => n.type !== 'comment').map(frame);
        if (keys[0]?.at !== 0 || keys.at(-1)?.at !== 100) unsupported();
        tracks.set(r.params, keys);
      } else if (
        r.type === 'rule' &&
        /^(?:[.#][\w-]+|[a-z][a-z0-9]*)$/i.test(r.selector)
      )
        rules.push(r);
      else unsupported();
    }
  function declaration(out, d) {
    if (d.type === 'comment') return;
    if (d.type !== 'decl' || d.important) unsupported();
    const v = d.value.trim();
    const colors = {
      color: 'textColor',
      'background-color': 'background',
      background: 'background',
      'border-color': 'borderColor',
    };
    const lengths = {
      'font-size': 'fontSize',
      padding: 'padding',
      'border-radius': 'radius',
      'min-height': 'minHeight',
      'margin-top': 'marginTop',
      'margin-bottom': 'marginBottom',
    };
    if (
      Object.hasOwn(colors, d.prop) &&
      /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(v)
    ) {
      out[colors[d.prop]] =
        v.length === 4 ? v.replace(/[\da-f]/gi, (c) => c + c) : v;
    } else if (Object.hasOwn(lengths, d.prop) && /^(0|\d+px)$/.test(v))
      out[lengths[d.prop]] = parseInt(v);
    else if (d.prop === 'text-align' && /^(left|center|right)$/.test(v))
      out.align = v;
    else if (d.prop === 'font-weight' && /^\d{3}$/.test(v))
      out.fontWeight = Number(v);
    else if (d.prop === 'animation') {
      const parts = v.split(/\s+/),
        name = parts.shift(),
        duration = parts.shift();
      if (!tracks.has(name) || !/^(?:\d*\.)?\d+(ms|s)$/.test(duration))
        unsupported();
      const playback = {
        trigger: 'load',
        duration: parseFloat(duration) / (duration.endsWith('ms') ? 1000 : 1),
      };
      let easing = [0.25, 0.1, 0.25, 1];
      for (const token of parts) {
        if (['linear', 'ease-in', 'ease-out', 'ease-in-out'].includes(token))
          easing = token;
        else if (['infinite', 'alternate', 'reverse'].includes(token))
          playback[token === 'infinite' ? 'loop' : token] = true;
        else if (!['both', 'forwards', 'ease', 'normal'].includes(token))
          unsupported();
      }
      out.playback = playback;
      out.track = { desktop: tracks.get(name).map((k) => ({ ...k, easing })) };
    } else unsupported();
  }
  // These rules each have a single simple selector. Preserve source order
  // within the same specificity, then apply the inline declarations last.
  const priority = (r) =>
    r.selector.startsWith('#') ? 2 : r.selector.startsWith('.') ? 1 : 0;
  rules.sort((a, b) => priority(a) - priority(b));
  const used = new Set();
  return {
    properties(tag, attrs) {
      const out = {};
      for (const r of rules) {
        const s = r.selector;
        if (
          s === tag ||
          (attrs.id && s === '#' + attrs.id) ||
          (s.startsWith('.') && attrs.class?.split(/\s+/).includes(s.slice(1)))
        ) {
          used.add(r);
          r.nodes.forEach((d) => declaration(out, d));
        }
      }
      if (attrs.style) {
        const sheet = parseCanvasStyle('x{' + attrs.style + '}');
        if (sheet.nodes.length !== 1) unsupported();
        sheet.nodes[0].nodes.forEach((d) => declaration(out, d));
      }
      if (/^h[123]$/.test(tag) && out.fontSize) {
        out.headingSize = out.fontSize;
        delete out.fontSize;
      }
      return out;
    },
    check() {
      if (rules.some((r) => !used.has(r))) unsupported();
    },
  };
}
