import type { Frame } from '../document/scenes';
export type KeyRef = { id: string; at: number };
export type Clip = { id: string; frame: Frame; duration?: number };
export type Tracks = Map<string, Frame[]>;
// Saved tracks keep normalized positions. Project onto a common ruler for
// editing so a one-second shift is identical on short and long tracks.
const precise = (value: number) => Math.round(value * 1e8) / 1e8;
export const trackEnd = (seconds: number, ruler: number) =>
  seconds && ruler ? precise((100 * seconds) / ruler) : 100;
export function projectFrames(frames: Frame[], end: number, origin = 0) {
  return end === 100 && !origin
    ? frames
    : frames.map((f) => ({ ...f, at: precise(origin + (f.at * end) / 100) }));
}
export function localFrames(
  frames: Frame[],
  end: number,
  original: Frame[] = [],
  origin = 0,
) {
  if (end === 100 && !origin) return frames;
  const positions = new Map(
    original.map((f) => [precise(origin + (f.at * end) / 100), f.at]),
  );
  return frames.map((f) => ({
    ...f,
    // Independent rounding of a window's origin and span can put its
    // projected end a fraction past 100% in source coordinates.
    at:
      positions.get(f.at) ??
      Math.max(0, Math.min(100, precise((100 * (f.at - origin)) / end))),
  }));
}
export const sameKey = (a: KeyRef, b: KeyRef) => a.id === b.id && a.at === b.at;
export const selectedKey = (keys: KeyRef[], k: KeyRef) =>
  keys.some((x) => sameKey(x, k));
export function copyFrames(
  tracks: Tracks,
  keys: KeyRef[],
  duration = 0,
): Clip[] {
  return keys.map(({ id, at }) => {
    const f = tracks.get(id)?.find((k) => k.at === at);
    if (!f) throw Error('One of these keyframes changed. Select it again.');
    return { id, frame: structuredClone(f), ...(duration ? { duration } : {}) };
  });
}
export function pasteFrames(
  tracks: Tracks,
  clips: Clip[],
  target: string,
  at: number,
  ends?: Map<string, number>,
  duration = 0,
  starts?: Map<string, number>,
) {
  if (!clips.length) throw Error('Select and copy a keyframe first.');
  const one = clips.every((c) => c.id === clips[0].id);
  const first = Math.min(...clips.map((c) => c.frame.at));
  const changes: Tracks = new Map(),
    keys: KeyRef[] = [];
  for (const clip of clips) {
    const id = one ? target : clip.id;
    if (!tracks.has(id))
      throw Error('Add the source objects to this timeline first.');
    const scale = duration && clip.duration ? clip.duration / duration : 1;
    const time = precise(at + (clip.frame.at - first) * scale);
    if (time < (starts?.get(id) ?? 0))
      throw Error('Move the playhead to the start of the track or later.');
    if (time > (ends?.get(id) ?? 100) || time < 0)
      throw Error('Move the playhead earlier so all copied keys fit.');
    const list = changes.get(id) || [...tracks.get(id)!];
    const i = list.findIndex((f) => Math.abs(f.at - time) < 1e-8);
    const frame = { ...structuredClone(clip.frame), at: time };
    if (i < 0) list.push(frame);
    else list[i] = frame;
    if (list.length > 80) throw Error('A track supports up to 80 keyframes.');
    changes.set(id, list);
    keys.push({ id, at: time });
  }
  for (const [id, list] of changes) {
    if (list.length === 1)
      list.push({
        at:
          list[0].at === (starts?.get(id) ?? 0)
            ? (ends?.get(id) ?? 100)
            : (starts?.get(id) ?? 0),
      });
    list.sort((a, b) => a.at - b.at);
  }
  return { changes, keys };
}

// Keep the relative spacing and order of every selected key, even across rows.
export function slideFrames(
  tracks: Tracks,
  keys: KeyRef[],
  delta: number,
  ends?: Map<string, number>,
  starts?: Map<string, number>,
) {
  let min = -100,
    max = 100;
  const ids = new Set(keys.map((k) => k.id));
  const changes: Tracks = new Map();
  const moved: KeyRef[] = [];
  for (const id of ids) {
    const list = tracks.get(id);
    if (!list) throw Error('This object is no longer on the timeline.');
    list.forEach((f, i) => {
      const chosen = (k: Frame) => selectedKey(keys, { id, at: k.at });
      if (!chosen(f)) return;
      const before = list[i - 1],
        after = list[i + 1];
      const start = starts?.get(id) ?? 0;
      min = Math.max(min, start - f.at);
      const end = ends?.get(id) ?? 100;
      const gap = (end - start) / 1000;
      max = Math.min(max, end - f.at);
      if (before && !chosen(before))
        min = Math.max(min, Math.min(0, before.at + gap - f.at));
      if (after && !chosen(after))
        max = Math.min(max, Math.max(0, after.at - gap - f.at));
    });
  }
  const shift = Math.max(min, Math.min(delta, max));
  for (const id of ids) {
    changes.set(
      id,
      tracks.get(id)!.map((f) => {
        if (!selectedKey(keys, { id, at: f.at })) return f;
        const at = shift === 0 ? f.at : Math.round((f.at + shift) * 1e8) / 1e8;
        moved.push({ id, at });
        return { ...f, at };
      }),
    );
  }
  if (moved.length !== keys.length)
    throw Error('The selected keyframes changed. Select them again.');
  return { changes, keys: moved, shift };
}
export function deleteFrames(tracks: Tracks, keys: KeyRef[]) {
  const changes: Tracks = new Map();
  for (const id of new Set(keys.map((k) => k.id))) {
    const frames = tracks
      .get(id)
      ?.filter((f) => !selectedKey(keys, { id, at: f.at }));
    if (!frames || frames.length < 2)
      throw Error(
        'Keep at least two keys on each track. Remove the animation in Properties to clear a whole track.',
      );
    changes.set(id, frames);
  }
  return changes;
}
export function interval(frames: Frame[], at: number) {
  if (frames.length < 2) return;
  const right = frames.findIndex((k) => k.at > at);
  const i = right < 0 ? frames.length - 2 : Math.max(0, right - 1);
  return { left: frames[i], right: frames[i + 1] };
}
