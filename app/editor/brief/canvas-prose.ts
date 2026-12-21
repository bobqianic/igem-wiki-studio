import { fontKey } from '../../studio-fonts';
import {
  declarations,
  type TextRun,
  type WordStyle,
} from '../../document/template-design';
import { joinRuns, normalized } from '../../document/text-runs';
import { splitMathText, renderEquation } from '../../equation-block';

export type SelectionOffsets =
  import('../../document/shared-prose').TextSelection;

export function typography(el: Element): WordStyle {
  const css = el.ownerDocument.defaultView!.getComputedStyle(el);
  const rgb = css.color.match(/\d+/g);
  return {
    font: fontKey(css.fontFamily),
    size: Math.max(8, Math.min(168, Math.round(parseFloat(css.fontSize)))),
    weight: Math.min(
      900,
      Math.max(100, Math.round(Number(css.fontWeight) || 400)),
    ),
    italic: css.fontStyle === 'italic',
    underline: css.textDecorationLine.includes('underline'),
    color:
      rgb?.length === 3
        ? '#' + rgb.map((v) => Number(v).toString(16).padStart(2, '0')).join('')
        : undefined,
  };
}

// Import emphasis and explicit breaks from a template the first time it is edited.
export function initialRuns(
  root: HTMLElement,
  text: string,
  saved?: TextRun[],
) {
  if (saved?.length && joinRuns(saved) === text) return normalized(saved);
  if (!root.childElementCount || root.querySelector('[data-inline-equation]'))
    return [{ text }];
  const runs: TextRun[] = [];
  const base = typography(root);
  function visit(node: Node, style?: WordStyle) {
    if (node.nodeType === 3) runs.push({ text: node.textContent || '', style });
    else if (node.nodeName === 'BR') runs.push({ text: '\n' });
    else if (node.nodeType === 1) {
      const local =
        node === root
          ? undefined
          : Object.fromEntries(
              Object.entries(typography(node as Element)).filter(
                ([k, v]) => v !== base[k as keyof WordStyle],
              ),
            );
      node.childNodes.forEach((c) => visit(c, local));
    }
  }
  visit(root);
  return joinRuns(runs).replaceAll('\n', ' ') === text.replaceAll('\n', ' ')
    ? normalized(runs)
    : [{ text }];
}

// Work in the iframe's document. Formula markup is a single token in the model.
export function serialize(node: Node): string {
  if (node.nodeType === 3) return node.textContent || '';
  if (node.nodeType === 1) {
    const raw = (node as HTMLElement).dataset.formula;
    if (raw !== undefined) return raw;
    if (node.nodeName === 'BR') return '\n';
  }
  return Array.from(node.childNodes, serialize).join('');
}

export function offsets(root: HTMLElement): SelectionOffsets | undefined {
  const selection = root.ownerDocument.getSelection();
  if (
    !selection?.rangeCount ||
    !root.contains(selection.anchorNode) ||
    !root.contains(selection.focusNode)
  )
    return;
  // Native ranges can end inside KaTeX's nested HTML or MathML. Clamp
  // those endpoints before translating them to offsets in the LaTeX source.
  const range = selection.getRangeAt(0).cloneRange();
  const tokenAt = (node: Node) =>
    (node.nodeType === 1 ? (node as Element) : node.parentElement)?.closest(
      '[data-formula]',
    );
  const first = tokenAt(range.startContainer),
    last = tokenAt(range.endContainer);
  if (first) range.setStartBefore(first);
  if (last) range.setEndAfter(last);
  const before = range.cloneRange();
  before.selectNodeContents(root);
  before.setEnd(range.startContainer, range.startOffset);
  const start = serialize(before.cloneContents()).length;
  return {
    start,
    end: start + serialize(range.cloneContents()).length,
    backwards:
      !selection.isCollapsed &&
      selection.focusNode === range.startContainer &&
      selection.focusOffset === range.startOffset,
  };
}

export function textPoint(
  root: HTMLElement,
  offset: number,
  raw?: string,
): [Node, number] {
  const doc = root.ownerDocument;
  let tokens = 0;
  const formulas =
    raw?.includes('$') || raw?.includes('\\')
      ? splitMathText(raw).filter((p) => p.source !== undefined)
      : [];
  const walker = doc.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    {
      acceptNode(node) {
        if (node.parentElement?.closest('[data-inline-equation]'))
          return NodeFilter.FILTER_REJECT;
        if (
          node.nodeType === 3 ||
          node.nodeName === 'BR' ||
          (node as HTMLElement).hasAttribute('data-inline-equation')
        )
          return NodeFilter.FILTER_ACCEPT;
        return NodeFilter.FILTER_SKIP;
      },
    },
  );
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length =
      node.nodeType === 1 && node.nodeName !== 'BR' && raw !== undefined
        ? (formulas[tokens++]?.text.length ?? serialize(node).length)
        : serialize(node).length;
    if (offset <= length) {
      if (node.nodeType === 3) return [node, offset];
      const parent = node.parentNode!;
      return [
        parent,
        Array.from(parent.childNodes).indexOf(node as ChildNode) +
          (offset ? 1 : 0),
      ];
    }
    offset -= length;
  }
  return [root, root.childNodes.length];
}
export function select(root: HTMLElement, where: SelectionOffsets) {
  root.focus({ preventScroll: true });
  const start = textPoint(root, where.start),
    end = textPoint(root, where.end);
  root.ownerDocument
    .getSelection()
    ?.setBaseAndExtent(
      ...(where.backwards ? end : start),
      ...(where.backwards ? start : end),
    );
}

export function draw(root: HTMLElement, runs: TextRun[]) {
  const doc = root.ownerDocument;
  const content = doc.createDocumentFragment();
  for (const run of runs) {
    let parent: Node = content;
    if (run.style) {
      const span = doc.createElement('span');
      span.dataset.wordStyle = '1';
      span.style.cssText = declarations(run.style);
      content.append(span);
      parent = span;
    }
    for (const part of splitMathText(run.text)) {
      if (part.source === undefined) {
        parent.appendChild(doc.createTextNode(part.text));
        continue;
      }
      const token = doc.createElement('span');
      token.dataset.formula = part.text;
      token.dataset.inlineEquation = '';
      token.contentEditable = 'false';
      token.title = 'Double-click to edit equation';
      token.className = part.display ? 'text-math-display' : 'text-math-inline';
      const { html } = renderEquation(part.source, part.display);
      if (html) token.innerHTML = html;
      else token.textContent = part.text;
      parent.appendChild(token);
    }
  }
  root.replaceChildren(content);
}

export function textRoot(el: HTMLElement) {
  return (
    el.querySelector<HTMLElement>(
      ':scope > [data-copy-content] > span:first-child, :scope > [data-node-text="linkLabel"], :scope > .media-text [data-node-text="body"], :scope > .media-button [data-node-text="linkLabel"], :scope > .canvas-button [data-node-text="linkLabel"]',
    ) || el
  );
}
