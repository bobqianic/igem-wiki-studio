import { currentSection } from './section-position';
const indexSelector = 'h1,h2,h3,[data-section-index]';
export function sectionIndexLabel(element) {
  return (element.dataset.sectionIndex || element.innerText || '')
    .trim()
    .replace(/\s+/g, ' ');
}
// Headings plus layers given an explicit index label in Studio. A labelled
// layer replaces its own opening heading; "Hide from index" removes a layer.
export function sectionIndexTargets(main, includeExcluded = false) {
  return [...main.querySelectorAll(indexSelector)].filter((element) => {
    if (
      element.closest('svg,[hidden],.canvas-hidden,[data-site-header],[data-region="footer"]') ||
      (!includeExcluded && element.closest('[data-index-hidden]'))
    )
      return false;
    if (!element.matches('[data-section-index]')) {
      const owner = element.closest('[data-section-index]');
      if (owner && owner.querySelector('h1,h2,h3') === element) return false;
    }
    return (
      element.getClientRects().length &&
      getComputedStyle(element).visibility !== 'hidden' &&
      sectionIndexLabel(element)
    );
  });
}
export function sectionIndexSettings(main) {
  const canvas = main.querySelector('[data-page-index-settings]');
  try {
    return JSON.parse(canvas?.dataset.pageIndexSettings || '{}') || {};
  } catch {
    return {};
  }
}
export function sectionIndexAnchors(main) {
  return [...main.querySelectorAll('[data-layer-id]')].filter(
    (layer) =>
      !layer.closest(
        'aside,nav,[hidden],.canvas-hidden,[data-site-header],[data-region="footer"],[data-page-index-host]',
      ) &&
      layer.getClientRects().length &&
      getComputedStyle(layer).visibility !== 'hidden',
  );
}
// Both page navigators and the inspector use these records. Keys identify
// original elements, never the current text, display order or generated anchors.
export function sectionIndexEntries(main, contents, includeHidden = false) {
  const canvas = main.querySelector('[data-sidebar]');
  const settings = sectionIndexSettings(main);
  if (!includeHidden && canvas?.dataset.sidebar === 'false') return [];
  const edits = new Map((settings.items || []).map((item) => [item.key, item]));
  const ranks = new Map((settings.order || []).map((key, i) => [key, i]));
  const targets = settings.targets;
  const labels = new Map((targets || []).map(({ key, label }) => [key, label]));
  const ordinals = new Map();
  const keys = new Map();
  for (const heading of targets ? [] : main.querySelectorAll(indexSelector)) {
    const layer = heading.closest('[data-layer-id]')?.dataset.layerId || 'page';
    const instance = heading.closest('[data-design-instance]')?.dataset
      .designInstance;
    const block = heading.closest('[data-design-block]')?.dataset.designBlock;
    const item = heading.closest('[data-item-id]')?.dataset.itemId;
    const base = instance
      ? 'block:' + instance + ':' + (block || '')
      : item
        ? layer + ':item:' + item
        : layer;
    const ordinal = ordinals.get(base) || 0;
    ordinals.set(base, ordinal + 1);
    keys.set(
      heading,
      heading.dataset.templateKey ||
        (heading.hasAttribute('data-section-index')
          ? layer
          : base + ':heading:' + ordinal),
    );
  }
  const extra = [];
  const requested = new Set(
    [...labels.keys(), ...edits.keys()].filter((k) => k.startsWith('section:')),
  );
  if (requested.size) {
    const layers = new Map(
      [...main.querySelectorAll('[data-layer-id]')].map((layer) => [
        'section:' + layer.dataset.layerId,
        layer,
      ]),
    );
    for (const key of requested) {
      const layer = layers.get(key);
      if (
        !layer ||
        keys.has(layer) ||
        layer.closest(
          'aside,nav,[hidden],.canvas-hidden,[data-site-header],[data-region="footer"],[data-page-index-host],[data-canvas-omit]',
        ) ||
        !layer.getClientRects().length ||
        getComputedStyle(layer).visibility === 'hidden'
      )
        continue;
      keys.set(layer, key);
      extra.push(layer);
    }
  }
  return (targets ? [] : sectionIndexTargets(main, true))
    .filter(
      (heading) =>
        !contents ||
        (!heading.closest('aside,nav,[data-page-index-host],.page-heading') &&
          !heading.matches('h1')),
    )
    .concat(extra)
    .map((heading) => {
      const key = keys.get(heading);
      const custom = edits.get(key);
      const added = key.startsWith('section:');
      const section = added
        ? heading
        : contents
          ? heading.closest('.canvas-section,section')
          : heading.matches('[data-section-index]')
            ? heading
            : heading.closest('section,article,[data-node-id]') ||
              heading.parentElement;
      const original =
        labels.get(key) ||
        (added
          ? sectionIndexLabel(
              heading.querySelector('h1,h2,h3,p') || heading,
            ).slice(0, 100) || heading.dataset.layerId
          : sectionIndexLabel(heading));
      const excerpt = (section?.querySelector('p')?.textContent || '')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 180);
      const excluded = !!heading.closest('[data-index-hidden]');
      return {
        heading,
        key,
        automatic: labels.has(key),
        original,
        excerpt,
        excluded,
        label: custom?.label?.trim() || original,
        description: custom?.description ?? excerpt,
        hidden: custom?.hidden ?? excluded,
      };
    })
    .filter((entry) => includeHidden || !entry.hidden)
    .sort(
      (a, b) => (ranks.get(a.key) ?? Infinity) - (ranks.get(b.key) ?? Infinity),
    );
}
// Shared by the live site, isolated preview and standalone static export.
export function startSectionNavigator(root, { onInteraction = () => {} } = {}) {
  if (
    !['regelerate', 'notebook-purple', 'notebook-white'].includes(
      root.dataset.templateTheme,
    ) ||
    root.dataset.editorViewport ||
    (root.querySelector('[data-page-index-host]') &&
      !root.querySelector('[data-page-index-grid="sections"]'))
  )
    return () => {};
  const main = root.querySelector('main');
  if (!main) return () => {};
  const nav = document.createElement('nav');
  nav.className = 'notebook-section-nav';
  nav.dataset.theme = root.dataset.templateTheme;
  nav.setAttribute('aria-label', 'On this page');
  const tip = document.createElement('div');
  tip.className = 'notebook-section-tip';
  tip.dataset.theme = root.dataset.templateTheme;
  tip.setAttribute('aria-hidden', 'true');
  const title = document.createElement('strong'),
    description = document.createElement('span');
  tip.append(title, description);
  document.body.append(nav, tip);
  let entries = [],
    frame = 0,
    rebuildFrame = 0,
    tipFrame = 0,
    shown = null,
    pointerInside = false,
    active = -1,
    positions = [],
    geometryDirty = true,
    activationOffset = 0,
    pageEnd = 0,
    disposed = false;
  const generated = new Set();
  function setActive(index) {
    if (index === active) return;
    entries[active]?.link.removeAttribute('aria-current');
    active = index;
    entries[active]?.link.setAttribute('aria-current', 'location');
  }
  function measure() {
    geometryDirty = false;
    const scroll = window.scrollY;
    positions = entries
      .map((entry, index) => ({
        index,
        top: entry.heading.getBoundingClientRect().top + scroll,
      }))
      .sort((a, b) => a.top - b.top || a.index - b.index);
    const scrollPadding =
      parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) ||
      0;
    const margin = entries[0]
      ? parseFloat(getComputedStyle(entries[0].heading).scrollMarginTop) || 0
      : 0;
    activationOffset = Math.max(innerHeight * 0.2, scrollPadding + margin + 2);
    pageEnd = document.documentElement.scrollHeight - innerHeight;
  }
  function update() {
    frame = 0;
    if (geometryDirty) measure();
    const offset = window.scrollY;
    setActive(
      offset >= pageEnd - 2 && pageEnd > 0
        ? (positions.at(-1)?.index ?? -1)
        : currentSection(positions, offset + activationOffset, active),
    );
  }
  const schedule = () => {
    if (!frame && !disposed) frame = requestAnimationFrame(update);
  };
  const invalidate = () => {
    geometryDirty = true;
    entries.forEach((entry) => {
      entry.tipHeight = 0;
    });
    if (shown) positionTip(shown);
    schedule();
  };
  function highlight(entry) {
    const index = entries.indexOf(entry);
    entries.forEach((item, i) => {
      const distance = index < 0 ? 4 : Math.min(4, Math.abs(i - index));
      if (distance < 4) {
        if (item.link.dataset.proximity !== String(distance))
          item.link.dataset.proximity = String(distance);
      } else if (item.link.dataset.proximity !== undefined)
        delete item.link.dataset.proximity;
    });
  }
  function positionTip(entry) {
    cancelAnimationFrame(tipFrame);
    tipFrame = requestAnimationFrame(() => {
      tipFrame = 0;
      if (shown !== entry || disposed) return;
      const box = entry.link.getBoundingClientRect();
      const height = entry.tipHeight || (entry.tipHeight = tip.offsetHeight);
      const y = Math.max(
        12,
        Math.min(
          innerHeight - height - 12,
          box.top - height / 2 + box.height / 2,
        ),
      );
      tip.style.setProperty('--section-tip-y', y + 'px');
      tip.dataset.open = '';
    });
  }
  function hide() {
    shown = null;
    cancelAnimationFrame(tipFrame);
    tipFrame = 0;
    highlight(null);
    delete tip.dataset.open;
    tip.setAttribute('aria-hidden', 'true');
  }
  function show(entry) {
    if (shown === entry) return;
    shown = entry;
    onInteraction(true);
    highlight(entry);
    title.textContent = entry.label;
    description.textContent = entry.description;
    tip.setAttribute('aria-hidden', 'false');
    positionTip(entry);
  }
  function rebuild() {
    rebuildFrame = 0;
    hide();
    onInteraction(pointerInside);
    entries.forEach((entry) => entry.link.remove());
    entries = [];
    active = -1;
    const headings = main.querySelector('[data-page-index-host]')
      ? []
      : sectionIndexEntries(main, false);
    headings.forEach(({ heading, key, label, description }, i) => {
      if (!heading.id) {
        let id = 'section-' + (i + 1);
        while (document.getElementById(id)) id += '-nav';
        heading.id = id;
        generated.add(heading);
      }
      const link = document.createElement('a');
      link.dataset.indexKey = key;
      link.href = '#' + encodeURIComponent(heading.id);
      link.setAttribute('aria-label', label);
      link.className = 'notebook-section-tick';
      const tick = document.createElement('span');
      tick.setAttribute('aria-hidden', 'true');
      link.append(tick);
      const entry = { heading, link, label, description, tipHeight: 0 };
      entries.push(entry);
      link.addEventListener('mouseenter', () => show(entry));
      link.addEventListener('focus', () => show(entry));
      link.addEventListener('blur', () => {
        hide();
        onInteraction(pointerInside);
      });
      link.addEventListener('click', (event) => {
        if (
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          event.button
        )
          return;
        event.preventDefault();
        history.replaceState(
          history.state,
          '',
          '#' + encodeURIComponent(heading.id),
        );
        heading.scrollIntoView({
          behavior: 'instant',
          block: 'start',
        });
        setActive(entries.indexOf(entry));
        heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
        hide();
      });
      nav.append(link);
    });
    nav.hidden = entries.length === 0;
    size.disconnect();
    size.observe(main);
    main
      .querySelectorAll('.page-canvas > *, ' + indexSelector)
      .forEach((el) => size.observe(el));
    invalidate();
  }
  const changes = new MutationObserver((records) => {
    const relevant = records.some((record) => {
      if (record.type === 'attributes') return true;
      const element =
        record.target.nodeType === 1
          ? record.target
          : record.target.parentElement;
      if (element?.closest('svg')) return false;
      if (element?.closest('h1,h2,h3,p')) return true;
      return [...record.addedNodes, ...record.removedNodes].some(
        (node) =>
          node.nodeType === 1 &&
          (node.matches('h1,h2,h3,p') || node.querySelector('h1,h2,h3,p')),
      );
    });
    if (!relevant) return;
    if (!rebuildFrame) rebuildFrame = requestAnimationFrame(rebuild);
  });
  changes.observe(main, {
    childList: true,
    subtree: true,
    characterData: true,
    attributeFilter: [
      'data-section-index',
      'data-index-hidden',
      'data-sidebar',
      'data-page-index-settings',
    ],
  });
  const size = new ResizeObserver(invalidate);
  size.observe(main);
  nav.addEventListener('mouseenter', () => {
    pointerInside = true;
    onInteraction(true);
  });
  nav.addEventListener('mouseleave', () => {
    pointerInside = false;
    const focused = entries.find(
      (entry) => entry.link === document.activeElement,
    );
    if (focused) show(focused);
    else {
      hide();
      onInteraction(false);
    }
  });
  nav.addEventListener(
    'scroll',
    () => {
      if (shown) positionTip(shown);
    },
    { passive: true },
  );
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', invalidate);
  main.addEventListener('load', invalidate, true);
  document.fonts?.addEventListener('loadingdone', invalidate);
  const theme = getComputedStyle(root);
  nav.style.color = theme.color;
  tip.style.setProperty(
    '--section-paper',
    theme.getPropertyValue('--paper').trim() || '#f7f5ee',
  );
  rebuild();
  return () => {
    disposed = true;
    changes.disconnect();
    size.disconnect();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(rebuildFrame);
    cancelAnimationFrame(tipFrame);
    onInteraction(false);
    window.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', invalidate);
    main.removeEventListener('load', invalidate, true);
    document.fonts?.removeEventListener('loadingdone', invalidate);
    nav.remove();
    tip.remove();
    generated.forEach((heading) => {
      heading.removeAttribute('id');
    });
  };
}
