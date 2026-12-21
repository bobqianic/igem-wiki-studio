import { timelinePlayer } from './scene-runtime';
// Optional, declarative actions on real canvas objects. Never run page code.
export function startCanvasBehaviors(root: HTMLElement) {
  const selector = (key: string) => '[data-canvas-behavior="' + key + '"]';
  if (root.closest('.studio-artboard')) return () => {};
  const player = timelinePlayer(root);
  let preview: { id: string; at: number; editing?: string } | undefined;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = reduced.matches;
  const all = (key: string) =>
    Array.from(root.querySelectorAll<HTMLElement>(selector(key)));
  let navigation = all('navigation');
  let parallax = all('parallax');
  let raf = 0,
    last = window.scrollY;
  const update = () => {
    raf = 0;
    const y = window.scrollY;
    const viewport = window.innerHeight;
    for (const nav of navigation) {
      let active: HTMLAnchorElement | undefined;
      const links = nav.querySelectorAll<HTMLAnchorElement>(
        'a[href*="#section-"]',
      );
      for (const link of links) {
        const el = document.getElementById(link.hash.slice(1));
        if (
          el &&
          root.contains(el) &&
          el.getBoundingClientRect().top <= viewport * 0.45
        )
          active = link;
      }
      if (y < 70 || y < last - 2) nav.removeAttribute('data-scrolling-down');
      else if (y > last + 2) nav.toggleAttribute('data-scrolling-down', true);
      for (const link of links) {
        if (link !== active) link.removeAttribute('aria-current');
        else if (link.getAttribute('aria-current') !== 'location')
          link.setAttribute('aria-current', 'location');
      }
    }
    last = y;
    player.update(reduced.matches && !preview, preview, paused && !preview);
    if (!paused && parallax.length) {
      // Read before writing. Distant items hold their end pose without
      // invalidating styles across their media and SVG descendants.
      const travel = parallax.map((node) => {
        const bounds = node.getBoundingClientRect();
        return String(
          Math.max(
            -1,
            Math.min(
              1,
              (viewport - 2 * bounds.top - bounds.height) /
                (viewport + bounds.height),
            ),
          ),
        );
      });
      parallax.forEach((node, i) => {
        if (node.style.getPropertyValue('--canvas-travel') !== travel[i])
          node.style.setProperty('--canvas-travel', travel[i]);
      });
    }
  };
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(update);
  };
  const sync = () => {
    root.toggleAttribute('data-canvas-paused', paused);
    for (const node of all('toggle-motion'))
      node
        .querySelector('button')
        ?.setAttribute('aria-pressed', String(paused));
    schedule();
  };
  const preference = () => {
    paused = reduced.matches;
    sync();
  };
  let dialog: HTMLDialogElement | undefined;
  function find() {
    dialog?.remove();
    dialog = document.createElement('dialog');
    const box = dialog;
    box.className = 'canvas-link-search';
    box.setAttribute('aria-label', 'Find page links');
    const close = document.createElement('button');
    close.textContent = '×';
    close.setAttribute('aria-label', 'Close');
    close.onclick = () => box.close();
    const input = document.createElement('input');
    input.type = 'search';
    input.placeholder = 'Search page links';
    input.setAttribute('aria-label', 'Search page links');
    const list = document.createElement('div');
    box.appendChild(close);
    box.appendChild(input);
    box.appendChild(list);
    const links = new Map<string, string>();
    for (const a of root.querySelectorAll<HTMLAnchorElement>(
      '.canvas-section a.canvas-page-link',
    )) {
      const label = a.textContent?.replace(/↗/g, '').trim();
      if (
        label &&
        !links.has(a.href) &&
        /^(https?:|mailto:|tel:)$/.test(a.protocol)
      )
        links.set(a.href, label);
    }
    const render = () => {
      list.replaceChildren();
      for (const [href, label] of links) {
        if (!label.toLowerCase().includes(input.value.trim().toLowerCase()))
          continue;
        const a = document.createElement('a');
        a.href = href;
        a.textContent = label;
        a.onclick = () => box.close();
        list.appendChild(a);
      }
      if (!list.childElementCount) list.textContent = 'No matching links';
    };
    input.oninput = render;
    box.onclose = () => box.remove();
    document.body.appendChild(box);
    render();
    box.showModal();
    input.focus();
  }
  function activate(e: MouseEvent) {
    const b =
      e.target instanceof Element
        ? e.target.closest('button.canvas-button')
        : null;
    if (!b) return;
    if (b.closest(selector('find-links'))) find();
    if (b.closest(selector('toggle-motion'))) {
      paused = !paused;
      sync();
    }
  }
  const scrub = (event: Event) => {
    preview = (event as CustomEvent).detail;
    player.update(reduced.matches && !preview, preview, paused && !preview);
  };
  root.ownerDocument.addEventListener('studio-scrub', scrub);
  const monitor = new MutationObserver((changes) => {
    let behaviors = false,
      tracks = false;
    for (const change of changes) {
      if (change.type === 'attributes') {
        if (change.attributeName === 'data-canvas-behavior') behaviors = true;
        else tracks = true;
      } else {
        for (const node of [...change.addedNodes, ...change.removedNodes]) {
          if (!(node instanceof HTMLElement)) continue;
          if (
            node.matches('[data-scroll-track]') ||
            node.querySelector('[data-scroll-track]')
          )
            tracks = true;
          if (
            node.matches('[data-canvas-behavior]') ||
            node.querySelector('[data-canvas-behavior]')
          )
            behaviors = true;
        }
      }
      if (tracks && behaviors) break;
    }
    if (behaviors) {
      navigation = all('navigation');
      parallax = all('parallax');
    }
    if (tracks) player.scan();
    if (tracks || behaviors) schedule();
  });
  monitor.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      'data-scroll-track',
      'data-scroll-scene',
      'data-track-playback',
      'data-canvas-behavior',
    ],
  });
  monitor.observe(root.ownerDocument.documentElement, {
    attributes: true,
    attributeFilter: ['data-studio-layout'],
  });
  sync();
  root.addEventListener('click', activate);
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  reduced.addEventListener('change', preference);
  return () => {
    monitor.disconnect();
    root.ownerDocument.removeEventListener('studio-scrub', scrub);
    player.stop();
    root.removeEventListener('click', activate);
    window.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', schedule);
    reduced.removeEventListener('change', preference);
    cancelAnimationFrame(raf);
    dialog?.remove();
    root.removeAttribute('data-canvas-paused');
  };
}
