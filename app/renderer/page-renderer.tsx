import {
  Children,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
  type ComponentProps,
} from 'react';
import { CanvasSurface, type Builtin } from '../canvas-surface';
import type { Blocks } from '../content';
import { copiedPage } from '../custom-pages';
import { templateFor } from '../templates';

function flatten(children: ReactNode): ReactElement[] {
  return Children.toArray(children).flatMap((child) =>
    !isValidElement(child)
      ? []
      : child.type === Fragment
        ? flatten((child.props as { children: ReactNode }).children)
        : [child],
  );
}

export function pageBuiltins(children: ReactNode): Builtin[] {
  return flatten(children).map((node, i) => ({
    id: (node.props as { id?: string }).id || 'template-' + i,
    node,
    ...(
      node.props as {
        'data-builtin-info'?: Pick<
          Builtin,
          'defaults' | 'sponsorGrid' | 'sponsorSlot' | 'linkPath'
        >;
      }
    )['data-builtin-info'],
    region: (node.props as { 'data-region'?: string })['data-region'],
    label:
      (node.props as { 'data-label'?: string })['data-label'] ||
      ((node.props as { className?: string }).className || 'Section ' + (i + 1))
        .split(' ')[0]
        .replaceAll('-', ' '),
  }));
}

type RenderProps = Omit<
  ComponentProps<typeof CanvasSurface>,
  'sourcePage' | 'templateId' | 'appearanceId' | 'page'
> & {
  data: Blocks;
  page: string;
};

// Both Studio and read-only rendering use the same template and copy resolution.
// Interaction callbacks are supplied only by the editing surface.
export function PageRenderer({ data, page, ...props }: RenderProps) {
  return (
    <CanvasSurface
      {...props}
      websiteData={data}
      page={page}
      designValue={data['site:design']?.value}
      sourcePage={copiedPage(data, page)?.sourcePage}
      templateId={templateFor(data)?.id}
      appearanceId={data['site:appearance']?.value}
    />
  );
}
