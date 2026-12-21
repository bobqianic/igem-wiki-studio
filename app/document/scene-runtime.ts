import {
  applicable,
  timed,
  trackWindow,
  clippedFrames,
  sourcePosition,
  type Playback,
  interpolate,
  screenAt,
  type Frame,
  type SceneSettings,
} from './scenes';

// The browser owns timed animation playback. No requestAnimationFrame loop
// runs on the published page while a trigger waits or an animation repeats.
function clockPlayer(el: HTMLElement, frames: Frame[], p: Playback) {
  const win = el.ownerDocument.defaultView!;
  const window = trackWindow(p);
  const points = [...clippedFrames(frames, p)];
  if (points[0].at > 0) points.unshift({ ...points[0], at: 0 });
  if (points.at(-1)!.at < 100) points.push({ ...points.at(-1)!, at: 100 });
  const motion: Keyframe[] = [],
    style: Keyframe[] = [];
  for (const f of points) {
    const ease = f.easing;
    const easing = Array.isArray(ease)
      ? 'cubic-bezier(' + ease.join(',') + ')'
      : ease === 'hold'
        ? 'steps(1, end)'
        : ease || 'linear';
    const key = { offset: f.at / 100, easing };
    const effect = poseEffect(interpolate(points, f.at), frames);
    motion.push({ ...key, transform: effect[0].transform, composite: 'add' });
    if (effect.length > 2) {
      const { offset, composite, ...values } = effect[1];
      style.push({ ...key, ...values });
    }
  }
  const options: KeyframeAnimationOptions = {
    delay: window.start * 1000,
    duration: window.length * 1000,
    iterations: p.loop ? Infinity : 1,
    fill: 'both',
    direction:
      p.loop && p.alternate
        ? p.reverse
          ? 'alternate-reverse'
          : 'alternate'
        : p.reverse
          ? 'reverse'
          : 'normal',
  };
  const animations = [el.animate(motion, options)];
  if (style.length) animations.push(el.animate(style, options));
  let running = false,
    paused = false;
  const reset = () => {
    running = false;
    for (const a of animations) {
      a.pause();
      a.currentTime = 0;
    }
  };
  function start() {
    running = true;
    for (const a of animations) {
      a.currentTime = 0;
      if (!paused) a.play();
    }
  }
  const events = new AbortController();
  const signal = events.signal;
  let observer: IntersectionObserver | undefined;
  const addedTab =
    !el.hasAttribute('tabindex') &&
    !el.matches('a[href],button') &&
    !el.querySelector('a[href],button,input,select,textarea,[tabindex]');
  const focusable =
    addedTab && (p.trigger === 'click' || p.trigger === 'hover');
  if (focusable) el.tabIndex = 0;
  const addRole =
    focusable && p.trigger === 'click' && !el.hasAttribute('role');
  if (addRole) el.setAttribute('role', 'button');
  reset();
  if (p.trigger === 'enter' && win.IntersectionObserver) {
    observer = new win.IntersectionObserver((entries) => {
      if (!signal.aborted && entries.some((e) => e.isIntersecting)) {
        observer?.disconnect();
        start();
      }
    });
    observer.observe(el);
  } else if (p.trigger === 'click') {
    const click = () => (running && p.loop ? reset() : start());
    el.addEventListener('click', click, { signal });
    if (focusable)
      el.addEventListener(
        'keydown',
        (e) => {
          if (
            e.target === el &&
            !e.repeat &&
            (e.key === 'Enter' || e.key === ' ')
          ) {
            e.preventDefault();
            click();
          }
        },
        { signal },
      );
  } else if (p.trigger === 'hover') {
    // Moving the animated element itself out from under the pointer must
    // not cause a reset/re-enter loop. Keep its original hit area active.
    let bounds: DOMRect | undefined,
      focused = false;
    const leave = () => {
      bounds = undefined;
      win.removeEventListener('pointermove', move);
      if (!focused) reset();
    };
    const move = (e: PointerEvent) => {
      if (!bounds || (e.target instanceof Node && el.contains(e.target)))
        return;
      if (
        e.clientX < bounds.left ||
        e.clientX > bounds.right ||
        e.clientY < bounds.top ||
        e.clientY > bounds.bottom
      )
        leave();
    };
    el.addEventListener(
      'pointerenter',
      () => {
        if (bounds) return;
        bounds = el.getBoundingClientRect();
        win.addEventListener('pointermove', move, { signal });
        start();
      },
      { signal },
    );
    el.addEventListener(
      'pointerleave',
      (e) => {
        if (e.relatedTarget === null || e.pointerType === 'touch') leave();
        else if (
          bounds &&
          (e.clientX < bounds.left ||
            e.clientX > bounds.right ||
            e.clientY < bounds.top ||
            e.clientY > bounds.bottom)
        )
          leave();
      },
      { signal },
    );
    win.addEventListener('blur', leave, { signal });
    el.addEventListener(
      'focusin',
      () => {
        focused = true;
        if (!running) start();
      },
      { signal },
    );
    el.addEventListener(
      'focusout',
      () => {
        focused = false;
        if (!bounds) reset();
      },
      { signal },
    );
  } else start();
  return {
    pause(value: boolean) {
      if (paused === value) return;
      paused = value;
      if (running)
        for (const a of animations) {
          if (a.playState !== 'finished') value ? a.pause() : a.play();
        }
    },
    stop() {
      events.abort();
      observer?.disconnect();
      if (focusable) el.removeAttribute('tabindex');
      if (addRole) el.removeAttribute('role');
      for (const a of animations) a.cancel();
    },
  };
}

