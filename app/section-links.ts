/** Stable fragment IDs survive section renames and reordering. */
export const sectionAnchor = (nodeId: string, itemId?: string) =>
  'section-' + nodeId + (itemId ? '--item-' + itemId : '');

export function revealSection(
  hash: string,
  doc: Document = document,
  focus = true,
) {
  let id: string;
  try {
    id = decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return false;
  }
  const target = doc.getElementById(id);
  if (!target) return false;
  for (let el: HTMLElement | null = target; el; el = el.parentElement)
    if (el.tagName === 'DETAILS') (el as HTMLDetailsElement).open = true;
  // The browser adds scroll padding and scroll margin. Only supply a
  // fallback on templates without an offset of their own.
  const win = doc.defaultView;
  const offset =
    win &&
    (parseFloat(win.getComputedStyle(doc.documentElement).scrollPaddingTop) ||
      parseFloat(win.getComputedStyle(target).scrollMarginTop));
  const previousMargin = target.style.scrollMarginTop;
  if (!offset) target.style.scrollMarginTop = '110px';
  target.scrollIntoView({ block: 'start', behavior: 'instant' });
  if (!offset) target.style.scrollMarginTop = previousMargin;
  if (id.startsWith('section-') || id.startsWith('citation-')) {
    if (focus) {
      if (!target.hasAttribute('tabindex'))
        target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    }
    if (
      !doc.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      target.animate(
        [
          { outline: '3px solid #9866e8' },
          { outline: '3px solid transparent' },
        ],
        { duration: 1400 },
      );
  }
  return true;
}
// A canvas object can contain other links, controls or even an entire section.
// Keep its original DOM and geometry. Dispatch through the site's existing
// anchor handling so Studio Preview and exported routes behave the same.
function activateObject(event: MouseEvent | KeyboardEvent) {
  if (
    event.defaultPrevented ||
    document.documentElement.hasAttribute('data-studio-layout') ||
    !(event.target instanceof Element)
  )
    return;
  const target = event.target;
  const owner = target.closest('[data-object-href]');
  if (!owner || owner.closest('.studio-artboard,[contenteditable="true"]'))
    return;
  const control = target.closest(
    'a[href],button,input,textarea,select,label,summary,video[controls],audio[controls],model-viewer,[contenteditable="true"],[role="button"],[role="link"],.modern-pdf-reader',
  );
  if (control && control !== owner && owner.contains(control)) return;
  if (event instanceof KeyboardEvent) {
    if (target !== owner || event.key !== 'Enter' || event.repeat) return;
  } else {
    if (event.button !== (event.type === 'auxclick' ? 1 : 0)) return;
    const selection = window.getSelection();
    if (
      selection &&
      !selection.isCollapsed &&
      owner.contains(selection.anchorNode)
    )
      return;
  }
  const href = owner.getAttribute('data-object-href');
  if (!href) return;
  const link = document.createElement('a');
  link.setAttribute('href', href);
  if (
    !['http:', 'https:', 'mailto:', 'tel:'].includes(link.protocol) ||
    link.username ||
    link.password
  )
    return;
  if (
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.type === 'auxclick'
  ) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  event.preventDefault();
  link.hidden = true;
  const host =
    owner.closest('[data-template-theme],.page-canvas') || document.body;
  host.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
  }
}
export function startSectionLinks() {
  const visit = () => {
    if (/^#(?:section|citation)-/.test(location.hash))
      revealSection(location.hash);
  };
  const click = (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey
    )
      return;
    const link = (event.target as Element)?.closest?.('a');
    if (!link || link.target === '_blank' || link.hasAttribute('download'))
      return;
    const url = new URL(link.href, location.href);
    if (
      url.origin !== location.origin ||
      url.pathname !== location.pathname ||
      url.search !== location.search ||
      !/^#(?:section|citation)-/.test(url.hash)
    )
      return;
    if (revealSection(url.hash)) {
      event.preventDefault();
      history.pushState(history.state, '', url.hash);
    }
  };
  document.addEventListener('click', click);
  document.addEventListener('click', activateObject);
  document.addEventListener('auxclick', activateObject);
  document.addEventListener('keydown', activateObject);
  window.addEventListener('hashchange', visit);
  window.addEventListener('popstate', visit);
  const frame = requestAnimationFrame(visit);
  return () => {
    cancelAnimationFrame(frame);
    document.removeEventListener('click', click);
    document.removeEventListener('click', activateObject);
    document.removeEventListener('auxclick', activateObject);
    document.removeEventListener('keydown', activateObject);
    window.removeEventListener('hashchange', visit);
    window.removeEventListener('popstate', visit);
  };
}
