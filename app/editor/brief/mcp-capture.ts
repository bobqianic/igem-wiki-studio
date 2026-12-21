import { snapshot } from './canvas-clipboard';
import { available, includeGroups, type QuickTools } from './canvas-selection';
import { pageRules, readDesign } from '../../document/template-design';
import { templateOutline } from '../../document/template-outline';
import type { Blocks } from '../../content';

// Only an explicit MCP selection preview performs a capture. Reuse the
// editor's DOM selection, nested SVG and computed-style clipboard encoder.
export async function captureSelection(
  data: Blocks,
  page: string,
  ids: string[],
  ticket: string,
  key: string,
) {
  const send = async (body: unknown) => {
    const url = new URL('/mcp/capture', location.origin);
    url.searchParams.set('key', key);
    url.searchParams.set('ticket', ticket);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Error('Selection expired or too large.');
  };
  try {
    for (
      let attempt = 0;
      attempt < 120 && !document.querySelector('.page-css-root');
      attempt++
    )
      await new Promise((resolve) => requestAnimationFrame(resolve));
    await document.fonts.ready;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    const draft = readDesign(data['site:design']?.value);
    const t = {
      page,
      items: templateOutline(data, page),
      draft,
      rules: pageRules(draft, page),
      canvasId: 'mcp',
    } as QuickTools;
    const all = available(document, t, true);
    const identity = (v: (typeof all)[number]) =>
      v.instance ? v.instance + '/' + v.key : v.key;
    const requested = ids.map((id) => {
      const obj = all.find((x) => identity(x) === id);
      if (!obj) throw Error('Element is locked, hidden or unavailable: ' + id);
      return obj;
    });
    const selected = includeGroups(requested, t);
    const root = document
      .querySelector('.page-css-root')!
      .getBoundingClientRect();
    const measure = (v: (typeof all)[number]) => {
      const r = v.box.getBoundingClientRect();
      return {
        source: identity(v),
        x: r.left - root.left,
        y: r.top - root.top,
        w: r.width,
        h: r.height,
      };
    };
    const boxes = selected.map(measure);
    const peers = all
      .filter(
        (v) =>
          !selected.some((o) => o.box.contains(v.box) || v.box.contains(o.box)),
      )
      .map(measure)
      .filter((b) => b.w > 3 && b.h > 3)
      .slice(0, 99);
    peers.unshift({
      source: '$page',
      x: 0,
      y: 0,
      w: root.width,
      h: root.height,
    });
    let clip, warning;
    try {
      clip = snapshot(selected, t);
      clip.x -= root.left + scrollX;
      clip.y -= root.top + scrollY;
    } catch (e) {
      warning = (e as Error).message;
    }
    await send({ boxes, peers, clip, warning });
  } catch (e) {
    await send({ error: (e as Error).message }).catch(() => {});
  }
}