// One read per scene per frame. Use additive transforms so layout, designer
// rotations and animation presets still own their original CSS properties.
export function timelinePlayer(root: HTMLElement) {
  // Measurements below animated parents depend on the parent's current pose.
  // Independent scenes can all be read together, even on long pages.
  const independent = new Set<HTMLElement>();
  const pinned = new Set<HTMLElement>();
  const tracks = new Map<
    HTMLElement,
    {
      frames: NonNullable<SceneSettings['track']>;
      scene: HTMLElement;
      animation?: Animation;
      config: string;
      playback?: Playback;
      clock?: ReturnType<typeof clockPlayer>;
      prev: number;
      screen?: string;
      applied?: Frame[];
    }
  >();
  const scan = () => {
    const old = new Map(tracks);
    tracks.clear();
    independent.clear();
    pinned.clear();
    for (const el of root.querySelectorAll<HTMLElement>(
      '[data-scroll-track]',
    )) {
      const scene =
        el.parentElement?.closest<HTMLElement>('[data-scroll-scene]') || el;
      if (
        scene !== el &&
        scene.dataset.scrollScene &&
        JSON.parse(scene.dataset.scrollScene).pin
      )
        pinned.add(scene);
      if (
        !scene.parentElement?.closest('[data-scroll-track]') &&
        (scene === el || !scene.hasAttribute('data-scroll-track'))
      )
        independent.add(scene);
      const config = JSON.stringify([
        el.dataset.scrollTrack,
        el.dataset.trackPlayback,
      ]);
      const prev = old.get(el);
      if (prev?.config === config && prev.scene === scene) {
        tracks.set(el, prev);
        old.delete(el);
        continue;
      }
      tracks.set(el, {
        config,
        playback: el.dataset.trackPlayback
          ? JSON.parse(el.dataset.trackPlayback)
          : undefined,
        scene,
        frames: JSON.parse(el.dataset.scrollTrack!),
        prev: -1,
      });
    }
    for (const t of old.values()) {
      t.animation?.cancel();
      t.clock?.stop();
    }
  };
  scan();
  const win = root.ownerDocument.defaultView!;
  function position(scene: HTMLElement, viewport: number, pin: boolean) {
    const r = scene.getBoundingClientRect();
    const ratio = pin
      ? -r.top / Math.max(1, r.height - viewport)
      : (viewport - r.top) / (viewport + r.height);
    return 100 * Math.max(0, Math.min(1, ratio));
  }
  function update(
    reduced: boolean,
    scrub?: {
      id: string;
      at: number;
      editing?: string;
      tracks?: Map<string, Frame[]>;
      times?: Map<string, number>;
    },
    paused = false,
  ) {
    if (!tracks.size) return;
    const layout =
      root.ownerDocument.documentElement.hasAttribute('data-studio-layout');
    const screen = screenAt(win.innerWidth),
      progress = new Map<HTMLElement, number>();
    const viewport = win.innerHeight;
    if (!paused && !reduced) {
      // Alternating effect removal and getBoundingClientRect for each track
      // forces a full layout per object. Suspend the independent effects as
      // a batch, read their original boxes, then restore before painting.
      const suspended = new Map<Animation, AnimationEffect>();
      try {
        for (const [el, t] of tracks) {
          if (
            !independent.has(t.scene) ||
            (t.scene !== el && tracks.has(t.scene)) ||
            (scrub &&
              (scrub.id === t.scene.dataset.layerId ||
                scrub.editing === el.dataset.layerId ||
                scrub.tracks?.has(el.dataset.layerId || ''))) ||
            timed(t.playback) ||
            !applicable(t.frames, screen)?.length
          )
            continue;
          progress.set(t.scene, 0);
          if (el === t.scene && t.animation?.effect) {
            suspended.set(t.animation, t.animation.effect);
            t.animation.effect = null;
          }
        }
        for (const scene of progress.keys())
          progress.set(
            scene,
            position(scene, viewport, pinned.has(scene) && !tracks.has(scene)),
          );
      } finally {
        for (const [anim, effect] of suspended) anim.effect = effect;
      }
    }
    for (const [el, t] of tracks) {
      const row = scrub?.tracks?.get(el.dataset.layerId || '');
      const frames = row || applicable(t.frames, screen);
      // A scrub temporarily takes ownership of the pose, including
      // other rows on the same timeline. Restore their triggers on exit.
      const overridden =
        row !== undefined ||
        (scrub &&
          (scrub.id === t.scene.dataset.layerId ||
            scrub.editing === el.dataset.layerId));
      const resting = layout && !overridden && !!timed(t.playback);
      const clock = !!(
        !resting &&
        frames?.length &&
        !reduced &&
        !overridden &&
        timed(t.playback) &&
        el.animate
      );
      if (t.clock && (!clock || t.applied !== frames)) {
        t.clock.stop();
        t.clock = undefined;
      }
      if (clock && frames && t.playback) {
        if (!t.clock) {
          t.animation?.cancel();
          t.animation = undefined;
          t.prev = -1;
          t.applied = frames;
          t.clock = clockPlayer(el, frames, t.playback);
        }
        t.clock.pause(paused);
        continue;
      }
      // During a gesture the editor paints a temporary pose for this one layer.
      if (
        resting ||
        !frames?.length ||
        reduced ||
        (scrub?.editing && scrub.editing === el.dataset.layerId)
      ) {
        t.animation?.cancel();
        t.animation = undefined;
        t.prev = -1;
        continue;
      }
      if (paused && !scrub && t.animation) continue;
      const s = t.scene;
      let at = row
        ? (scrub?.times?.get(el.dataset.layerId || '') ?? scrub?.at)
        : progress.get(s);
      if (at === undefined) {
        // An independent track must measure its original box, not the result
        // of its previous keyframe, or scrolling back will follow another path.
        if (scrub && scrub.id === s.dataset.layerId) at = scrub.at;
        else {
          const effect = s === el ? t.animation?.effect : undefined;
          if (effect) t.animation!.effect = null;
          at = position(s, viewport, s !== el && pinned.has(s));
          if (effect) t.animation!.effect = effect;
        }
        progress.set(s, at);
      }
      if (t.playback && !overridden) at = sourcePosition(t.playback, at, 100);
      if (t.prev === at && t.screen === screen && t.applied === frames)
        continue;
      t.prev = at;
      t.applied = frames;
      t.screen = screen;
      const f = interpolate(frames, at);
      if (!el.animate) continue;
      const frameset = poseEffect(f, frames);
      if (!t.animation) {
        t.animation = el.animate(frameset, { duration: 1, fill: 'both' });
        t.animation.pause();
        t.animation.currentTime = 0;
      } else {
        (t.animation.effect as KeyframeEffect).setKeyframes(frameset);
      }
    }
  }
  return {
    update,
    scan,
    stop: () => {
      for (const t of tracks.values()) {
        t.animation?.cancel();
        t.clock?.stop();
      }
      tracks.clear();
    },
  };
}
// The editor and published site must compose transforms in exactly the same order.
export function poseEffect(
  f: ReturnType<typeof interpolate>,
  frames: Parameters<typeof interpolate>[0],
) {
  const style: Keyframe = {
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
    ...(frames.some((k) => k.opacity !== undefined)
      ? { opacity: f.opacity }
      : {}),
    ...(f.z !== undefined ? { zIndex: String(f.z) } : {}),
  };
  // Replace opacity and z independently, while leaving base transforms intact.
  const frameset: Keyframe[] = [
    { transform: style.transform, composite: 'add', offset: 0 },
    { transform: style.transform, composite: 'add', offset: 1 },
  ];
  if (style.opacity !== undefined || style.zIndex !== undefined) {
    const { transform, ...other } = style;
    frameset.splice(
      1,
      0,
      { ...other, composite: 'replace', offset: 0 },
      { ...other, composite: 'replace', offset: 1 },
    );
  }
  return frameset;
}
