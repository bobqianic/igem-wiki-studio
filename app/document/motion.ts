import type { Motion } from './template-design';
import { startCanvasBehaviors } from './canvas-behaviors';
export function motionAttrs(m?: Motion): Record<string, string> {
  if (!m) return {};
  return {
    'data-fx': m.preset,
    'data-fx-trigger': m.trigger || 'load',
    'data-fx-time': String(m.duration ?? 900),
    'data-fx-wait': String(m.delay ?? 0),
    'data-fx-repeat': m.loop ? 'yes' : 'no',
  };
}
// Playback uses the browser animation API, preserving other author animations.
export function startEffects(root: HTMLElement) {
  const stopBehaviors = startCanvasBehaviors(root);
  const frames: Record<string, Keyframe[]> = {
    fade: [{ opacity: 0 }, { opacity: 1 }],
    rise: [
      { opacity: 0, translate: '0 28px' },
      { opacity: 1, translate: '0 0' },
    ],
    slide: [
      { opacity: 0, translate: '-32px 0' },
      { opacity: 1, translate: '0 0' },
    ],
    zoom: [
      { opacity: 0, scale: 0.76 },
      { opacity: 1, scale: 1 },
    ],
    float: [
      { translate: '0 0' },
      { translate: '0 -14px' },
      { translate: '0 0' },
    ],
    pulse: [{ scale: 1 }, { scale: 1.08 }, { scale: 1 }],
    spin: [{ rotate: '0deg' }, { rotate: '360deg' }],
    bounce: [
      { translate: '0 0' },
      { translate: '0 -20px' },
      { translate: '0 0' },
      { translate: '0 -6px' },
      { translate: '0 0' },
    ],
  };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const running = new Map<HTMLElement, Animation>();
  const cancel = (el: HTMLElement) => {
    running.get(el)?.cancel();
    running.delete(el);
  };
  function play(el: HTMLElement) {
    cancel(el);
    const d = el.dataset,
      key = d.fx || '';
    if (!Object.hasOwn(frames, key) || reduced.matches || !el.animate) return;
    const anim = el.animate(frames[key], {
      duration: Number(d.fxTime),
      delay: Number(d.fxWait),
      iterations: d.fxRepeat === 'yes' ? Infinity : 1,
      easing: key === 'spin' ? 'linear' : 'ease-in-out',
      fill: 'backwards',
    });
    anim.onfinish = () => {
      if (running.get(el) === anim) running.delete(el);
    };
    running.set(el, anim);
  }
  const observer =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver((entries) => {
          for (const entry of entries)
            if (entry.isIntersecting) {
              play(entry.target as HTMLElement);
              observer?.unobserve(entry.target);
            }
        });
  const registered = new Set<HTMLElement>();
  function setup(el: HTMLElement) {
    cancel(el);
    observer?.unobserve(el);
    if (!el.dataset.fx) return;
    registered.add(el);
    if (el.dataset.fxTrigger === 'view' && observer) observer.observe(el);
    else if (['view', 'load'].includes(el.dataset.fxTrigger || '')) play(el);
  }
  const scan = (node: Element) => {
    if (node instanceof HTMLElement && node.matches('[data-fx]')) setup(node);
    node.querySelectorAll<HTMLElement>('[data-fx]').forEach(setup);
  };
  scan(root);
  const update = new MutationObserver((changes) => {
    const changed = new Set<HTMLElement>();
    let removed = false;
    for (const c of changes) {
      if (c.type === 'attributes') changed.add(c.target as HTMLElement);
      else {
        for (const n of c.addedNodes) if (n instanceof Element) scan(n);
        if (c.removedNodes.length) removed = true;
      }
    }
    if (removed)
      for (const el of registered)
        if (!root.contains(el)) {
          cancel(el);
          observer?.unobserve(el);
          registered.delete(el);
        }
    changed.forEach(setup);
  });
  update.observe(root, {
    childList: true,
    subtree: true,
    attributeFilter: Object.keys(motionAttrs({ preset: 'fade' })),
  });
  function trigger(e: Event) {
    if (!(e.target instanceof Element)) return;
    const click = e.type === 'click';
    const el = e.target.closest<HTMLElement>(
      click ? '[data-fx-trigger="click"]' : '[data-fx-trigger="hover"]',
    );
    if (!el || !root.contains(el)) return;
    if (
      e instanceof MouseEvent &&
      e.relatedTarget instanceof Node &&
      el.contains(e.relatedTarget)
    )
      return;
    if (e.type === 'pointerout') cancel(el);
    else play(el);
  }
  const events = ['pointerover', 'pointerout', 'click'];
  events.forEach((k) => root.addEventListener(k, trigger, true));
  const refresh = () => registered.forEach(setup);
  reduced.addEventListener('change', refresh);
  return () => {
    stopBehaviors();
    update.disconnect();
    observer?.disconnect();
    events.forEach((k) => root.removeEventListener(k, trigger, true));
    reduced.removeEventListener('change', refresh);
    registered.forEach(cancel);
  };
}
