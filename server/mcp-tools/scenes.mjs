import { importVector, nodeLocked, validateLayout } from '../shared.mjs';
import { normalizeTrack } from './native-motion.mjs';
import { tool, str, bool, version, object } from './editing.mjs';

const num = { type: 'number' };
const optional = (schema) => ({ anyOf: [schema, { type: 'null' }] });
const breakpoints = (schema) =>
  object({ desktop: schema, tablet: schema, mobile: schema });
const frame = object({
  at: {
    ...num,
    description:
      'Position from 0 to 100 percent. Provide either at or seconds.',
  },
  seconds: {
    ...num,
    minimum: 0,
    maximum: 600,
    description: 'Time on a timed track, in seconds from its start.',
  },
  easing: {
    anyOf: [
      {
        type: 'string',
        enum: ['linear', 'ease-in', 'ease-out', 'ease-in-out', 'hold'],
      },
      {
        type: 'array',
        minItems: 4,
        maxItems: 4,
        items: { type: 'number', minimum: 0, maximum: 1 },
      },
    ],
    description:
      'Timing from this key to the next. A custom curve is [x1,y1,x2,y2].',
  },
  x: num,
  y: num,
  scale: num,
  opacity: num,
  rotate: num,
  z: { type: 'integer' },
});
frame.oneOf = [{ required: ['at'] }, { required: ['seconds'] }];
const box = object({
  left: num,
  right: num,
  top: num,
  bottom: num,
  width: num,
  height: num,
  minWidth: num,
  maxWidth: num,
  ratio: num,
  hidden: bool,
});
export const sceneProperties = {
  playback: optional(
    object(
      {
        trigger: {
          type: 'string',
          enum: ['scroll', 'enter', 'load', 'click', 'hover'],
        },
        duration: {
          type: 'number',
          minimum: 0.1,
          maximum: 600,
          description: 'Seconds for one pass, default 3.',
        },
        start: {
          type: 'number',
          minimum: 0,
          maximum: 86400,
          description:
            'Seconds after trigger or scroll progress percent for follow-scroll.',
        },
        trimIn: {
          type: 'number',
          minimum: 0,
          maximum: 100,
          description: 'First visible source position in percent (default 0).',
        },
        trimOut: {
          type: 'number',
          minimum: 0,
          maximum: 100,
          description: 'Last visible source position in percent (default 100).',
        },
        scrollSpan: {
          type: 'number',
          minimum: 0.1,
          maximum: 100,
          description:
            'Untrimmed length for follow-scroll, in percentage points.',
        },
        loop: bool,
        reverse: bool,
        alternate: bool,
      },
      ['trigger'],
    ),
  ),
  scene: optional(
    object({ pin: bool, distance: num, mobileDistance: num }, [
      'pin',
      'distance',
    ]),
  ),
  constraints: optional(breakpoints(box)),
  track: optional(
    breakpoints({ type: 'array', items: frame, minItems: 2, maxItems: 80 }),
  ),
  vector: optional(
    object(
      {
        viewBox: str,
        parts: {
          type: 'array',
          items: { type: 'object' },
          minItems: 1,
          maxItems: 300,
        },
      },
      ['viewBox', 'parts'],
    ),
  ),
};
export function bindScenes({
  tools,
  page,
  readLayout,
  project,
  fail,
  writeLayout,
  seen,
}) {
  tools.update_scene_objects = tool(
    'Edit multiple objects on one timeline in one saved page edit. Set playback per object. Set trigger to load (page load), enter (scroll into view), click or hover and duration to 0.1–600 seconds (default 3). Move a track with playback.start (delay in seconds after its trigger, or percent for follow-scroll). Non-destructive trimIn and trimOut are 0–100 source percentages. Timed end = start + duration * (trimOut - trimIn) / 100. Follow-scroll uses scrollSpan instead of duration and must finish by 100%. For a sequence use load without looping and set each start to the previous end plus the gap. Key seconds are relative to the untrimmed source. Optional loop repeats, reverse starts at the end, alternate with loop goes back and forth. Omitted playback or trigger scroll follows scroll position directly, supports reverse and has no loop. For update_scene_objects use seconds on timed keys or at in 0–100 percent. get_page returns normalized at = 100 * seconds / duration. For insert_canvas_elements and update_section use at. Read get_page first. Set scene on a section (pin keeps its children sticky, distance and mobileDistance are extra viewport heights in percent, 0–2000). Tracks use the nearest ancestor scene or their own viewport transit. Frames in increasing order at 0–100, x/y translate in percent of the object, scale multiplier, rotate degrees, opacity 0–1, integer z. Optional easing applies to the interval after each key. Use linear (default), ease-in, ease-out, ease-in-out, hold or [x1,y1,x2,y2] controls in 0–1. Retime or paste keys by submitting the full revised arrays for all affected objects together. Unspecified frame fields use identity. Each breakpoint replaces the wider one, mobile ≤760px, tablet ≤1000px. Box left/right/top/bottom pin to the containing block in percent, width percent, height/minWidth/maxWidth px, ratio width divided by height. Use {} for flow. Convert standalone SVG on html via importSvg:true, or pass SVG markup in svg on a shape or html. Alternatively set vector {viewBox,parts:[{id,tag:"g"|"path"|"circle"|"ellipse"|"rect"|"line"|"polygon"|"polyline"|"text",parent?,name?,d?,fill?,stroke?,strokeWidth?,transform?,opacity?,hidden?,...geometry}]}. Parents precede children. Patch one part via partId and partChanges. Null clears a property. Same settings supported by insert_canvas_elements props and update_section changes.',
    {
      page: str,
      ifVersion: version,
      designVersion: version,
      updates: {
        type: 'array',
        minItems: 1,
        maxItems: 200,
        items: object(
          {
            id: str,
            ...sceneProperties,
            importSvg: bool,
            svg: str,
            partId: str,
            partChanges: { type: 'object' },
          },
          ['id'],
        ),
      },
    },
    ['page', 'ifVersion', 'designVersion', 'updates'],
    (a) => {
      const slug = page(a.page),
        saved = readLayout(project, slug);
      if (
        saved.version !== a.ifVersion ||
        (project.select.get('site:design')?.version || 0) !== a.designVersion
      )
        throw fail(409, 'The page or design changed. Read get_page first.');
      if (
        !Array.isArray(a.updates) ||
        !a.updates.length ||
        a.updates.length > 200
      )
        throw fail(400, 'Choose 1–200 objects.');
      const next = structuredClone(saved.layout);
      for (const change of a.updates) {
        const n = next.nodes.find((n) => n.id === change?.id && !n.deleted);
        if (!n || nodeLocked(next, n.id))
          throw fail(400, 'Unknown or locked object.');
        for (const k of Object.keys(change)) {
          if (Object.hasOwn(sceneProperties, k)) {
            if (change[k] === null) delete n[k];
            else n[k] = change[k];
          } else if (
            !['id', 'svg', 'importSvg', 'partId', 'partChanges'].includes(k)
          )
            throw fail(400, 'Unknown scene field ' + k);
        }
        if (change.track && typeof change.track === 'object') {
          // The persisted model uses normalized positions so duration edits
          // leave key spacing and responsive overrides intact.
          n.track = structuredClone(change.track);
          normalizeTrack(n, fail);
        }
        if (change.importSvg || change.svg !== undefined) {
          if (change.importSvg && n.javascript?.trim())
            throw fail(400, 'Convert a static SVG without JavaScript.');
          try {
            n.vector = importVector(change.svg ?? n.html);
          } catch (e) {
            throw fail(400, e.message);
          }
        }
        if (change.partId !== undefined || change.partChanges !== undefined) {
          if (
            !Array.isArray(n.vector?.parts) ||
            !change.partChanges ||
            typeof change.partChanges !== 'object' ||
            Array.isArray(change.partChanges)
          )
            throw fail(400, 'Supply partId and partChanges for a vector.');
          const part = n.vector.parts.find((p) => p?.id === change.partId);
          if (!part) throw fail(400, 'Unknown vector part.');
          for (const [k, v] of Object.entries(change.partChanges)) {
            if (
              ['id', 'tag', '__proto__', 'prototype', 'constructor'].includes(k)
            )
              throw fail(400, 'Use a complete vector to change part identity.');
            if (v === null) delete part[k];
            else part[k] = v;
          }
        }
      }
      if (!validateLayout(next))
        throw fail(
          400,
          'Invalid scene, keyframe, constraint or SVG part. No changes saved.',
        );
      writeLayout(slug, () => next, a.ifVersion);
      seen(slug);
      return {
        ok: true,
        version: readLayout(project, slug).version,
        updated: a.updates.map((u) => u.id),
      };
    },
  );
}
