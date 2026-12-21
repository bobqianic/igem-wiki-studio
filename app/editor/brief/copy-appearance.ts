import type { CanvasBox } from '../../document/template-design';
import { safeMoveValue, type MoveStyle } from '../../document/move-style';

// The clipboard can outlive the whole source page. Resolve inheritance and
// page-relative lengths here, while the template and fonts are still present.
const textProps =
  'color font-family font-size font-weight font-style font-variant-caps line-height letter-spacing word-spacing text-align text-transform text-indent text-shadow text-decoration-line text-decoration-color text-decoration-style white-space word-break overflow-wrap'.split(
    ' ',
  );
const paint =
  'background-color background-image border-top border-right border-bottom border-left border-radius box-shadow padding-top padding-right padding-bottom padding-left overflow-x overflow-y mix-blend-mode filter'.split(
    ' ',
  );
const timing =
  'animation-duration animation-delay animation-iteration-count animation-direction animation-timing-function animation-fill-mode animation-play-state'.split(
    ' ',
  );
function read(
  style: CSSStyleDeclaration,
  keys: string[],
  base?: CSSStyleDeclaration,
) {
  const values: Record<string, string> = {};
  for (const key of keys) {
    const value = style.getPropertyValue(key);
    if (value !== base?.getPropertyValue(key) && safeMoveValue(key, value))
      values[key] = value;
  }
  return values;
}
const computed = (el: Element) =>
  el.ownerDocument.defaultView!.getComputedStyle(el);

export function copiedAppearance(
  box: HTMLElement,
  content: HTMLElement,
): MoveStyle[] {
  const css = computed(box);
  const values = {
    ...read(css, paint),
    ...read(computed(content), textProps),
    ...read(css, ['animation-name']),
  };
  if (css.backgroundImage !== 'none')
    Object.assign(
      values,
      read(css, [
        'background-size',
        'background-repeat',
        'background-position',
      ]),
    );
  if (css.animationName !== 'none') Object.assign(values, read(css, timing));
  // Translate/rotate/scale from the editor have their own editable fields.
  // Do not override Web Animations with !important values from a single frame.
  if (css.opacity !== '1') values.opacity = css.opacity;
  if (css.transform !== 'none' && css.animationName === 'none')
    Object.assign(values, read(css, ['transform']));
  if (css.display.includes('flex') || css.display.includes('grid'))
    Object.assign(
      values,
      read(css, [
        'display',
        'flex-direction',
        'flex-wrap',
        'align-items',
        'justify-content',
        'align-content',
        'column-gap',
        'row-gap',
        'grid-template-columns',
        'grid-template-rows',
      ]),
    );
  else values.display = 'block';

  const rows: MoveStyle[] = [{ path: '', values }];
  // Native buttons have an outer selection frame and a separate painted
  // link. Keep its insets even when the frame is rotated or resized.
  if (
    content !== box &&
    content.matches('.canvas-button,[data-copy-content]')
  ) {
    const face = computed(content);
    const left =
      content.offsetLeft -
      (content.offsetParent === box ? 0 : box.offsetLeft + box.clientLeft);
    const top =
      content.offsetTop -
      (content.offsetParent === box ? 0 : box.offsetTop + box.clientTop);
    rows.push({
      path: 'span:1/',
      values: {
        ...read(face, [
          ...paint,
          'align-items',
          'justify-content',
          'column-gap',
          'row-gap',
        ]),
        display: 'flex',
        position: 'absolute',
        'box-sizing': 'border-box',
        top: top + 'px',
        left: left + 'px',
        right: box.clientWidth - content.offsetWidth - left + 'px',
        bottom: box.clientHeight - content.offsetHeight - top + 'px',
      },
    });
  }
  const img = box.matches('img')
    ? box
    : box.querySelector(
        ':scope > .media-image .media-image-frame > img, :scope.dt-image > img',
      );
  if (img) {
    const image = computed(img);
    Object.assign(values, read(image, ['object-fit', 'object-position']));
    if (img !== box && css.borderRadius === '0px')
      Object.assign(values, read(image, ['border-radius']));
    if (box.matches('a') && img !== box)
      rows.push({
        path: 'img:1/',
        values: read(image, ['object-fit', 'object-position', 'border-radius']),
      });
  }
  return rows;
}

