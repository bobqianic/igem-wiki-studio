'use client';
import { pageBuiltins, PageRenderer } from './renderer/page-renderer';
import {
  createContext,
  useContext,
  useMemo,
  lazy,
  Suspense,
  type ReactNode,
} from 'react';
import { parseSavedLayout } from './document/schema';
import { EditorLoading } from './editor-loading';
const StudioWorkspace = lazy(() => import('./editor/brief/studio'));
const StudioEditor = lazy(() =>
  import('./studio-editor').then((m) => ({ default: m.StudioEditor })),
);
import type { Blocks } from './content';
import type { LivePeer, LiveSelection } from './live-sync';
export type CanvasContextValue = {
  data: Blocks;
  projectId?: string;
  userId?: string;
  switchProject?: (id: string) => void;
  openWorkspace?: () => void;
  publication?: boolean;
  editing: boolean;
  busy: boolean;
  locked: boolean;
  onDesignSaved?: (value: string, version: number) => void;
  beginText?: (id: string) => void;
  save: (
    id: string,
    value: string,
    version: number,
    options?: { quiet?: boolean },
  ) => Promise<boolean>;
  dirty: (value: boolean) => void;
  exit?: () => void;
  navigate?: (page: string, resolved?: boolean) => void;
  resolveText?: (save: boolean) => Promise<boolean>;
  createPage?: (title: string, slug: string, source?: string, menuTarget?: string) => Promise<void>;
  deletePage?: (slug: string) => Promise<void>;
  restorePage?: (slug: string) => Promise<void>;
  people?: { id: string; name: string }[];
  peers?: LivePeer[];
  discussionVersion?: number;
  live?: boolean;
  liveCanvas?: import('./live-canvas').LiveCanvas;
  setSelection?: (page: string, selection: LiveSelection) => void;
  error?: string;
};
export const CanvasContext = createContext<CanvasContextValue | null>(null);
export function PageCanvas({
  page,
  children,
}: {
  page: string;
  children: ReactNode;
}) {
  const ctx = useContext(CanvasContext)!;
  const builtins = pageBuiltins(children);
  // Defaults must arrive from the server. Missing data may be a failed load,
  // not a new page, and must never become an editable empty replacement.
  const row = ctx.data['layout:' + page];
  const savedValue = row?.value;
  const layout = useMemo(() => parseSavedLayout(savedValue), [savedValue]);
  // A rejected saved layout is not an empty page. Mounting StudioEditor with
  // emptyLayout would let its next autosave replace the original content and
  // propagate empty header/footer styles to other pages.
  if (!row || !layout)
    return (
      <div className="canvas-shell" role="alert" style={{ padding: 32 }}>
        <h2>
          {row
            ? 'Saved page layout could not be loaded'
            : 'Page layout was not received'}
        </h2>
        <p>
          Editing is paused to protect this page.{' '}
          {row
            ? 'The saved layout has been kept unchanged. You can download it for recovery.'
            : 'The server must provide this page’s layout before editing can begin. No replacement has been created.'}
        </p>
        {row && (
          <a
            href={
              'data:application/json;charset=utf-8,' +
              encodeURIComponent(row.value)
            }
            download={`${page}-saved-layout.json`}
          >
            Download saved layout
          </a>
        )}
      </div>
    );
  if (
    ctx.editing &&
    ctx.projectId &&
    ctx.data['site:template']?.value &&
    typeof window !== 'undefined' &&
    !(window as Window & { __studioSourceBuild?: boolean }).__studioSourceBuild
  ) {
    const params = new URLSearchParams(location.search);
    if (params.get('studio') === '1')
      return (
        <Suspense fallback={<EditorLoading />}>
          <StudioWorkspace
            key={ctx.projectId}
            ctx={ctx}
            page={page}
            layout={layout}
            version={row.version}
            builtins={builtins}
          />
        </Suspense>
      );
  }
  if (ctx.editing)
    return (
      <Suspense fallback={<EditorLoading />}>
        <StudioEditor
          key={page}
          page={page}
          ctx={ctx}
          layout={layout}
          version={row.version}
          builtins={builtins}
        />
      </Suspense>
    );
  return (
    <div className="canvas-shell">
      <PageRenderer
        key={page}
        data={ctx.data}
        layout={layout}
        page={page}
        builtins={builtins}
        publication={ctx.publication}
      />
    </div>
  );
}
