import { poseEffect } from '../document/scene-runtime';
import type { Frame } from '../document/scenes';
import { determinant, minus, shape, type Axis, type Pose } from './motion-keys';

function middle(element: HTMLElement) {
  const r = element.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

// This owns just one paused Web Animation. It never edits the element's
// inline style, designer geometry, layer parent or saved data.
export function motionPreview(frame: HTMLIFrameElement, id: string) {
  let element: HTMLElement | undefined,
    animation: Animation | undefined,
    axes: Axis | undefined;
  let scene = '',
    time = -1;
  let owner: Document | undefined;
  function clear() {
    animation?.cancel();
    owner?.documentElement.removeAttribute('data-motion-editing');
    owner?.dispatchEvent(new CustomEvent('studio-scrub', { detail: null }));
    element = undefined;
    owner = undefined;
    axes = undefined;
    animation = undefined;
    time = -1;
  }
  function paint(
    pose: Pose,
    frames: Frame[],
    at: number,
    remeasure = false,
    tracks?: Map<string, Frame[]>,
    times?: Map<string, number>,
  ) {
    const doc = frame.contentDocument;
    if (!doc || !frame.contentWindow) return;
    if (!element?.isConnected || owner !== doc) {
      clear();
      const next = doc.querySelector<HTMLElement>(
        '[data-layer-id="' + CSS.escape(id) + '"]',
      );
      if (!next) return;
      element = next;
      owner = doc;
      doc.documentElement.setAttribute('data-motion-editing', '');
    }
    const parent = element.parentElement?.closest<HTMLElement>(
      '[data-scroll-scene]',
    );
    const sceneId = element.hasAttribute('data-scroll-scene')
      ? id
      : parent?.dataset.layerId || id;
    if (time !== at || scene !== sceneId || remeasure || times) {
      scene = sceneId;
      time = at;
      doc.dispatchEvent(
        new CustomEvent('studio-scrub', {
          detail: { id: scene, at, editing: id, tracks, times },
        }),
      );
    }
    if (!animation) {
      animation = element.animate([], { duration: 1, fill: 'both' });
      animation.pause();
      animation.currentTime = 0;
    }
    const effect = animation.effect as KeyframeEffect;
    if (remeasure || !axes) {
      // Sampling in local coordinates also works on pages with skewed,
      // reflected or transformed ancestors. All probes finish in one paint.
      const probe = (transform: string) => {
        effect.setKeyframes(
          [0, 1].map((offset) => ({
            offset,
            transform,
            composite: 'add' as const,
          })),
        );
        return middle(element!);
      };
      const origin = probe('translate(0%, 0%)');
      const u = minus(probe('translateX(100%)'), origin);
      const v = minus(probe('translateY(100%)'), origin);
      axes = {
        origin,
        u,
        v,
        width: element.offsetWidth,
        height: element.offsetHeight,
      };
    }
    effect.setKeyframes(poseEffect(pose, frames));
    if (!axes.width || !axes.height || Math.abs(determinant(axes)) < 0.001) {
      axes = undefined;
      return;
    }
    return { axes, ...shape(axes, pose, middle(element)) };
  }
  return {
    paint,
    clear,
    stale: () => !element?.isConnected || owner !== frame.contentDocument,
    center: () =>
      element?.scrollIntoView({
        block: 'center',
        inline: 'nearest',
        behavior: 'instant',
      }),
  };
}
export type Measured = NonNullable<
  ReturnType<ReturnType<typeof motionPreview>['paint']>
>;
