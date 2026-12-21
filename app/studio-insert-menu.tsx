'use client';
import { LibraryButton } from './media-library';
import { useState } from 'react';
import { useInsertDrag } from './editor/insert-drag';
import {
  Plus,
  Type,
  Image,
  MousePointer2,
  Frame,
  Shapes,
  Video,
  AudioLines,
  FileText,
  Box,
  Code2,
  ChevronDown,
  ListCollapse,
  Sigma,
  BookOpen,
} from 'lucide-react';
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverTitle,
} from '@/components/ui/popover';
import type { StudioController } from './editor/use-studio-controller';
import { nodeLocked, type BlockKind } from './canvas-schema';

const items = [
  ['text', 'Text', Type],
  ['image', 'Image', Image],
  ['button', 'Button', MousePointer2],
  ['shape', 'Shape', Shapes],
  ['section', 'Frame', Frame],
  ['accordion', 'Collapsible', ListCollapse],
  ['video', 'Video', Video],
  ['audio', 'Audio', AudioLines],
  ['pdf', 'PDF', FileText],
  ['model', '3D model', Box],
  ['equation', 'LaTeX equation', Sigma],
  ['references', 'References', BookOpen],
  ['embed', 'Embed', Code2],
  ['html', 'Custom HTML', Code2],
] as const;
export function StudioInsertMenu({
  controller,
  expand,
  container,
  locked,
  inside,
  onInside,
  disabled,
  onInsert,
  compact = false,
}: {
  controller: StudioController;
  expand?: boolean;
  container?: string;
  locked: boolean;
  inside: boolean;
  onInside: (inside: boolean) => void;
  disabled: boolean;
  onInsert: (kind: BlockKind, inside: boolean) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const drag = useInsertDrag(
    controller,
    () => setOpen(false),
    (kind, target) => {
      controller.actions.add(kind, !!target.layerId, target);
      if (expand && window.innerWidth >= 720)
        controller.workspace.inspectorPanel.current?.expand();
    },
  );
  const nested = Boolean(container && (compact || (inside && !locked)));
  return (
    <div
      className={
        'studio-insert-launcher' + (compact ? ' studio-insert-compact' : '')
      }
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          className="studio-insert-button"
          disabled={disabled || (compact && locked)}
          aria-label={compact ? `Add element to ${container}` : undefined}
          title={compact ? `Add element to ${container}` : undefined}
        >
          <Plus size={17} />
          {!compact && (
            <>
              <span>Insert element</span>
              <ChevronDown size={14} />
            </>
          )}
        </PopoverTrigger>
        <PopoverContent
          className="studio-insert-popover"
          data-dragging={!!drag.overlay}
          align="start"
          sideOffset={8}
        >
          <PopoverTitle>
            Insert element <span>Drag or click</span>
          </PopoverTitle>
          {!compact && (
            <fieldset
              className="studio-insert-destination"
              aria-label="Insert destination"
            >
              <button
                type="button"
                aria-pressed={!nested}
                onClick={() => onInside(false)}
              >
                On page
              </button>
              <button
                type="button"
                aria-pressed={nested}
                disabled={!container || locked}
                onClick={() => onInside(true)}
              >
                In section
              </button>
            </fieldset>
          )}
          {nested && <p title={container}>Inside {container}</p>}
          <div className="studio-insert-grid">
            {items.map(([kind, label, Icon]) => (
              <button
                type="button"
                key={kind}
                data-kind={kind}
                disabled={disabled || (nested && locked)}
                onPointerDown={(e) => drag.start(e, kind, label)}
                onClick={(e) => {
                  if (e.detail && drag.suppress.current) return;
                  onInsert(kind, nested);
                  setOpen(false);
                }}
              >
                <Icon size={17} strokeWidth={1.6} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      {!compact && (
        <LibraryButton
          disabled={disabled}
          label="Media"
          drag={drag}
          onUse={(asset, target) => {
            controller.actions.add(asset.kind, target ? !!target.layerId : nested, target, asset);
            if (expand && window.innerWidth >= 720)
              controller.workspace.inspectorPanel.current?.expand();
          }}
        />
      )}
      {drag.overlay}
    </div>
  );
}

// All full-size launchers share the current destination and insertion action.
export function InsertElement({
  controller,
  disabled,
  expand,
}: {
  controller: StudioController;
  disabled?: boolean;
  expand?: boolean;
}) {
  const { insertContainer, insertItem, insertInside, setInsertInside } =
    controller.layers;
  return (
    <StudioInsertMenu
      controller={controller}
      expand={expand}
      container={
        insertContainer
          ? insertItem?.title ||
            insertContainer.name ||
            insertContainer.title ||
            'section'
          : undefined
      }
      locked={Boolean(
        insertContainer &&
        nodeLocked(controller.document.current, insertContainer.id),
      )}
      inside={insertInside}
      onInside={setInsertInside}
      disabled={controller.document.disabled || !!disabled}
      onInsert={(kind, inside) => {
        controller.actions.add(kind, inside);
        if (expand && window.innerWidth >= 720)
          controller.workspace.inspectorPanel.current?.expand();
      }}
    />
  );
}
