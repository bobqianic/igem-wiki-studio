import type { MoveStyle } from '../document/move-style';
import { responsiveBoxCss } from './box-styles';
import {
  declarations,
  matchesScope,
  type Design,
  type Rule,
} from '../document/template-design';
export function designCss(d: Design, page: string, rules: Map<string, Rule>) {
  const root =
    '.page-css-root[data-page-css="' + page.replace(/[^a-z0-9-]/gi, '') + '"]';
  const t = d.theme;
  const lines: string[] = [];
  function add(target: string, value: string) {
    if (value)
      lines.push(
        root +
          target +
          '{' +
          value.split(';').filter(Boolean).join('!important;') +
          '!important}',
      );
  }
  const {
    maxWidth,
    gap,
    padding,
    margin,
    columns,
    radius,
    border,
    background,
    ...rest
  } = t;
  add('', declarations({ background, color: t.color, font: t.font }));
  if (background)
    add(' :is(main,.page-canvas,.wiki-main)', declarations({ background }));
  add(' :is(p,li,blockquote,.node-body,figcaption)', declarations(rest));
  if (t.lineHeight)
    add(' :is(p,li,blockquote,.node-body)', 'line-height:' + t.lineHeight);
  add(
    ' :is(h1,h2,h3,h4,h5,h6)',
    declarations({ color: t.heading, font: t.headingFont || t.font }),
  );
  if (t.headingSize) add(' h1', 'font-size:' + t.headingSize + 'px');
  if (t.accent) {
    add('', '--accent:' + t.accent);
    add(' a:not(.dt-button)', 'color:' + t.accent);
  }
  add(
    ' .page-canvas',
    declarations({ maxWidth, gap, padding, margin, columns }),
  );
  add(' .canvas-section', declarations({ radius, border }));
  if (t.sidebar === false)
    add(
      ' .page-canvas[data-sidebar="false"] :is(.wiki-sidebar,[data-page-index-sidebar])',
      'display:none',
    );
  function appearance(
    anchor: string,
    styles: MoveStyle[] = [],
    animated?: Set<string>,
  ) {
    for (const row of styles) {
      const path = row.path
        .split('/')
        .filter(Boolean)
        .map((step) => {
          const [tag, i] = step.split(':');
          return ' > :where(' + tag + ':nth-child(' + i + '))';
        })
        .join('');
      const entries = Object.entries(row.values);
      // !important base paint would mask the animation on those properties.
      const moving =
        !path && animated ? entries.filter(([key]) => animated.has(key)) : [];
      if (moving.length)
        lines.push(
          root +
            anchor +
            '{' +
            moving.map(([key, value]) => key + ':' + value).join(';') +
            '}',
        );
      add(
        anchor + path,
        entries
          .filter(([key]) => path || !animated?.has(key))
          .map(([key, value]) => key + ':' + value)
          .join(';'),
      );
    }
  }
  // Independent copies share neither a selector nor a binding with the
  // original. Explicit edits and subsequent moves override the snapshot.
  for (const place of d.placements) {
    if (!matchesScope(place.scope, page)) continue;
    const component = d.components.find((c) => c.id === place.component);
    for (const tile of component?.blocks ?? []) {
      const box = tile.canvas;
      if (!box?.styles) continue;
      const selector =
        ' [data-block-owner="' +
        place.id +
        '"][data-design-block="' +
        tile.id +
        '"]';
      const unmoved = selector + ':where(:not([data-canvas-moved]))';
      add(
        unmoved,
        'position:absolute;box-sizing:border-box;grid-area:auto;margin:0;right:auto;bottom:auto;left:' +
          box.x +
          'px;top:' +
          box.y +
          'px;width:' +
          box.w +
          'px;height:' +
          box.h +
          'px;min-width:0;min-height:0;max-width:none;max-height:none',
      );
      const animated = new Set<string>();
      const names = new Map<string, string>();
      for (const animation of box.keyframes ?? []) {
        const name =
          'studio-copy-' + place.id + '-' + tile.id + '-' + names.size;
        names.set(animation.name, name);
        const steps = animation.steps.map(({ offset, values }) => {
          const declarations = Object.entries(values).map(([key, value]) => {
            if (!key.startsWith('animation-')) animated.add(key);
            return key + ':' + value;
          });
          return offset * 100 + '%{' + declarations.join(';') + '}';
        });
        lines.push('@keyframes ' + name + '{' + steps.join('') + '}');
      }
      appearance(unmoved, box.styles, animated.size ? animated : undefined);
      const original = box.styles.find((row) => !row.path)?.values[
        'animation-name'
      ];
      if (names.size && original)
        add(
          selector,
          'animation-name:' +
            original
              .split(',')
              .map((v) => names.get(v.trim()) ?? v.trim())
              .join(','),
        );

      const style = { ...tile.style, ...place.overrides?.[tile.id]?.style };
      if (box.buttonFace) {
        const { background, radius, padding, border, ...rest } = style;
        add(selector, declarations(rest));
        add(
          selector + ' > [data-copy-content]',
          declarations({ background, radius, padding, border }),
        );
      } else add(selector, declarations(style));
    }
  }
  // Apply the original appearance before explicit design rules, so a later
  // edit or resize still wins. Child paths use zero additional specificity.
  for (const move of d.mounts ?? []) {
    if (move.page !== page) continue;
    const anchor = ' [data-canvas-moved="' + move.source + '"]';
    add(
      anchor,
      'position:absolute;box-sizing:border-box;grid-area:auto;margin:0;left:' +
        move.x +
        'px;top:' +
        move.y +
        'px;right:auto;bottom:auto;width:' +
        move.w +
        'px;height:' +
        move.h +
        'px;min-width:0;min-height:0;max-width:none;max-height:none',
    );
    appearance(anchor, move.styles);
  }
  for (const [key, r] of rules) {
    const selector = key.includes(':')
      ? '[data-template-key="' + key + '"]'
      : '[data-layer-id="' + key + '"]';
    const node = ' ' + selector;
    const geometry = responsiveBoxCss(root + node, r);
    if (geometry) lines.push(geometry);
    if (r.style) {
      add(' ' + selector, declarations(r.style));
      if (!key.includes(':')) {
        add(
          node + '[data-layer-kind="text"] :is(h2,h3)',
          declarations({ color: r.style.color }),
        );
        add(
          node +
            '[data-layer-kind="text"] .custom-text, ' +
            root +
            node +
            '[data-layer-kind="button"] .canvas-button',
          declarations({
            color: r.style.color,
            size: r.style.size,
            weight: r.style.weight,
            font: r.style.font,
            align: r.style.align,
            italic: r.style.italic,
            underline: r.style.underline,
          }),
        );
      }
      if (!key.includes(':') && (r.style.color || r.style.size))
        add(
          ' [data-site-header] ' + selector + ' .canvas-button',
          declarations({ color: r.style.color, size: r.style.size }),
        );
    }
    if (r.headingStyle)
      add(
        node + ':is([data-layer-kind="text"],[data-layer-kind="accordion"]) [data-node-text="title"]',
        declarations(r.headingStyle),
      );
    if (
      r.navigation ||
      r.headerLayout ||
      r.headerGap !== undefined ||
      r.headerPadding !== undefined
    ) {
      const native = !key.includes(':');
      const surface =
        node + (native ? '.canvas-section[data-site-header]' : '');
      const row = surface + (native ? ' > .canvas-children' : '');
      const nav = row + (native ? ' > .studio-native-nav' : ' .wiki-nav');
      const layout = r.headerLayout || 'template';
      const centered = layout === 'center';
      const reverse = layout === 'reverse';
      if (r.headerPadding !== undefined)
        add(surface, 'padding-block:' + r.headerPadding + 'px');
      add(surface, 'overflow:visible');
      if (r.headerPadding !== undefined || centered || r.navigation)
        add(surface, 'height:auto');
      if (!native && r.headerPadding === undefined)
        add(surface + ':has(.menu-toggle)', 'min-height:76px');
      if (native) {
        add(
          row,
          'display:flex;flex-wrap:wrap;align-items:center;overflow:visible',
        );
        add(
          nav,
          'display:flex;align-items:center;gap:18px;margin-left:auto;max-width:100%;font-size:15px',
        );
        add(
          nav + ' details',
          'position:relative;background:none;border:0;padding:0',
        );
        add(
          nav + ' summary',
          'cursor:pointer;list-style:none;display:flex;gap:5px',
        );
        add(
          nav + ' a',
          'display:block;color:inherit;text-decoration:none;overflow-wrap:anywhere',
        );
        add(
          nav + ' .nav-dropdown',
          'position:absolute;left:0;z-index:99;min-width:165px;max-width:80vw;padding:8px;background:white;color:#19222b;border:1px solid #ddd;border-radius:9px;box-shadow:0 8px 24px #0002',
        );
        add(nav + ' details:last-child .nav-dropdown', 'right:0;left:auto');
        if (reverse)
          add(nav + ' details:first-child .nav-dropdown', 'left:0;right:auto');
        add(nav + ' .nav-dropdown a', 'padding:8px;border-radius:5px');
        add(nav + ' .nav-dropdown a:hover', 'background:#f3f4f6');
        // Anchor the open menu to the full row on narrow screens. Expanding
        // one group must not change the position of neighboring links.
        const mobileNav = root + nav;
        lines.push(
          '@media(max-width:760px){' +
            mobileNav +
            '[aria-label]{position:relative!important;order:3!important;width:100%!important;margin-inline:0!important;justify-content:flex-start!important;row-gap:6px!important;font-size:14px!important}' +
            mobileNav +
            ' details{position:static!important}' +
            mobileNav +
            ' details .nav-dropdown{top:100%!important;inset-inline:0!important;max-height:50vh!important;overflow:auto!important;box-sizing:border-box!important;max-width:100%!important}' +
            mobileNav +
            ' summary,' +
            mobileNav +
            ' > a{padding-block:9px!important}}',
        );
      } else {
        add(row, 'flex-wrap:wrap');
        add(row + ' > #wiki-menu.mobile-open', 'order:3;top:100%');
        add(
          row + ' > #wiki-menu.mobile-open .wiki-nav > a[data-nav-id]',
          'display:block;padding-block:10px',
        );
        add(nav + ' .nav-group summary', 'overflow-wrap:anywhere');
        add(
          nav + ' .nav-dropdown',
          'max-width:min(85vw,320px);overflow-wrap:anywhere',
        );
        if (reverse)
          add(
            nav + ' .nav-group:first-child .nav-dropdown',
            'left:0;right:auto',
          );
        add(row + ' > #wiki-menu', 'max-width:100%;min-width:0');
        add(
          nav + ' > a[data-nav-id]',
          'color:inherit;text-decoration:none;overflow-wrap:anywhere',
        );
        add(nav + ' > a[data-nav-id]:hover', 'text-decoration:underline');
      }
      add(nav, 'flex-wrap:wrap');
      if (r.headerGap !== undefined) {
        add(nav, 'gap:' + r.headerGap + 'px');
      }
      if (layout !== 'template') {
        add(
          row,
          'display:flex;align-items:center;justify-content:' +
            (centered ? 'center' : native ? 'flex-start' : 'space-between'),
        );
        if (native) {
          add(
            row + ' > [data-layer-kind="button"]:nth-child(2)',
            'margin-inline:0',
          );
          add(
            row + ' > [data-layer-kind]',
            'width:auto;flex:0 1 auto;max-width:100%;grid-column:auto',
          );
          add(
            nav,
            'order:' +
              (reverse ? '-1' : '1') +
              ';margin-inline:' +
              (centered ? '0' : reverse ? '0 auto' : 'auto 0'),
          );
        } else {
          add(row + ' > .wiki-brand', 'order:' + (reverse ? '1' : '0'));
          add(row + ' > #wiki-menu', 'order:' + (reverse ? '0' : '1'));
          if (reverse)
            add(row + ' > #wiki-menu:has(.wiki-nav)', 'align-self:center');
        }
        if (centered) {
          add(row, 'row-gap:14px');
          add(
            native ? nav : row + ' > #wiki-menu',
            'width:100%;flex-basis:100%',
          );
          add(nav, 'justify-content:center');
        }
      }
    }
    if (
      r.footerLayout ||
      r.footerAlign ||
      r.footerGap !== undefined ||
      r.footerPadding !== undefined ||
      r.footerLinks?.length
    ) {
      const native = !key.includes(':');
      // Native footer grids also have a section layout in the page stylesheet.
      // Scope explicit choices to that single section and its children.
      const surface =
        ' ' +
        selector +
        (native ? '.canvas-section[data-layer-kind="section"]' : '');
      const wrap = surface + (native ? ' > .canvas-children' : '');
      const layout = r.footerLayout || 'template';
      const align = r.footerAlign || 'start';
      const gap = r.footerGap ?? 20;
      if (r.footerPadding !== undefined)
        add(surface, 'padding-block:' + r.footerPadding + 'px');
      if (layout === 'template') {
        if (!native) add(wrap, 'flex-wrap:wrap');
        if (r.footerGap !== undefined) add(wrap, 'gap:' + gap + 'px');
      } else {
        const common = 'gap:' + gap + 'px;text-align:' + align + ';';
        if (layout === 'columns') {
          if (!native)
            add(
              wrap,
              common +
                'display:grid;grid-template-columns:minmax(0,1fr);justify-items:' +
                align,
            );
          add(
            native ? wrap : wrap + ' > [data-footer-grid]',
            common +
              'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));justify-items:' +
              align +
              ';align-items:start',
          );
        } else {
          const stack = layout === 'stack';
          add(
            wrap,
            common +
              'display:flex;flex-direction:' +
              (stack ? 'column' : 'row') +
              ';flex-wrap:wrap;align-items:' +
              (stack ? align : 'center') +
              ';justify-content:' +
              (stack ? 'start' : align),
          );
        }
        add(
          wrap + ' > *',
          'min-width:0;max-width:100%;grid-column:auto;overflow-wrap:anywhere',
        );
        if (layout === 'columns' && !native)
          add(wrap + ' > [data-footer-grid]', 'width:100%');
        if (native) {
          add(
            wrap + ' > [data-layer-kind="text"]',
            (layout === 'row' ? 'width:auto;flex:0 1 auto' : 'width:100%') +
              ';text-align:' +
              align,
          );
          add(
            wrap + ' > [data-layer-kind="text"] .custom-text',
            'margin-inline:' +
              (align === 'center'
                ? 'auto'
                : align === 'end'
                  ? 'auto 0'
                  : '0 auto'),
          );
        }
      }
      add(
        wrap +
          (layout === 'columns' && !native
            ? ' > [data-footer-grid] > a'
            : ' > a'),
        'max-width:100%;min-width:0;overflow-wrap:anywhere;white-space:normal;box-sizing:border-box',
      );
      if (r.footerLinks?.some((l) => !!l.color)) {
        for (const link of r.footerLinks)
          if (link.color)
            add(
              wrap + ' [data-footer-link="' + link.id + '"]',
              'color:' + link.color,
            );
      }
    }
    if (r.logoSize || r.src) {
      const target = key.includes(':')
        ? ' .wiki-brand .brand-mark:has(' + selector + ')'
        : ' [data-site-header] .canvas-children > ' + selector;
      const box = r.logoSize
        ? 'width:' +
          r.logoSize +
          'px;height:' +
          r.logoSize +
          'px;min-height:0;flex:none;'
        : '';
      add(target, box + 'mix-blend-mode:normal');
      add(
        target + ' :is(img,.media-html,.custom-html-block,iframe)',
        'width:100%;height:100%;min-height:0;object-fit:contain;mix-blend-mode:normal',
      );
    }
  }
  if (d.mounts?.some((m) => m.page === page)) {
    lines.push(
      root +
        '[data-canvas-parent],' +
        root +
        ' [data-canvas-parent]:not([data-canvas-moved],[data-free-child],[data-canvas-copy]){position:relative}',
    );
    lines.push(
      root +
        ' [data-canvas-moved]{position:absolute!important;pointer-events:auto}',
    );
    lines.push(
      root +
        ' [data-canvas-slot]{visibility:hidden!important;pointer-events:none!important}',
    );
  }
  if (d.placements.length)
    lines.push(`
 ${root} .dt-instance{grid-column:1/-1;max-width:100%;width:100%;min-width:0;overflow-wrap:anywhere;box-sizing:border-box}
 ${root} .dt-instance :where(h2,p,blockquote){margin:0;white-space:pre-line}
 ${root} .dt-instance .dt-stack{display:flex;flex-direction:column;gap:12px;align-items:stretch}
 ${root} .dt-instance .dt-columns{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:18px}
 ${root} .dt-instance .dt-button{display:inline-block;align-self:flex-start;padding:10px 20px;border-radius:9px;background:${t.accent || '#205d54'};color:white;text-decoration:none}
 ${root} .dt-instance .dt-image{display:block;max-width:100%;height:auto}
 ${root} .dt-instance[data-canvas-instance="overlay"]{display:contents}
 ${root} .dt-instance[data-canvas-instance="flow"]{display:block;position:relative;overflow:visible;padding:0;margin:0}
 ${root}:has(>.dt-instance[data-canvas-instance]),${root} :where([data-layer-id],[data-template-key]):has(>.dt-instance[data-canvas-instance="overlay"]){position:relative}
 ${root} .dt-instance [data-canvas-copy]{z-index:2;min-width:0;min-height:0;max-height:none;overflow-wrap:anywhere}
 ${root} .dt-instance [data-canvas-copy].dt-button{padding:0;background:transparent}
 ${root} .dt-instance [data-canvas-copy].dt-image{object-fit:contain}
 ${root} .dt-instance [data-canvas-copy].dt-image > .media-empty{height:100%}
 ${root} .dt-instance [data-canvas-copy]>.ds-art-frame{height:100%!important}
 ${root} .dt-instance .dt-spacer{min-height:16px}
 ${root} .dt-instance .dt-divider{width:100%;border:0;border-top:1px solid #d0d5db}
 @media(max-width:600px){${root} .dt-instance .dt-columns{grid-template-columns:1fr!important}}
 `);
  for (const place of d.placements) {
    const component = d.components.find((c) => c.id === place.component);
    for (const tile of component?.blocks || []) {
      const custom = place.overrides?.[tile.id];
      const geometry = responsiveBoxCss(
        root +
          ' [data-block-owner="' +
          place.id +
          '"][data-design-block="' +
          tile.id +
          '"]',
        {
          ...tile,
          ...custom,
          compactBox: { ...tile.compactBox, ...custom?.compactBox },
        },
      );
      if (geometry) lines.push(geometry);
    }
  }
  for (const row of d.stacking ?? []) {
    if (row.page !== page) continue;
    const [key, block] = row.source.split('/');
    const selector = block
      ? ' [data-block-owner="' + key + '"][data-design-block="' + block + '"]'
      : key.includes(':')
        ? ' [data-template-key="' + key + '"]'
        : ' [data-layer-id="' + key + '"]';
    add(selector, 'z-index:' + row.rank);
    // Static flow content needs positioning for z-index. Keep absolute
    // copies, moved items, sticky elements and free-layout children intact.
    if (row.relative)
      lines.push(
        root +
          selector +
          ':not([data-canvas-moved],[data-canvas-copy],[data-free-child]){position:relative}',
      );
  }
  return lines.join('\n');
}
