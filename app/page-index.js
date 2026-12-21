import { sectionIndexEntries, sectionIndexSettings } from './section-navigator';
import { currentSection } from './section-position';

// The same enhancement runs in Studio, Preview and the exported static site.
// Only the dedicated host is mutated; saved page content is never rewritten.
export function startPageIndex(root) {
  const main = root.querySelector('main');
  if (!main) return () => {};
  const stage = root.dataset.editorViewport
    ? root.closest('.studio-stage')
    : null;
  // A transformed artboard changes sticky coordinates. Use a compositor scroll
  // timeline in Studio so pinning follows the same frame as the canvas scroll.
  // Older browsers retain the scale-aware JS fallback; visitors use sticky.
  const editorScrollTimeline = Boolean(
    stage &&
    CSS.supports('animation-timeline', '--studio-page-scroll') &&
    CSS.supports('animation-range', '0px 100px'),
  );
  let nativeSticky = false;
  let chromeHeight = 0;
  let geometryDirty = true,
    positions = [],
    pageEnd = 0,
    cachedScale = 1;
  let tipShown = false;
  const measuredElements = new Set();
  const headingAncestors = new Set();
  const generated = new Map();
  let sidebar, host, panel, list, toggle, title, grid, tip;
  let entries = [],
    active = -1,
    frame = 0,
    disposed = false,
    dirty = true;
  let appearance;
  let initialMode;
  let choice = null;
  try {
    choice = sessionStorage.getItem('wiki-page-index-collapsed');
  } catch {}
  let collapsed = choice === 'true',
    mobile;
  const size = new ResizeObserver(() => schedule());
  size.observe(main);
  size.observe(root);
  if (stage) size.observe(stage);
  // Zoom changes only the artboard's transform, so ResizeObserver does not
  // fire. Recalculate the physical offset before reusing a canvas translation.
  const artboard = stage && root.closest('.studio-artboard');
  const zoomChanges = new MutationObserver(() => schedule());
  if (artboard)
    zoomChanges.observe(artboard, {
      attributes: true,
      attributeFilter: ['style', 'class'],
    });
  function schedule(rebuild = false, geometry = true) {
    dirty ||= rebuild;
    geometryDirty ||= geometry;
    if (!frame && !disposed) frame = requestAnimationFrame(update);
  }
  // Measure the actual layout container. Editor panels can leave a perfectly
  // usable tablet-width canvas even when the template has switched its header.
  function narrowIndex() {
    if (!appearance) return root.clientWidth <= 780;
    const available = grid?.clientWidth || root.clientWidth;
    return available < 600;
  }
  function setCollapsed(value, remember = false) {
    // Reflowing a side column should keep the reader's place. Opening the
    // mobile disclosure should leave its button and first link in view.
    const anchor =
      remember && !(mobile && appearance) && appearance?.placement !== 'overlay'
        ? entries[active]?.heading
        : undefined;
    const before = anchor?.getBoundingClientRect().top;
    collapsed = value;
    if (!panel) return;
    panel.dataset.collapsed = String(value);
    toggle.textContent =
      appearance && mobile ? title.textContent : value ? 'Index ›' : '‹ Hide';
    toggle.setAttribute(
      'aria-label',
      value ? 'Show page index' : 'Hide page index',
    );
    toggle.setAttribute('aria-expanded', String(!value));
    hideTip();
    title.hidden = value || !!(appearance && mobile);
    grid?.setAttribute('data-page-index-collapsed', String(value));
    if (anchor && before !== undefined) {
      const delta = anchor.getBoundingClientRect().top - before;
      if (stage) stage.scrollBy({ top: delta, behavior: 'instant' });
      else window.scrollBy({ top: delta, behavior: 'instant' });
    }
    if (remember && !appearance) {
      choice = String(value);
      try {
        sessionStorage.setItem('wiki-page-index-collapsed', choice);
      } catch {}
    }
    schedule();
  }
  function mount() {
    const next = main.querySelector('[data-page-index-host]');
    if (next === host && panel?.isConnected) return;
    if (panel) size.unobserve(panel);
    panel?.remove();
    grid?.removeAttribute('data-page-index-collapsed');
    grid?.removeAttribute('data-index-side');
    grid?.removeAttribute('data-index-overlay');
    grid?.removeAttribute('data-index-empty');
    if (grid && grid !== main) size.unobserve(grid);
    host = next;
    mobile = undefined;
    initialMode = undefined;
    sidebar = host?.closest('[data-page-index-sidebar]');
    grid =
      sidebar?.closest('[data-page-index-grid]') ||
      sidebar?.closest('[data-layer-id="custom-content"]') ||
      sidebar?.closest('.wiki-content');
    if (!host) return;
    if (grid && grid !== main) size.observe(grid);
    nativeSticky =
      !stage &&
      Boolean(
        grid?.hasAttribute('data-page-index-grid') ||
        root.dataset.templateTheme === 'luca',
      );
    panel = document.createElement('nav');
    panel.className = 'wiki-page-index';
    panel.toggleAttribute('data-native-sticky', nativeSticky);
    panel.setAttribute('aria-label', 'Page section index');
    const head = document.createElement('div');
    head.className = 'wiki-page-index-head';
    title = document.createElement('strong');
    title.textContent = 'On this page';
    toggle = document.createElement('button');
    toggle.type = 'button';
    list = document.createElement('ol');
    let id = 'wiki-page-index-links';
    while (document.getElementById(id)) id += '-next';
    list.id = id;
    toggle.setAttribute('aria-controls', id);
    toggle.addEventListener('click', () => setCollapsed(!collapsed, true));
    // The surrounding editor must not select or drag generated navigation.
    panel.addEventListener('pointerdown', (e) => e.stopPropagation());
    panel.addEventListener('keydown', (e) => e.stopPropagation());
    head.append(title, toggle);
    tip = document.createElement('div');
    tip.className = 'wiki-page-index-tip';
    tip.hidden = true;
    tip.setAttribute('aria-hidden', 'true');
    list.addEventListener('pointerleave', hideTip);
    list.addEventListener('scroll', hideTip, { passive: true });
    panel.append(head, list, tip);
    host.append(panel);
    size.observe(panel);
    setCollapsed(collapsed);
  }
  // Style is independent of the entry list. A reader's expand/collapse
  // choice lasts until the configured start mode or the page changes.
  function applyAppearance() {
    appearance = sectionIndexSettings(main).appearance;
    const mode = appearance?.start || (appearance ? 'expanded' : 'template');
    const reset = initialMode !== mode;
    initialMode = mode;
    title.textContent = appearance?.title?.trim() || 'On this page';
    grid?.toggleAttribute(
      'data-index-overlay',
      appearance?.placement === 'overlay',
    );
    if (appearance) {
      grid?.setAttribute('data-index-side', appearance.side || 'left');
      panel.dataset.indexStyle = appearance.preset;
      panel.dataset.markers = appearance.markers || 'lines';
      panel.dataset.numbers = String(appearance.numbers !== false);
      for (const [name, value] of Object.entries({
        background: appearance.background || '#ffffff',
        text: appearance.color || '#696671',
        active: appearance.accent || '#1c1922',
        radius: (appearance.radius ?? 16) + 'px',
        font: (appearance.fontSize ?? 14) + 'px',
        spacing: (appearance.spacing ?? 7) + 'px',
      }))
        panel.style.setProperty('--sidebar-' + name, value);
    } else if (panel.dataset.indexStyle) {
      grid?.removeAttribute('data-index-side');
      delete panel.dataset.indexStyle;
      delete panel.dataset.markers;
      delete panel.dataset.numbers;
      for (const name of [
        'background',
        'text',
        'active',
        'radius',
        'font',
        'spacing',
      ])
        panel.style.removeProperty('--sidebar-' + name);
    }
    if (reset) setCollapsed(defaultCollapsed(narrowIndex()));
    else if (appearance && mobile) toggle.textContent = title.textContent;
  }
  function defaultCollapsed(narrow) {
    if (appearance) return narrow || appearance.start === 'compact';
    return choice === null ? narrow : choice === 'true';
  }
  function hideTip() {
    if (!tipShown) return;
    tipShown = false;
    if (tip) tip.hidden = true;
    entries.forEach(({ link }) => link.removeAttribute('data-proximity'));
  }
  function showTip(index) {
    if (!collapsed || !entries[index] || appearance?.preview === 'off') return;
    const { link, title, description } = entries[index];
    const label = document.createElement('strong');
    label.textContent = title;
    const excerpt = document.createElement('span');
    excerpt.textContent = description;
    tip.replaceChildren(label);
    if (appearance?.preview !== 'title' && description) tip.append(excerpt);
    tip.hidden = false;
    tipShown = true;
    const box = link.getBoundingClientRect(),
      bounds = panel.getBoundingClientRect();
    const scale = bounds.width / panel.offsetWidth || 1;
    tip.style.top =
      (mobile
        ? panel.offsetHeight + 8
        : Math.max(
            0,
            Math.min(
              (box.top - bounds.top) / scale,
              ((stage?.getBoundingClientRect().bottom || innerHeight) -
                bounds.top) /
                scale -
                tip.offsetHeight -
                12,
            ),
          )) + 'px';
    entries.forEach(({ link }, i) => {
      if (Math.abs(i - index) <= 3)
        link.dataset.proximity = String(Math.abs(i - index));
      else link.removeAttribute('data-proximity');
    });
  }
  function rebuild() {
    hideTip();
    mount();
    if (!host) return;
    const focused = list.querySelector('a:focus')?.getAttribute('href');
    applyAppearance();
    const headings = sectionIndexEntries(
      main,
      grid?.dataset.pageIndexGrid !== 'sections',
    );
    headingAncestors.clear();
    for (const { heading } of headings) {
      for (
        let element = heading;
        element && element !== main;
        element = element.parentElement
      )
        headingAncestors.add(element);
    }
    headingAncestors.add(main);
    entries = headings.map(({ heading, key, label: title, description }, i) => {
      if (!heading.id) {
        let id = 'page-section-' + (i + 1);
        while (document.getElementById(id)) id += '-index';
        heading.id = id;
        generated.set(heading, id);
      }
      const item = document.createElement('li');
      item.dataset.level =
        heading.matches('h3') ||
        (heading.matches('[data-section-index]') &&
          heading.querySelector('h3') &&
          !heading.querySelector('h2'))
          ? '3'
          : '2';
      const link = document.createElement('a');
      link.dataset.indexKey = key;
      link.href = '#' + encodeURIComponent(heading.id);
      const number = document.createElement('span');
      number.className = 'wiki-page-index-number';
      number.setAttribute('aria-hidden', 'true');
      number.textContent = String(i + 1).padStart(2, '0');
      const label = document.createElement('span');
      label.className = 'wiki-page-index-label';
      label.textContent = title;
      link.setAttribute('aria-label', label.textContent);
      const marker = document.createElement('span');
      marker.className = 'wiki-page-index-marker';
      marker.setAttribute('aria-hidden', 'true');
      link.append(marker);
      link.addEventListener('pointerenter', () => showTip(i));
      link.addEventListener('focus', () => showTip(i));
      link.addEventListener('blur', hideTip);
      link.append(number, label);
      link.addEventListener('click', (event) => {
        if (
          event.button ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          event.shiftKey
        )
          return;
        event.preventDefault();
        hideTip();
        if ((mobile && appearance) || appearance?.placement === 'overlay')
          setCollapsed(true);
        const top = heading.getBoundingClientRect().top;
        const offset = topOffset();
        const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth';
        if (stage)
          stage.scrollTo({
            top: stage.scrollTop + top - offset,
            behavior,
          });
        else {
          history.replaceState(history.state, '', link.getAttribute('href'));
          window.scrollTo({ top: window.scrollY + top - offset, behavior });
        }
        const previousTabIndex = heading.getAttribute('tabindex');
        heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
        if (previousTabIndex === null) heading.removeAttribute('tabindex');
        else heading.setAttribute('tabindex', previousTabIndex);
        activate(i);
      });
      item.append(link);
      return { heading, link, item, title, description };
    });
    grid?.toggleAttribute(
      'data-index-empty',
      (!entries.length && !!appearance) ||
        main.querySelector('[data-sidebar]')?.dataset.sidebar === 'false',
    );
    list.replaceChildren(...entries.map((e) => e.item));
    if (!entries.length) {
      const empty = document.createElement('li');
      empty.className = 'wiki-page-index-empty';
      empty.textContent = 'Sections will appear here.';
      list.append(empty);
    }
    if (focused)
      entries
        .find((e) => e.link.getAttribute('href') === focused)
        ?.link.focus({ preventScroll: true });
    active = -1;
    // Observe content boxes, not index chrome. Images, accordions and component
    // height changes invalidate positions even when the total page height stays equal.
    for (const element of measuredElements) size.unobserve(element);
    measuredElements.clear();
    for (const element of main.querySelectorAll(
      'section,.canvas-section,details,img,iframe,video',
    )) {
      if (element.closest('[data-page-index-host]')) continue;
      measuredElements.add(element);
      size.observe(element);
    }
  }
  function topOffset() {
    const header = root.querySelector('.wiki-header,[data-site-header]');
    const pinned =
      header && ['sticky', 'fixed'].includes(getComputedStyle(header).position);
    if (stage)
      return Math.max(
        stage.getBoundingClientRect().top + Math.max(24, chromeHeight),
        pinned ? header.getBoundingClientRect().bottom + 16 : 0,
      );
    return Math.max(
      24,
      chromeHeight,
      pinned ? header.getBoundingClientRect().bottom + 16 : 0,
    );
  }
  // Full-bleed canvas headers often have a zero-height wrapper and absolutely
  // positioned logo/menu children. Measure those only on geometry changes.
  function canvasHeaderInset() {
    if (appearance?.placement !== 'overlay') return 0;
    let bottom = 0;
    const top = stage?.getBoundingClientRect().top || 0;
    const limit = (stage?.clientHeight || innerHeight) * 0.32;
    for (const nav of main.querySelectorAll(
      '[data-canvas-behavior="navigation"]',
    )) {
      const css = getComputedStyle(nav);
      if (
        !['sticky', 'fixed'].includes(css.position) ||
        parseFloat(css.top) > limit
      )
        continue;
      for (const el of [
        nav,
        ...nav.querySelectorAll(':scope > .canvas-children > [data-layer-id]'),
      ]) {
        const box = el.getBoundingClientRect();
        const end = box.bottom - top;
        if (box.width && end > 0 && end <= limit)
          bottom = Math.max(bottom, end + 12);
      }
    }
    return bottom;
  }
  function panelOffset(offset, scale) {
    if (appearance?.placement !== 'overlay') return offset;
    const room =
      (stage?.clientHeight || innerHeight) - panel.offsetHeight * scale;
    const top = stage?.getBoundingClientRect().top || 0;
    return Math.max(offset, top + (mobile ? room - 16 : room / 2));
  }
  function activate(index) {
    if (active === index) return;
    entries[active]?.link.removeAttribute('aria-current');
    active = index;
    const link = entries[active]?.link;
    link?.setAttribute('aria-current', 'location');
    if (link && !panel.matches(':hover,:focus-within')) {
      const box = link.getBoundingClientRect(),
        bounds = list.getBoundingClientRect();
      if (box.top < bounds.top || box.bottom > bounds.bottom)
        list.scrollTop +=
          box.top - bounds.top - bounds.height / 2 + box.height / 2;
    }
  }
  function update() {
    frame = 0;
    if (dirty) {
      dirty = false;
      rebuild();
    }
    if (!host?.isConnected || !panel) return;
    // Publication uses CSS sticky pinning. Stable scroll frames only locate the
    // current section in cached document coordinates; never measure every heading.
    if (!stage && nativeSticky && !geometryDirty) {
      const offset = topOffset();
      stickyViewport(offset, cachedScale);
      activate(
        window.scrollY > 0 && window.scrollY >= pageEnd - 2
          ? (positions.at(-1)?.index ?? -1)
          : currentSection(positions, window.scrollY + offset + 32, active),
      );
      return;
    }
    const narrow = narrowIndex();
    if (narrow !== mobile) {
      mobile = narrow;
      sidebar.dataset.indexMobile = String(narrow);
      if (appearance || choice === null) setCollapsed(defaultCollapsed(narrow));
    }
    const bounds = sidebar.getBoundingClientRect(),
      mainBox = main.getBoundingClientRect();
    // Luca's full-width footer sits outside its article grid. Keep the index
    // inside the article so a tall navigation card cannot cover the footer.
    const contentBottom =
      nativeSticky ||
      grid?.hasAttribute('data-page-index-grid') ||
      root.dataset.templateTheme === 'luca'
        ? (grid?.getBoundingClientRect().bottom ?? mainBox.bottom)
        : mainBox.bottom;
    chromeHeight = canvasHeaderInset();
    const anchorOffset = topOffset();
    // Pin against the whole page, including sections added below the template.
    const scale = root.getBoundingClientRect().width / root.offsetWidth || 1;
    const setPixel = (name, value) => {
      const text = value.toFixed(2) + 'px';
      if (panel.style.getPropertyValue(name) !== text)
        panel.style.setProperty(name, text);
    };
    setPixel(
      '--index-height',
      Math.max(
        160,
        ((stage?.clientHeight || innerHeight) -
          (stage ? Math.max(48, chromeHeight + 24) : anchorOffset + 24)) /
          scale,
      ),
    );
    const offset = panelOffset(anchorOffset, scale);
    const pin = !mobile || appearance?.placement === 'overlay';
    const scrollPinned = editorScrollTimeline && pin && bounds.width > 0;
    panel.toggleAttribute('data-scroll-pinned', scrollPinned);
    if (scrollPinned) {
      // These are fixed scroll-range endpoints, not per-frame translations.
      // Adding scrollTop cancels viewport movement; scale converts canvas px.
      const start = bounds.top + stage.scrollTop - offset;
      const travel = Math.max(
        0,
        (contentBottom - bounds.top - 16) / scale - panel.offsetHeight,
      );
      setPixel('--index-scroll-start', start);
      setPixel('--index-scroll-end', start + Math.max(1, travel * scale));
      setPixel('--index-scroll-travel', travel);
    }
    const pinned =
      !nativeSticky &&
      !scrollPinned &&
      pin &&
      bounds.top < offset &&
      bounds.width > 0;
    panel.toggleAttribute('data-pinned', pinned);
    if (nativeSticky) {
      const top =
        (offset - (stage?.getBoundingClientRect().top || 0)) / scale + 'px';
      if (panel.style.getPropertyValue('--index-top') !== top)
        panel.style.setProperty('--index-top', top);
    }
    if (pinned) {
      // The canvas uses contain:paint, which changes the containing block of
      // position:fixed. Translate in normal flow instead of escaping the canvas.
      panel.style.setProperty(
        '--index-shift',
        Math.max(
          0,
          Math.min(offset, contentBottom - panel.offsetHeight * scale - 16) -
            bounds.top,
        ) /
          scale +
          'px',
      );
    } else {
      panel.style.removeProperty('--index-shift');
    }
    cachedScale = scale;
    positions = entries
      .map((e, index) => ({
        index,
        top:
          e.heading.getBoundingClientRect().top + (stage ? 0 : window.scrollY),
      }))
      .sort((a, b) => a.top - b.top || a.index - b.index);
    pageEnd = document.documentElement.scrollHeight - innerHeight;
    geometryDirty = false;
    const atEnd = stage
      ? stage.scrollTop + stage.clientHeight >= stage.scrollHeight - 2
      : window.scrollY > 0 &&
        window.scrollY + innerHeight >=
          document.documentElement.scrollHeight - 2;
    activate(
      atEnd
        ? (positions.at(-1)?.index ?? -1)
        : currentSection(
            positions,
            (stage ? 0 : window.scrollY) + anchorOffset + 32,
            active,
          ),
    );
  }
  function stickyViewport(offset, scale) {
    const top = panelOffset(offset, scale) / scale + 'px';
    const height =
      Math.max(160, (innerHeight - offset - 24) / scale).toFixed(2) + 'px';
    if (panel.style.getPropertyValue('--index-top') !== top)
      panel.style.setProperty('--index-top', top);
    if (panel.style.getPropertyValue('--index-height') !== height)
      panel.style.setProperty('--index-height', height);
  }
  const changes = new MutationObserver((records) => {
    if (
      records.some((record) => {
        const el =
          record.target.nodeType === 1
            ? record.target
            : record.target.parentElement;
        if (el?.closest('[data-page-index-host],svg,.modern-pdf-reader'))
          return false;
        if (record.type === 'attributes') {
          if (record.attributeName === 'style') {
            if (headingAncestors.has(el)) schedule();
            return false;
          }
          if (record.attributeName !== 'class') return true;
          if (!el?.matches('.canvas-section')) return false;
          // Selection/hover/drag chrome does not change the page's headings.
          // Rebuilding for those classes resets the index during editing.
          const contentClasses = (value) =>
            (value || '')
              .split(/\s+/)
              .filter((name) => name && !name.startsWith('studio-'))
              .sort()
              .join(' ');
          return (
            contentClasses(record.oldValue) !==
            contentClasses(el.getAttribute('class'))
          );
        }
        if (record.type === 'characterData')
          return !!el?.closest('h1,h2,h3,p,[data-section-index]');
        return [...record.addedNodes, ...record.removedNodes].some(
          (n) =>
            n.nodeType === 1 &&
            (n.matches(
              'h1,h2,h3,[data-section-index],[data-page-index-host]',
            ) ||
              n.querySelector(
                'h1,h2,h3,[data-section-index],[data-page-index-host]',
              )),
        );
      })
    )
      schedule(true);
  });
  changes.observe(main, {
    subtree: true,
    childList: true,
    characterData: true,
    attributeOldValue: true,
    attributeFilter: [
      'hidden',
      'class',
      'style',
      'data-section-index',
      'data-index-hidden',
      'data-sidebar',
      'data-page-index-settings',
    ],
  });
  const onScroll = () => {
    hideTip();
    schedule(false, false);
  };
  const onLoad = () => schedule();
  const onToggle = () => schedule(true);
  window.addEventListener('scroll', onScroll, { passive: true });
  stage?.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onLoad);
  main.addEventListener('load', onLoad, true);
  main.addEventListener('toggle', onToggle, true);
  document.fonts?.addEventListener('loadingdone', onLoad);
  update();
  return () => {
    disposed = true;
    changes.disconnect();
    zoomChanges.disconnect();
    size.disconnect();
    cancelAnimationFrame(frame);
    window.removeEventListener('scroll', onScroll);
    stage?.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onLoad);
    main.removeEventListener('load', onLoad, true);
    main.removeEventListener('toggle', onToggle, true);
    measuredElements.clear();
    headingAncestors.clear();
    document.fonts?.removeEventListener('loadingdone', onLoad);
    panel?.remove();
    grid?.removeAttribute('data-page-index-collapsed');
    grid?.removeAttribute('data-index-side');
    grid?.removeAttribute('data-index-empty');
    sidebar?.removeAttribute('data-index-mobile');
    grid?.removeAttribute('data-index-overlay');
    generated.forEach((id, el) => {
      if (el.id === id) el.removeAttribute('id');
    });
  };
}
