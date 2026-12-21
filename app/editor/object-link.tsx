import { useState } from 'react';
import { LinkEditor } from '../link-editor';
import { sectionLinkPages, sectionLinkTargets } from '../section-link-targets';
import { revealSection } from '../section-links';
import type { CanvasLayout } from '../canvas-schema';

export type LinkData = Parameters<typeof sectionLinkPages>[0];

// The properties panel may have just been reopened by a canvas selection.
export function focusLinkSettings() {
  requestAnimationFrame(() => {
    const editor = document.querySelector<HTMLElement>('.object-link-settings');
    if (!editor) return;
    for (
      let parent = editor.parentElement;
      parent;
      parent = parent.parentElement
    )
      if (parent instanceof HTMLDetailsElement) parent.open = true;
    editor.scrollIntoView({ block: 'center', inline: 'nearest' });
    editor
      .querySelector<HTMLElement>('button[aria-pressed="true"]')
      ?.focus({ preventScroll: true });
  });
}

/** Same destinations for a layer, a template element, a component or a group. */
export function ObjectLinkEditor({
  data,
  page,
  layout,
  value,
  onChange,
  label,
  disabled,
  optional,
  artboard,
}: {
  data: LinkData;
  page: string;
  layout?: CanvasLayout;
  value?: string;
  onChange: (href: string) => void;
  label?: string;
  disabled?: boolean;
  optional?: boolean;
  artboard?: Document;
}) {
  const [missing, setMissing] = useState(false);
  return (
    <div className="object-link-settings">
      <LinkEditor
        label={label}
        value={value ?? ''}
        disabled={disabled}
        optional={optional}
        pages={sectionLinkPages(data)}
        currentPage={page}
        sections={(href) => {
          const slug = href.slice(1) || 'home';
          return sectionLinkTargets(
            data,
            slug,
            slug === page ? layout : undefined,
          );
        }}
        onShow={(anchor) => {
          const frame = document.querySelector<HTMLIFrameElement>(
            '.nb-frame iframe[title="Website canvas"]',
          );
          const doc = frame?.contentDocument ?? artboard;
          setMissing(!doc || !revealSection(anchor, doc, false));
        }}
        onChange={(href) => {
          setMissing(false);
          onChange(href);
        }}
      />
      {missing && (
        <small role="alert">
          This section is not visible on the current canvas.
        </small>
      )}
    </div>
  );
}