// Keep emphasis, fonts and explicit breaks as independent editable runs.
// Style paths refer to the newly created spans, never old DOM selectors.
export function copyText(el: HTMLElement, text: string, canvas: CanvasBox) {
  if (!el.childElementCount || !canvas.styles) return text;
  const runs: NonNullable<CanvasBox['runs']> = [];
  const rows: MoveStyle[] = [];
  const base = computed(el);
  function walk(child: Element) {
    if (
      child.getAttribute('aria-hidden') === 'true' ||
      child.matches('style,script,iframe,svg')
    )
      return;
    if (child.localName === 'br') {
      runs.push({ text: '\n' });
      return;
    }
    for (const node of child.childNodes) {
      if (node.nodeType === 1) walk(node as Element);
      if (node.nodeType !== 3 || !node.textContent) continue;
      runs.push({ text: node.textContent });
      if (child === el) continue;
      const values = read(
        computed(child),
        [...textProps, 'vertical-align', 'background-color'],
        base,
      );
      if (Object.keys(values).length)
        rows.push({ path: 'span:' + runs.length + '/', values });
    }
  }
  walk(el);
  const value = runs.map((r) => r.text).join('');
  if (runs.length > 500 || value.replace(/\s/g, '') !== text.replace(/\s/g, ''))
    return text;
  canvas.runs = runs;
  canvas.styles.push(...rows);
  return value;
}

// Read layout at rest, without cancelling, restarting or advancing a looping
// effect. The animation clock and its target are restored before the next paint.
export type CopiedAnimations = Map<
  Element,
  NonNullable<CanvasBox['keyframes']>
>;
export function withoutMotion<T>(
  boxes: HTMLElement[],
  capture: (frames: CopiedAnimations) => T,
) {
  const frames: CopiedAnimations = new Map();
  const effects = new Map<KeyframeEffect, Element>();
  const animations = new Set<Animation>();
  for (const box of boxes) {
    for (const a of box.getAnimations({ subtree: true })) animations.add(a);
    for (let node = box.parentElement; node; node = node.parentElement)
      for (const a of node.getAnimations()) animations.add(a);
  }
  try {
    for (const a of animations) {
      const effect = a.effect as KeyframeEffect | null;
      if (!effect?.target || effect.pseudoElement) continue;
      // CSS animation names alone stop working in a different template.
      // Read resolved keyframes without importing any stylesheet or selectors.
      // Studio presets and artwork scripts already have separate editable data.
      if (
        'animationName' in a &&
        typeof a.animationName === 'string' &&
        /^[\w-]{1,160}$/.test(a.animationName)
      ) {
        const target = effect.target;
        const list = frames.get(target) ?? [];
        const points = effect.getKeyframes();
        if (
          points.length <= 200 &&
          list.length < 16 &&
          !list.some((f) => f.name === a.animationName)
        ) {
          const steps = points.map((point) => {
            const values: Record<string, string> = {};
            for (const [prop, raw] of Object.entries(point)) {
              const key =
                prop === 'easing'
                  ? 'animation-timing-function'
                  : prop.replace(/[A-Z]/g, (ch) => '-' + ch.toLowerCase());
              const value = String(raw);
              if (safeMoveValue(key, value)) values[key] = value;
            }
            return { offset: point.computedOffset, values };
          });
          if (
            steps.some((step) =>
              Object.keys(step.values).some(
                (key) => key !== 'animation-timing-function',
              ),
            )
          ) {
            list.push({ name: a.animationName, steps });
            frames.set(target, list);
          }
        }
      }
      effects.set(effect, effect.target);
      effect.target = null;
    }
    return capture(frames);
  } finally {
    for (const [effect, target] of effects) effect.target = target;
  }
}
