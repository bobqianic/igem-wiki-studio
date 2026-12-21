import { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignHorizontalJustifyStart,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignHorizontalSpaceBetween,
  AlignVerticalSpaceBetween,
  Group,
  Ungroup,
  X,
  MousePointer2,
  BoxSelect,
} from 'lucide-react';
import {
  itemFor,
  settings,
  type Arrange,
  type Hit,
  type QuickTools,
} from './canvas-selection';
import { ObjectLinkEditor } from '../object-link';

const actions = [
  ['left', 'Align left', AlignHorizontalJustifyStart],
  ['center', 'Align center', AlignHorizontalJustifyCenter],
  ['right', 'Align right', AlignHorizontalJustifyEnd],
  ['top', 'Align top', AlignVerticalJustifyStart],
  ['middle', 'Align middle', AlignVerticalJustifyCenter],
  ['bottom', 'Align bottom', AlignVerticalJustifyEnd],
  ['horizontal', 'Distribute horizontally', AlignHorizontalSpaceBetween],
  ['vertical', 'Distribute vertically', AlignVerticalSpaceBetween],
] as const;
type Props = {
  tools: QuickTools;
  items: Hit[];
  grouped: boolean;
  hasGroups: boolean;
  units: number;
  arrange: (which: Arrange) => void;
  group: (undo: boolean) => void;
  clear: () => void;
};
export function MultiTools({
  tools,
  items,
  grouped,
  hasGroups,
  units,
  arrange,
  group,
  clear,
}: Props) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const report = tools.selectionPanel;
  useLayoutEffect(() => {
    report(<div className="multi-panel" ref={setHost} />);
    return () => report(null);
  }, [report]);
  const count = items.length;
  const label = grouped ? 'Group of ' + count : count + ' selected';
  return (
    <>
      <strong className="multi-count">{label}</strong>
      {!grouped && (
        <button
          className="multi-group"
          title="Group (Ctrl+G)"
          onClick={() => group(false)}
        >
          <Group size={15} />
          Group
        </button>
      )}
      {hasGroups && (
        <button
          className="multi-group"
          title="Ungroup (Ctrl+Shift+G)"
          onClick={() => group(true)}
        >
          <Ungroup size={15} />
          Ungroup
        </button>
      )}
      <button
        aria-label="Clear selection"
        title="Clear selection (Esc)"
        onClick={clear}
      >
        <X size={15} />
      </button>
      <div
        className="multi-arrange"
        role="group"
        aria-label="Align and distribute"
      >
        {actions.map(([id, name, Icon], i) => (
          <button
            type="button"
            key={id}
            title={i >= 6 && units < 3 ? 'Select three or more objects' : name}
            disabled={i >= 6 && units < 3}
            aria-label={name}
            onClick={() => arrange(id)}
          >
            <Icon size={16} />
          </button>
        ))}
      </div>
      {host &&
        createPortal(
          <>
            <h2>
              <BoxSelect size={18} />
              {label}
            </h2>
            <div className="multi-list">
              {items.map((v) => (
                <div key={(v.instance || '') + '/' + v.key}>
                  <MousePointer2 size={13} />
                  <span>
                    {(v.el.getAttribute('alt') || v.el.textContent || '')
                      .trim()
                      .slice(0, 100) ||
                      itemFor(tools, v.key)?.label ||
                      'Object'}
                  </span>
                </div>
              ))}
            </div>
            {grouped && (
              <div className="multi-link">
                <ObjectLinkEditor
                  key={settings(items[0], tools).part?.groupId}
                  data={tools.linkData}
                  page={tools.page}
                  label="Group link"
                  value={settings(items[0], tools).part?.groupLink}
                  onChange={(groupLink) =>
                    tools.batch(
                      items.map((item) => ({
                        target: item.key,
                        instance: item.instance,
                        patch: { groupLink },
                      })),
                    )
                  }
                />
              </div>
            )}
            <h3>Align {grouped ? 'members' : 'selection'}</h3>
            <div className="multi-align">
              {actions.slice(0, 6).map(([id, name, Icon]) => (
                <button
                  type="button"
                  key={id}
                  title={name}
                  onClick={() => arrange(id)}
                >
                  <Icon size={16} />
                  {name.slice(6)}
                </button>
              ))}
            </div>
            <h3>Distribute evenly</h3>
            <div className="multi-spacing">
              {actions.slice(6).map(([id, name, Icon]) => (
                <button
                  type="button"
                  key={id}
                  disabled={units < 3}
                  onClick={() => arrange(id)}
                >
                  <Icon size={16} />
                  {name.slice(11)}
                </button>
              ))}
            </div>
            <p>
              {units < 3
                ? 'Select at least three objects to distribute them.'
                : 'The first and last objects stay in place. Gaps between them become equal.'}
            </p>
            <p>
              {grouped
                ? 'Ungroup with Ctrl+Shift+G to edit objects separately.'
                : 'Hold Shift or Ctrl and click to change the selection. Press Ctrl+G to group it.'}
            </p>
          </>,
          host,
        )}
    </>
  );
}
