import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowUpToLine,
  ArrowDownToLine,
  ArrowUp,
  ArrowDown,
  Check,
  Layers,
  Group,
  Type,
  Image,
  Box,
} from 'lucide-react';
import { type Hit, type QuickTools, selectObject } from './canvas-selection';
import { objectName, identity } from './canvas-parents';
import {
  stackFor,
  orderChanges,
  reorder,
  intersects,
  type Unit,
  type OrderAction,
} from './canvas-order';

const actions = [
  ['front', 'Bring to front', 'Ctrl+Shift+]', ArrowUpToLine],
  ['forward', 'Bring forward', 'Ctrl+]', ArrowUp],
  ['backward', 'Send backward', 'Ctrl+[', ArrowDown],
  ['back', 'Send to back', 'Ctrl+Shift+[', ArrowDownToLine],
] as const;
export type OrderMenu = {
  x: number;
  y: number;
  atPointer: boolean;
  units: Unit[];
  choices: Hit[][];
};
export function orderMenu(
  items: Hit[],
  tools: QuickTools,
  x: number,
  y: number,
  underPointer?: Hit[],
): OrderMenu {
  const units = stackFor(items, tools);
  const choices = underPointer
    ? underPointer.map((v) => selectObject(v, [], false, tools))
    : units
        .filter(
          (v) =>
            v.selected ||
            v.items.some((it) =>
              items.some((s) =>
                intersects(
                  it.box.getBoundingClientRect(),
                  s.box.getBoundingClientRect(),
                ),
              ),
            ),
        )
        .reverse()
        .map((v) => v.items);
  return { x, y, units, choices, atPointer: !!underPointer };
}
export type MenuPoint = { x: number; y: number; atPointer?: boolean };
export function CanvasPopup({
  menu,
  name,
  children,
}: {
  menu: MenuPoint;
  name: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current!;
    const host = panel.parentElement!;
    const width = host.clientWidth,
      height = host.clientHeight;
    const w = panel.offsetWidth,
      h = panel.offsetHeight;
    const x = menu.x + w + 12 < width ? menu.x + 8 : menu.x - w - 8;
    const y = menu.atPointer
      ? menu.y - 12
      : menu.y + 10 + h < height
        ? menu.y + 10
        : menu.y - h - 10;
    panel.style.left = Math.max(5, Math.min(x, width - w - 5)) + 'px';
    panel.style.top = Math.max(5, Math.min(y, height - h - 5)) + 'px';
    panel.focus({ preventScroll: true });
  }, [menu]);
  return (
    <div
      className="canvas-order"
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-label={name}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(e) => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        const buttons = Array.from(
          e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'),
        );
        if (!buttons.length) return;
        const current = buttons.indexOf(
          document.activeElement as HTMLButtonElement,
        );
        const next =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? buttons.length - 1
              : e.key === 'ArrowDown'
                ? current + 1
                : current < 0
                  ? buttons.length - 1
                  : current - 1;
        buttons[(next + buttons.length) % buttons.length].focus();
      }}
    >
      {children}
    </div>
  );
}
export function OrderPanel({
  menu,
  tools,
  selected,
  act,
  pick,
  clipboard,
}: {
  menu: OrderMenu;
  tools: QuickTools;
  selected: Hit[];
  act: (action: OrderAction) => void;
  pick: (item: Hit, toggle: boolean) => void;
  clipboard: ReactNode;
}) {
  const [hover, preview] = useState<Hit[]>([]);
  return (
    <>
      {hover.map((item) => {
        const r = item.box.getBoundingClientRect();
        return (
          <div
            key={identity(item)}
            className="order-preview"
            style={{ left: r.x, top: r.y, width: r.width, height: r.height }}
          />
        );
      })}
      <CanvasPopup menu={menu} name="Layer order">
        {menu.atPointer && clipboard}
        <div className="order-actions">
          {actions.map(([id, label, shortcut, Icon]) => {
            const disabled = !orderChanges(menu.units, reorder(menu.units, id));
            return (
              <button
                type="button"
                key={id}
                disabled={disabled}
                aria-label={label}
                onClick={() => act(id)}
              >
                <Icon size={16} />
                {label}
                <kbd>{shortcut}</kbd>
              </button>
            );
          })}
        </div>
        {menu.choices.length > 1 && (
          <>
            <div className="order-title">
              {menu.atPointer ? 'Objects here' : 'Overlapping objects'}
              <span>Front first</span>
            </div>
            <div
              className="order-list"
              role="group"
              aria-label="Select overlapping object"
              onPointerLeave={() => preview([])}
            >
              {menu.choices.map((items, i) => {
                const item = items[0],
                  active = items.some((it) =>
                    selected.some((v) => v.box === it.box),
                  );
                const Icon =
                  items.length > 1
                    ? Group
                    : item.text !== undefined
                      ? Type
                      : item.box.matches('img,svg,.dt-image,.ds-visual')
                        ? Image
                        : Box;
                const detail =
                  items.length > 1
                    ? 'Group of ' + items.length
                    : item.box.hasAttribute('data-canvas-copy')
                      ? 'Copy'
                      : item.instance
                        ? 'Block'
                        : '';
                const name =
                  items.length > 1
                    ? items.map((v) => objectName(v, tools)).join(', ')
                    : item.text?.trim() || objectName(item, tools);
                return (
                  <button
                    key={identity(item)}
                    type="button"
                    aria-pressed={active}
                    title={name}
                    onFocus={() => preview(items)}
                    onBlur={() => preview([])}
                    onPointerEnter={() => preview(items)}
                    onClick={(e) =>
                      pick(item, e.shiftKey || e.ctrlKey || e.metaKey)
                    }
                  >
                    <span className="order-number">{i + 1}</span>
                    <Icon size={14} />
                    <span className="order-name">{name}</span>
                    {detail && <small>{detail}</small>}
                    {active && <Check size={14} />}
                  </button>
                );
              })}
            </div>
            <p>Alt-click on the canvas to cycle through.</p>
          </>
        )}
        {menu.choices.length <= 1 && (
          <p>
            <Layers size={13} />
            Alt-click to select behind an object.
          </p>
        )}
      </CanvasPopup>
    </>
  );
}
