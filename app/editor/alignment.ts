type GuideBox = Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>;
export function nearestGuide(
  box: GuideBox,
  nearby: GuideBox[],
  vertical: boolean,
  delta: number,
) {
  const points = (r: GuideBox) =>
    vertical
      ? [r.x, r.x + r.width / 2, r.x + r.width]
      : [r.y, r.y + r.height / 2, r.y + r.height];
  let correction = 6,
    target: number | undefined;
  const moving = points(box);
  for (const other of nearby) {
    const candidates = points(other);
    for (let i = 0; i < 3; i++) {
      const d = candidates[i] - moving[i] - delta;
      if (Math.abs(d) < Math.abs(correction)) {
        correction = d;
        target = candidates[i];
      }
    }
  }
  return { target, delta: target === undefined ? delta : delta + correction };
}

// Work in viewport pixels for a consistent snap distance at every zoom level.
export function alignmentGuides(
  element: Element,
  peers: Element[],
  container: Element,
  box = element.getBoundingClientRect(),
) {
  const doc = element.ownerDocument,
    win = doc.defaultView!;
  const nearby = peers
    .filter(
      (el) => el !== element && !el.contains(element) && !element.contains(el),
    )
    .map((el) => el.getBoundingClientRect())
    .filter(
      (r) =>
        r.width > 3 &&
        r.height > 3 &&
        r.right >= 0 &&
        r.left <= win.innerWidth &&
        r.bottom >= 0 &&
        r.top <= win.innerHeight,
    );
  nearby.unshift(container.getBoundingClientRect());
  const guides = [true, false].map((vertical) => {
    const line = doc.createElement('div');
    line.setAttribute('data-alignment-guide', vertical ? 'x' : 'y');
    line.style.cssText =
      'display:none;position:fixed;pointer-events:none;z-index:2147483646;background:#e72a87;' +
      (vertical
        ? 'top:0;width:1px;height:100vh'
        : 'left:0;height:1px;width:100vw');
    doc.body.appendChild(line);
    return line;
  });
  function axis(vertical: boolean, delta: number, bypass: boolean) {
    const line = guides[vertical ? 0 : 1];
    line.style.display = 'none';
    if (bypass) return delta;
    const { target, delta: snapped } = nearestGuide(
      box,
      nearby,
      vertical,
      delta,
    );
    if (target === undefined) return delta;
    line.style[vertical ? 'left' : 'top'] = target + 'px';
    line.style.display = 'block';
    return snapped;
  }
  return {
    snap: (x: number, y: number, bypass: boolean) => ({
      x: axis(true, x, bypass),
      y: axis(false, y, bypass),
    }),
    clear: () => guides.forEach((el) => el.remove()),
  };
}
