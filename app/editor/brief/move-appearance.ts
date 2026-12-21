import {
  moveProperties,
  safeMoveValue,
  type MoveStyle,
} from '../../document/move-style';

const geometry = new Set([
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'margin-top',
  'margin-left',
  'margin-right',
  'margin-bottom',
  'box-sizing',
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
]);
const ignored =
  '[data-canvas-moved],[data-canvas-slot],.studio-resize,.studio-layer-label';
const liveArt =
  'svg#assembly-diagram,svg.story-sketch,svg.lucide,canvas,video,audio,.modern-pdf-reader,.custom-html-block';

// Measure CSS in the actual destination without moving the live object or
// cloning scripts, URLs, custom elements, editor handles or animation frames.
export function appearanceOnDrop(
  source: HTMLElement,
  destination: HTMLElement,
  rect: DOMRect,
) {
  const doc = source.ownerDocument,
    win = doc.defaultView!;
  type Pair = {
    element: Element;
    probe: HTMLElement | SVGElement;
    path: string;
    parent?: Pair;
  };
  const pairs: Pair[] = [];
  function mirror(
    element: Element,
    path: string,
    parent?: Pair,
  ): HTMLElement | SVGElement | undefined {
    const tag = element.localName;
    if (
      !/^[a-z][a-z0-9]*$/.test(tag) ||
      element.matches(
        'script,style,iframe,object,embed,link,meta,base,form,input,source,track,use,image',
      ) ||
      path.length >= 1600
    )
      return;
    if (parent && element.matches(ignored)) return;
    const probe = doc.createElementNS(element.namespaceURI, tag) as
      | HTMLElement
      | SVGElement;
    for (const attr of element.attributes) {
      const name = attr.name;
      if (
        ([
          'fill',
          'fill-opacity',
          'stroke',
          'stroke-width',
          'stroke-linecap',
          'stroke-linejoin',
          'stroke-opacity',
        ].includes(name) &&
          !attr.value.includes('url(')) ||
        name === 'class' ||
        name === 'role' ||
        name === 'width' ||
        name === 'height' ||
        name === 'viewBox' ||
        name === 'preserveAspectRatio' ||
        (name.startsWith('data-') &&
          !/^data-(?:pin-|quick-|studio-|canvas-moved|fit-frame|fit-child)/.test(
            name,
          ))
      ) {
        probe.setAttribute(name, attr.value);
      }
    }
    // Inline styles travel with the object and should remain editable.
    const style = (element as HTMLElement).style;
    if (style)
      for (const prop of style) {
        const value = style.getPropertyValue(prop);
        if (!/url\(|image-set\(/i.test(value))
          probe.style.setProperty(prop, value, style.getPropertyPriority(prop));
      }
    if (tag === 'img') {
      const img = element as HTMLImageElement;
      if (img.naturalWidth && img.naturalHeight && !probe.style.aspectRatio)
        probe.style.aspectRatio = img.naturalWidth + ' / ' + img.naturalHeight;
    }
    const pair = { element, probe, path, parent };
    pairs.push(pair);
    if (!element.matches(liveArt)) {
      let index = 0;
      for (const child of element.childNodes) {
        if (child.nodeType === 3) probe.append(child.textContent || '');
        if (child.nodeType !== 1) continue;
        const el = child as Element;
        const sub = mirror(el, path + el.localName + ':' + ++index + '/', pair);
        if (sub) probe.appendChild(sub);
      }
    }
    return probe;
  }
  const probe = mirror(source, '');
  if (!probe) return;
  probe.setAttribute('aria-hidden', 'true');
  probe.setAttribute('inert', '');
  probe.dataset.canvasMoved = '';
  Object.assign(probe.style, {
    position: 'absolute',
    boxSizing: 'border-box',
    margin: '0',
    width: rect.width + 'px',
    height: rect.height + 'px',
    minWidth: '0',
    minHeight: '0',
    maxWidth: 'none',
    maxHeight: 'none',
    top: '0',
    left: '0',
  });
  const rows: MoveStyle[] = [];
  try {
    destination.appendChild(probe);
    for (const { element, probe: copy, path, parent } of pairs) {
      const original = win.getComputedStyle(element),
        target = win.getComputedStyle(copy);

      const values: Record<string, string> = {};
      for (const prop of moveProperties) {
        if (!parent && geometry.has(prop)) continue;
        if (
          original.position === 'static' &&
          (prop === 'top' ||
            prop === 'right' ||
            prop === 'bottom' ||
            prop === 'left')
        )
          continue;
        // Do not freeze an animation at its current frame.
        if (
          original.animationName !== 'none' &&
          [
            'transform',
            'translate',
            'scale',
            'rotate',
            'opacity',
            'filter',
          ].includes(prop)
        )
          continue;
        if (
          !parent &&
          prop === 'display' &&
          original.display === 'inline' &&
          target.display === 'block'
        )
          continue;
        if (prop === 'aspect-ratio' && element.localName === 'img') continue;
        const value = original.getPropertyValue(prop);
        const other = target.getPropertyValue(prop);
        if (value === other || !safeMoveValue(prop, value)) continue;
        if ((prop === 'width' || prop === 'height') && value === 'auto')
          continue;
        values[prop] = value;
      }
      if (Object.keys(values).length) {
        rows.push({ path, values });
        // Compare the next depth after restoring the parent. This avoids
        // hard-coding inherited colours and every child's reflowed width.
        if (copy.childElementCount)
          for (const [key, value] of Object.entries(values))
            copy.style.setProperty(key, value, 'important');
      }
    }
  } finally {
    probe.remove();
  }
  return rows.length ? rows : undefined;
}
