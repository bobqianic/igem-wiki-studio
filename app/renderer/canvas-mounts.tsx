import {
  cloneElement,
  isValidElement,
  type CSSProperties,
  type ReactNode,
  type ReactElement,
} from 'react';
import type { CanvasMount } from '../document/template-design';
import { canContain } from '../document/template-tree';

type Props = Record<string, unknown> & {
  children?: ReactNode;
  style?: CSSProperties;
};
type Node = ReactElement<Props>;

// Resolve placements before React renders the page. The preview, server render
// and static export all get the same tree, including nested moved containers.
// No DOM adoption or extra copy of the source object is needed.
export function mountCanvas(root: ReactElement, moves: CanvasMount[]) {
  if (!moves.length) return root;
  const nodes = new Map<string, Node>();
  const identities = new Map<Node, string>();
  const parents = new Map<string, string>();
  function scan(node: ReactNode, parent: string) {
    if (Array.isArray(node)) {
      for (const child of node) scan(child, parent);
      return;
    }
    if (!isValidElement<Props>(node)) return;
    const p = node.props;
    const id = p['data-design-block']
      ? p['data-block-owner'] + '/' + p['data-design-block']
      : p['data-template-key'] || p['data-layer-id'];
    if (typeof id === 'string') {
      nodes.set(id, node);
      identities.set(node, id);
      parents.set(id, parent);
      parent = id;
    }
    scan(p.children, parent);
  }
  scan(root, '');
  const outgoing = new Map<string, CanvasMount>();
  const incoming = new Map<string, CanvasMount[]>();
  for (const move of moves) {
    const { source, parent } = move;
    const dest = nodes.get(parent);
    if (
      !nodes.has(source) ||
      (parent &&
        (!dest || typeof dest.type !== 'string' || !canContain(dest.type)))
    )
      continue;
    // Old snapshots can outlive their target. Keep the object in place if
    // a later structure edit makes this relationship invalid.
    let cursor = parent;
    for (let i = 0; cursor && cursor !== source && i < 100; i++)
      cursor = parents.get(cursor) ?? '';
    if (cursor) continue;
    parents.set(source, parent);
    outgoing.set(source, move);
    incoming.set(parent, [...(incoming.get(parent) || []), move]);
  }

  function render(node: ReactNode, move?: CanvasMount): ReactNode {
    if (Array.isArray(node)) return node.map((v) => render(v));
    if (!isValidElement<Props>(node)) return node;
    const p = node.props;
    if (p['data-canvas-omit']) return null;
    const id = node === root ? '' : identities.get(node);
    const old = id && outgoing.get(id);
    if (old && !move) {
      if (!old.slot) return null;
      const [width, height, marginTop, marginRight, marginBottom, marginLeft] =
        old.slot;
      return (
        <span
          key={'slot-' + old.source}
          aria-hidden="true"
          data-canvas-slot=""
          style={{
            display: old.baseline === undefined ? 'block' : 'inline-block',
            verticalAlign: old.baseline,
            border: 0,
            padding: 0,
            visibility: 'hidden',
            pointerEvents: 'none',
            boxSizing: 'border-box',
            width,
            maxWidth: '100%',
            height,
            marginTop,
            marginRight,
            marginBottom,
            marginLeft,
            gridColumn: p.style?.gridColumn,
            gridRow: p.style?.gridRow,
          }}
        />
      );
    }
    const added = id === undefined ? undefined : incoming.get(id);
    const updated: Props = {};
    const children = render(p.children);
    if (added) {
      updated['data-canvas-parent'] = '1';
      // Keep the existing siblings at their original React depth. Nesting
      // their array in another array remounts the diagram and discards its
      // live SVG nodes, media playback and iframe state on drop and undo.
      updated.children = [
        ...(Array.isArray(children) ? children : [children]),
        ...added.map((m) => render(nodes.get(m.source), m)),
      ];
    } else if (children !== p.children) updated.children = children;
    if (!move)
      return Object.keys(updated).length ? cloneElement(node, updated) : node;
    const {
      source,
      x,
      y,
      w,
      h,
      family,
      size,
      weight,
      leading,
      tracking,
      color,
    } = move;
    updated['data-canvas-moved'] = source;
    updated['data-fit-child'] = '1';
    updated.style = {
      fontFamily: family,
      fontSize: size,
      fontWeight: weight,
      lineHeight: leading === undefined ? undefined : leading + 'px',
      letterSpacing: tracking,
      color,
      ...p.style,
      position: 'absolute',
      boxSizing: 'border-box',
      margin: 0,
      top: y,
      left: x,
      right: 'auto',
      bottom: 'auto',
      width: w,
      height: h,
      minHeight: 0,
      minWidth: 0,
      maxWidth: 'none',
      maxHeight: 'none',
      zIndex: 3,
    };
    const result = cloneElement(node, { ...updated, key: 'mount-' + source });
    const owner = p['data-block-owner'];
    return typeof owner === 'string' ? (
      <div
        key={'mount-' + source}
        className="dt-instance"
        data-design-instance={owner}
        data-canvas-instance="overlay"
      >
        {result}
      </div>
    ) : (
      result
    );
  }
  return render(root);
}
