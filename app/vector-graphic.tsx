import { createElement, memo, type ReactNode } from 'react';
import { validVector, type Vector } from './document/vector';
export const VectorGraphic = memo(function VectorGraphic({
  vector,
  label,
  choose,
  selected,
}: {
  vector: Vector;
  label: string;
  choose?: (id: string) => void;
  selected?: string;
}) {
  if (!validVector(vector)) return null;
  const children = new Map<string | undefined, Vector['parts']>();
  for (const part of vector.parts) {
    if (part.hidden) continue;
    const list = children.get(part.parent);
    if (list) list.push(part);
    else children.set(part.parent, [part]);
  }
  function render(parent?: string): ReactNode {
    return children
      .get(parent)
      ?.map(({ id, tag, name, hidden, parent: _, text, ...attrs }) =>
        createElement(
          tag,
          {
            ...attrs,
            key: id,
            'data-vector-id': id,
            'aria-label': name,
            ...(choose
              ? {
                  onClick: (event: MouseEvent) => {
                    event.stopPropagation();
                    choose(id);
                  },
                  style: {
                    cursor: 'pointer',
                    filter:
                      selected === id
                        ? 'drop-shadow(0 0 3px var(--studio-focus, #0871f6))'
                        : undefined,
                  },
                }
              : {}),
          },
          tag === 'g' ? render(id) : tag === 'text' ? text : undefined,
        ),
      );
  }
  return (
    <svg
      role="img"
      aria-label={label}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={vector.viewBox}
      style={{
        display: 'block',
        width: '100%',
        height: '100%',
        maxWidth: '100%',
      }}
    >
      {render()}
    </svg>
  );
});
