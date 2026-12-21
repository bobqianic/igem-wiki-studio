import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import './workspace.css';
import { StudioTutorial } from '../../studio-tutorial';
import { StudioAppearance } from '../../studio-appearance';
import { PracticeGuide } from '../../practice-guide';
import { courseFor, type Lesson } from '../../practice-progress';
import { SimulationButton } from '../../practice-simulation';
import { practiceId } from '../../project-api';
import { revealSection } from '../../section-links';
import { DirectQueue, type DirectProposal } from './direct-queue';
import { ReviewConflicts } from '../conflict-review';
import type { Choices } from '../../document/merge-review';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Check,
  CloudCheck,
  CloudOff,
  LoaderCircle,
  Plug,
  Eye,
  MessageSquarePlus,
  MessageSquareText,
  MousePointer2,
  PanelRight,
  PenLine,
  Pencil,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { lazy, Suspense, type ComponentProps } from 'react';
import { createDraftSync, DraftContext, type DraftSync } from '../draft-sync';
import { draftScope, useDraftBackup } from '../draft-backup';
import { DesignSession, type DesignTools } from '../designer/designer';
import { Globe2 } from 'lucide-react';
import { ExportPanel } from '../../export-panel';
const WebsitePanel = lazy(() => import('../../website-panel'));
import { AiLinkDialog } from '../../ai-link-dialog';
import type { LayoutStatus, CanvasRequest } from '../../studio-editor';
const Arrange = lazy(() =>
  import('../../studio-editor').then((m) => ({ default: m.StudioEditor })),
);
import { pageCatalog } from '../../custom-pages';
import { Pins, pageNote, captureSelection } from './pins';
import { PagePicker, ScreenPicker } from '../pickers';
import { ActiveEditors, editorsFor, type Visit } from './presence';
import { Audience, Discussion, useDiscussion } from './discussion';
import type { Records } from '../draft-schema';
import { McpConnections } from './share';
import { ProposalActions } from './team-review';
import { api, type Review, type Link, type Note, type Notebook } from './api';

import { WebsiteReview } from './website-review';
type WorkspaceProps = Omit<ComponentProps<typeof Arrange>, 'dock'>;
type Tool = 'brief' | 'design';
const noNotes: Note[] = [];
export default function StudioWorkspace(props: WorkspaceProps) {
  const scope = draftScope(props.ctx);
  const sync = useMemo(() => createDraftSync(scope), [scope]);
  const [ready, setReady] = useState<DraftSync>();
  useEffect(() => {
    let cancelled = false;
    void sync
      .start(() => cancelled)
      .then(() => {
        if (!cancelled) setReady(sync);
      });
    return () => {
      cancelled = true;
      sync.stop();
    };
  }, [sync]);
  if (ready !== sync) return <output>Checking for drafts...</output>;
  return (
    <DraftContext.Provider value={sync}>
      <Workspace {...props} sync={sync} />
    </DraftContext.Provider>
  );
}
function Workspace({ sync, ...props }: WorkspaceProps & { sync: DraftSync }) {
  const { ctx, page } = props;
  const practice = ctx.projectId === practiceId;
  const [course] = useState(() =>
    practice ? courseFor(new URLSearchParams(location.search)) : 'basics',
  );
  const [completed, setCompleted] = useState<Partial<Record<Lesson, boolean>>>(
    {},
  );
  const record = useCallback(
    (task: Lesson) =>
      setCompleted((prev) => (prev[task] ? prev : { ...prev, [task]: true })),
    [],
  );
  const syncStatus = useSyncExternalStore(sync.subscribe, sync.snapshot);
  const recovery = useMemo(
    () => ({
      design: sync.open('design'),
      request: sync.open('request'),
      reply: sync.open('reply'),
      layout: sync.open('layout').initial,
      fields: sync.open('fields').initial,
    }),
    [sync],
  );
  const resumeRecord =
    recovery.request.initial ||
    recovery.reply.initial ||
    recovery.layout ||
    recovery.fields ||
    recovery.design.initial;
  const [tool, activate] = useState<Tool>(() => {
    const params = new URLSearchParams(location.search);
    if (params.has('manual') || params.has('design')) return 'design';
    if (recovery.request.initial || recovery.reply.initial) return 'brief';
    if (recovery.layout || recovery.fields) return 'design';
    return recovery.design.initial?.mode ?? 'brief';
  });
  const designing = tool === 'design';
  const [spatial, arrange] = useState(() =>
    new URLSearchParams(location.search).has('manual'),
  );
  const equationAction = useRef<
    ((id: string, anchor: import('../canvas-equation').Anchor) => void) | null
  >(null);
  const cropAction = useRef<((image: HTMLImageElement) => void) | null>(null);
  const [request, pick] = useState<CanvasRequest>();
  const [layoutState, report] = useState<LayoutStatus>({ blocked: false });
  const [permissions, access] = useState(false);
  const [websiteTab, openWebsite] = useState<
    'Site' | 'Sections' | 'Header' | 'Footer' | 'Contact' | 'Collections'
  >();
  const [width, device] = useState(0);
  const pendingFragment = useRef<{ page: string; hash: string } | null>(null);
  const [preview, view] = useState(false),
    [panel, toggle] = useState(
      () =>
        !!resumeRecord ||
        window.innerWidth > 760 ||
        (!practice && tool === 'design'),
    );
  const [book, load] = useState<Notebook>(),
    [draft, edit] = useState<Note | undefined>(recovery.request.initial?.note),
    [selected, select] = useState('');
  const [visit, follow] = useState<Visit>();
  const [reply, respond] = useState<Records['reply'] | undefined>(
    recovery.reply.initial,
  );
  const replyBackup = useDraftBackup(
    recovery.reply,
    true,
    reply?.body ? reply : undefined,
  );
  const [jump, focus] = useState<{ note: Note }>(),
    [done, filter] = useState(false),
    [busy, working] = useState('');
  const [website, showWebsite] = useState<Link>();
  const [direct, setDirect] = useState<DirectProposal[]>([]);
  const [hasPageLink, setHasPageLink] = useState(false);
  const [resumeId, setResumeId] = useState('');
  const [reviewId, setReviewId] = useState('');
  const [links, list] = useState<Link[]>([]),
    [share, sharing] = useState(
      () => !practice && new URLSearchParams(location.search).has('connect'),
    );
  const [review, setReview] = useState<Review>(),
    [original, compare] = useState(false);
  const [error, fail] = useState(''),
    [status, notify] = useState(resumeRecord ? 'Draft restored' : '');
  const noteInput = useRef<HTMLTextAreaElement>(null),
    activeCard = useRef<HTMLElement>(null);
  const pages = useMemo(
    () => [{ slug: 'home', title: 'Home' }, ...pageCatalog(ctx.data)],
    [ctx.data],
  );
  const title = (slug: string) =>
    pages.find((p) => p.slug === slug)?.title || slug;
  const notes = book?.notes || [];
  const discussion = useDiscussion(ctx, notes, book?.version);
  const allNotes = discussion.notes;
  const allOpen = allNotes.filter((n) => !n.done);
  const active = draft || allNotes.find((n) => n.id === selected);
  const resumeReply = useRef(recovery.reply.initial);
  useEffect(() => {
    const saved = resumeReply.current;
    if (!book || !saved || !discussion.threads) return;
    resumeReply.current = undefined;
    const target = allNotes.find(
      (n) => discussion.byId.get(n.id)?.id === saved.thread,
    );
    if (target && !draft) {
      filter(target.done);
      select(target.id);
      focus({ note: target });
    }
  }, [book, discussion.threads, discussion.byId, allNotes, draft]);
  const editing = draft && notes.some((n) => n.id === draft.id);
  const pendingNote = useMemo(
    () =>
      draft && (draft.body.length || editing)
        ? {
            page: draft.page,
            note: draft,
            original: book?.notes.find((n) => n.id === draft.id),
          }
        : undefined,
    [draft, editing, book],
  );
  const noteBackup = useDraftBackup(recovery.request, !!book, pendingNote);
  const refresh = useCallback(async () => {
    const data = await api<{ links: Link[]; proposals?: DirectProposal[] }>(
      'mcp-links',
    );
    setDirect(data.proposals ?? []);
    setHasPageLink(
      data.links.some(
        (l) =>
          l.mine &&
          l.page &&
          !l.disconnected &&
          (l.mode === 'standard' || l.mode === 'developer'),
      ),
    );
    list(
      data.links
        .filter((l) => l.mine && !l.page)
        .sort((a, b) => Number(!!b.brief) - Number(!!a.brief)),
    );
  }, []);
  const resume = useRef(true);
  useEffect(() => {
    if (!resume.current) return;
    resume.current = false;
    const target = resumeRecord?.page;
    if (
      target &&
      target !== page &&
      page === 'home' &&
      pages.some((p) => p.slug === target)
    )
      ctx.navigate?.(target);
  }, [resumeRecord, ctx, page, pages]);
  const restoredNote = useRef(recovery.request.initial);
  const read = async () => {
    const book = await api<Notebook>('brief');
    load(book);
    const previous = restoredNote.current;
    if (!previous) return;
    restoredNote.current = undefined;
    const stored = book.notes.find((n) => n.id === previous.note.id);
    if (
      stored &&
      stored.body === previous.note.body &&
      !!stored.team === !!previous.note.team
    ) {
      edit(undefined);
      select(stored.id);
    } else if (
      (stored || previous.original) &&
      JSON.stringify(previous.original) !== JSON.stringify(stored)
    ) {
      // Keep the current request intact when another tab already edited it.
      edit({ ...previous.note, id: crypto.randomUUID(), done: false });
      notify(
        'The request changed elsewhere. Restored your text as a new request.',
      );
    }
  };
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    void Promise.resolve()
      .then(read)
      .catch((e) => fail(e.message));
    void Promise.resolve()
      .then(refresh)
      .catch(() => {});
    return () => {
      document.body.style.overflow = overflow;
    };
  }, [refresh]);
  useEffect(() => {
    if (!share && !links.length && !direct.length && !hasPageLink) return;
    const id = setInterval(() => {
      if (!document.hidden) refresh().catch(() => {});
    }, 3500);
    return () => clearInterval(id);
  }, [share, links.length, direct.length, hasPageLink, refresh]);
  useEffect(() => {
    if (!status) return;
    const id = setTimeout(() => notify(''), 4000);
    return () => clearTimeout(id);
  }, [status]);
  useEffect(() => {
    if (draft?.id) noteInput.current?.focus();
    else activeCard.current?.scrollIntoView({ block: 'nearest' });
  }, [draft?.id, selected, panel]);
  useEffect(() => {
    if (!busy && (!pendingNote || noteBackup === 'saved')) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pendingNote, noteBackup, busy]);
  const run = async (label: string, action: () => Promise<void>) => {
    if (busy) return;
    working(label);
    fail('');
    notify('');
    try {
      await action();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      working('');
    }
  };
  function changePage(slug: string) {
    if (!pages.some((p) => p.slug === slug)) {
      fail('This page is no longer in the project.');
      return;
    }
    if (slug !== page) ctx.navigate?.(slug);
    select('');
    focus(undefined);
  }
  function openNote(n: Note) {
    if (draft || busy) {
      noteInput.current?.focus();
      return;
    }
    activate('brief');
    changePage(n.page);
    if (n.viewport[0] && window.innerWidth > 760)
      device(n.viewport[0] <= 430 ? 390 : n.viewport[0] === 820 ? 820 : 0);
    filter(n.done);
    select(n.id);
    focus({ note: n });
    toggle(true);
    view(false);
  }
  function save(next: Note[], keep = '') {
    void run('Saving…', async () => {
      const updated = await api<Notebook>('brief', {
        action: 'save',
        version: book!.version,
        notes: next,
      });
      load(updated);
      edit(undefined);
      select(keep);
      focus(undefined);
      if (window.innerWidth <= 760 && draft) toggle(false);
    });
  }
  function startReview(next: Review) {
    setReview(next);
    compare(false);
    view(false);
    toggle(true);
    select('');
    focus(undefined);
  }
  const openProposal = async (id: string, choices?: Choices) => {
    const item = await api<
      Pick<
        Review,
        'design' | 'version' | 'overlaps' | 'comparison' | 'conflicts'
      >
    >('mcp-links', {
      action: 'template-draft',
      recover: true,
      choices,
      comparison: choices ? review?.comparison : undefined,
      id,
    });
    if (item.version !== (ctx.data['site:design']?.version || 0))
      throw Error('Design changed. Reload before reviewing.');
    const { overlaps, comparison, conflicts, ...proposal } = item;
    const result = await api<Review>('template-design', {
      action: 'preview',
      ...proposal,
    });
    setReviewId(id);
    startReview({
      ...result,
      design: item.design,
      conflicts,
      overlaps,
      comparison,
    });
  };
  const reviewLink = (link: Link) =>
    run('Opening draft…', () => openProposal(link.id));
  const apply = () =>
    run('Applying…', async () => {
      const saved = await api<Review>('template-design', {
        action: 'apply',
        version: review!.version,
        token: review!.token,
      });
      ctx.onDesignSaved?.(JSON.stringify(saved.design), saved.version);
      setReview(undefined);
      notify('Draft applied. Mark completed requests done.');
      await refresh();
    });
  const readonly = (!designing && !!draft) || !!busy;
  const arranging = designing && spatial && !preview;
  const lockedLayout =
    designing && (layoutState.blocked || ctx.locked || ctx.busy);
  function display(tools: DesignTools) {
    const selection = tools.selected;
    const backups = [
      tools.backup,
      noteBackup,
      replyBackup,
      layoutState.backup,
      layoutState.fieldBackup,
    ];
    const deviceConflict = syncStatus === 'conflict';
    const localOnly = syncStatus === 'local' || syncStatus === 'offline';
    const failed =
      syncStatus === 'unsafe' ||
      backups.includes('unavailable') ||
      backups.includes('conflict');
    const hasDraft =
      syncStatus !== 'ready' ||
      tools.dirty ||
      !!pendingNote ||
      !!reply?.body ||
      !!tools.backup ||
      !!layoutState.layout ||
      !!layoutState.fieldBackup;
    const saving =
      syncStatus === 'saving' ||
      tools.saving ||
      (tools.dirty &&
        (!tools.backup || (tools.automatic && !!tools.saveDesign))) ||
      (!!pendingNote && !noteBackup) ||
      (!!reply?.body && !replyBackup) ||
      (!!layoutState.layout && !layoutState.backup);
    const draftLabel = failed
      ? 'Draft not saved'
      : deviceConflict
        ? 'Draft conflict'
        : localOnly
          ? syncStatus === 'offline'
            ? 'Server unavailable'
            : 'Saved locally'
          : saving
            ? 'Saving\u2026'
            : 'Draft saved';
    const draftHint = failed
      ? backups.includes('conflict')
        ? 'Another tab changed this draft. Save your changes before closing.'
        : 'Check your edits and browser storage before closing.'
      : deviceConflict
        ? 'Another device changed your draft. Download your changes or load the server draft.'
        : localOnly
          ? 'Keep this browser data until the server confirms your draft. Reopen the project to check for server changes.'
          : saving
            ? 'Saving your draft to the server...'
            : tools.canvas.sending
              ? 'Teammates can see this edit. Finish typing to save it to the site.'
              : tools.automatic && tools.dirty
                ? 'Draft saved on the server. Finish your edit to sync the site.'
                : 'Saved privately on the server. Continue on any device with the same account.';
    const DraftIcon =
      failed || deviceConflict || localOnly
        ? CloudOff
        : saving
          ? LoaderCircle
          : CloudCheck;
    const openReview = (link: Link) => {
      if (tools.dirty) {
        sharing(false);
        notify(
          'Finish the current edit and wait for it to save before reviewing an AI proposal.',
        );
      } else if (link.website) showWebsite(link);
      else void reviewLink(link);
    };
    function designTarget(target: string) {
      if (target === '!ai') {
        activate('brief');
        sharing(true);
        return;
      }
      arrange(false);
      pick({ kind: 'element', key: target });
      if (target.startsWith('@')) {
        const [placement, block] = target.slice(1).split('/');
        tools.select('', placement, block);
      } else if (target) tools.select(target);
      else tools.resetSelection();
      activate('design');
      toggle(true);
      view(false);
    }
    function switchTool(next: Tool) {
      notify('');
      if (lockedLayout && !layoutState.savingLayout) {
        toggle(true);
        notify('Save or finish your layout change first.');
        return;
      }
      if (busy || tools.busy) return;
      if (next === 'brief' && tools.reviewing) tools.leaveReview();
      const pinned = active?.page === page ? active : undefined;
      const key = pinned?.instance
        ? '@' + pinned.instance + '/' + pinned.block
        : pinned?.element || '';
      if (draft && !pendingNote) edit(undefined);
      if (next === 'design' && arranging) {
        arrange(false);
        pick({ kind: 'return', key: '' });
      }
      if (next === 'design' && tool === 'brief') {
        if (!layoutState.layout && !layoutState.fieldBackup)
          report({ blocked: false });
        if (!layoutState.fieldBackup || key) designTarget(key);
      }
      if (next === 'brief' && designing && pendingNote) {
        focus({ note: pendingNote.note });
      } else if (
        next === 'brief' &&
        designing &&
        selection &&
        !layoutState.sidebar
      ) {
        const match = notes.find(
          (n) =>
            !n.done &&
            n.page === page &&
            (n.element === selection || n.instance === selection),
        );
        select(match?.id || '');
        focus(match ? { note: match } : undefined);
        filter(false);
        if (!match && !preview)
          edit(captureSelection(page, ctx.data['site:design']?.version || 0));
      }
      if (next === 'brief' && designing && !selection && active)
        focus({ note: active });
      activate(next);
      view(false);
      toggle(true);
    }
    const canLeave = !busy && (!draft || (!editing && !draft.body.trim()));
    function browse(slug: string, hash?: string) {
      if (!pages.some((p) => p.slug === slug)) return;
      if (slug !== page) {
        // Switching pages mounts a fresh preview iframe. Reveal the section
        // after that document renders, not only in the outgoing iframe.
        pendingFragment.current = hash ? { page: slug, hash } : null;
        pick(undefined);
        report({ blocked: false });
        tools.switchPage(slug);
      }
    }

    const connectionLabel = links.some((l) => !l.disconnected)
      ? 'MCP connections'
      : links.length
        ? 'Reconnect MCP'
        : 'Connect AI via MCP';
    return createPortal(
      <div
        className="nb-studio"
        data-practice={practice || undefined}
        data-panel={panel && !arranging && !preview}
        data-tool={tool}
        data-cursors={tools.canvas.showCursors}
        data-preview={preview}
      >
        {practice && (
          <PracticeGuide
            course={course}
            completed={completed}
            data={ctx.data}
            account={ctx.userId!}
            page={page}
            home={
              (page === 'home' &&
                layoutState.page === 'home' &&
                layoutState.layout) ||
              ctx.data['layout:home'].value
            }
            layout={
              (layoutState.page === page && layoutState.layout) ||
              ctx.data['layout:' + page].value
            }
            design={tools.quick?.draft ?? tools.canvas.design}
            preview={preview}
            editing={designing && !preview}
            panel={panel}
            width={width}
            note={notes.some((n) => !!n.body.trim())}
            writing={!!draft}
            hasText={!!draft?.body.trim()}
          />
        )}
        <header className="nb-bar">
          <div className="nb-tools">
            <button
              className="nb-icon"
              onClick={() => location.assign('/workspace')}
              aria-label="All projects"
              title="All projects"
            >
              <ArrowLeft />
            </button>
            <span className="nb-divider" />
            <button
              className="nb-move"
              aria-label="Site settings"
              title="Site settings and sections"
              disabled={
                !!draft ||
                !!review ||
                !!busy ||
                tools.busy ||
                !!layoutState.layout
              }
              onClick={() => openWebsite('Site')}
            >
              <Globe2 />
              <span>Site</span>
            </button>
            <PagePicker
              pages={pages}
              page={page}
              notes={allOpen}
              disabled={
                readonly ||
                !!pendingNote ||
                tools.busy ||
                lockedLayout ||
                !!layoutState.layout
              }
              onChange={browse}
            />
            {!preview && (
              <ActiveEditors
                peers={ctx.peers}
                canvas={tools.canvas}
                title={title}
                disabled={
                  !!draft ||
                  !!review ||
                  lockedLayout ||
                  !!busy ||
                  tools.busy ||
                  !!layoutState.layout
                }
                visit={(peer) => {
                  if (peer.page !== page) browse(peer.page);
                  if (arranging) arrange(false);
                  select('');
                  focus(undefined);
                  follow({ peer });
                }}
              />
            )}
            {hasDraft && (
              <output
                className="nb-draft"
                data-error={failed || deviceConflict || localOnly}
                title={draftHint}
                aria-label={draftLabel}
              >
                <DraftIcon size={16} aria-hidden="true" />
                <span>{draftLabel}</span>
              </output>
            )}
          </div>
          <div className="nb-switch" aria-label="Workspace tools">
            {!review && (
              <button
                aria-label="Edit"
                title="Edit the selected element"
                aria-pressed={designing && !preview}
                disabled={!!busy || tools.busy}
                onClick={() => switchTool('design')}
              >
                <PenLine />
                <span>Edit</span>
              </button>
            )}
            <button
              aria-label={review ? 'Review' : 'Annotate'}
              title="Annotate the page"
              aria-pressed={tool === 'brief' && !preview}
              disabled={!!busy || tools.busy}
              onClick={() => switchTool('brief')}
            >
              <MessageSquarePlus />
              <span>
                {review ? 'Review' : 'Annotate'}
                {allOpen.length ? ' · ' + allOpen.length : ''}
              </span>
            </button>
            <button
              aria-label="Preview"
              title="Interact with the page"
              aria-pressed={preview}
              disabled={
                readonly ||
                !!pendingNote ||
                tools.busy ||
                lockedLayout ||
                !!layoutState.layout
              }
              onClick={() => {
                view(!preview);
              }}
            >
              <Eye />
              <span>Preview</span>
            </button>
          </div>
          <div className="nb-tools">
            {!preview && (
              <DirectQueue
                entries={direct}
                refresh={refresh}
                blocked={
                  !!busy ||
                  tools.busy ||
                  !!review ||
                  !!ctx.locked ||
                  !!layoutState.layout ||
                  tools.dirty
                }
              />
            )}
            {!practice && (
              <StudioTutorial
                surface="editor"
                account={ctx.userId}
                ready={
                  !share && !permissions && !review && !website && !websiteTab
                }
                showEdit={
                  !draft &&
                  !reply &&
                  !lockedLayout &&
                  !busy &&
                  !tools.busy &&
                  !review &&
                  !tools.reviewing
                    ? () => switchTool('design')
                    : undefined
                }
              />
            )}
            <StudioAppearance
              account={ctx.userId}
              lessonAccount={practice && course !== 'basics'}
            />
            <ScreenPicker width={width} onChange={device} />
            {!preview && (
              <button
                className="nb-icon"
                aria-label="Toggle panel"
                title="Toggle panel"
                aria-pressed={panel}
                disabled={!!draft}
                onClick={() => toggle(!panel)}
              >
                <PanelRight />
              </button>
            )}
            {course === 'publish' && (
              <SimulationButton
                kind="publish"
                account={ctx.userId!}
                record={record}
              />
            )}
            {!practice && (
              <ExportPanel
                toolbar
                disabled={
                  !!draft ||
                  !!review ||
                  !!busy ||
                  tools.busy ||
                  !!layoutState.layout
                }
              />
            )}
          </div>
        </header>
        {deviceConflict && (
          <div className="nb-sync-conflict" role="alert">
            <span>
              Your draft changed elsewhere. Sync is paused for those edits.
            </span>
            <button onClick={sync.download}>Download my edits</button>
            <button onClick={sync.reload}>Load server draft</button>
          </div>
        )}
        {(designing || !!layoutState.layout || !!layoutState.fieldBackup) && (
          <Suspense
            fallback={<output className="nb-opening">Opening editor…</output>}
          >
            <Arrange
              key={page}
              {...props}
              dock={{
                cropAction,
                equationAction,
                tools,
                request,
                spatial: arranging,
                preview: !designing || preview,
                showCanvas: () => arrange(false),
                width,
                panel,
                status: report,
                inspect: designTarget,
                hide: () => toggle(false),
              }}
            />
          </Suspense>
        )}
        <div className="nb-space" hidden={arranging}>
          <Pins
            quick={
              designing && !arranging && !preview && !lockedLayout && !review
                ? tools.quick && {
                    ...tools.quick,
                    openEquation: (id, anchor) =>
                      equationAction.current?.(id, anchor),
                    cropImage: (image) => cropAction.current?.(image),
                  }
                : undefined
            }
            key={page}
            ctx={ctx}
            page={page}
            preview={preview}
            width={width}
            design={
              review
                ? original
                  ? undefined
                  : review.design
                : tools.canvas.design
            }
            layout={layoutState.page === page ? layoutState.layout : undefined}
            selection={
              designing ? (layoutState.sidebar ? '' : selection) : undefined
            }
            onSidebar={
              designing && !tools.reviewing
                ? (key) => {
                    toggle(true);
                    pick({ kind: 'sidebar', key });
                  }
                : undefined
            }
            notes={tool === 'brief' ? allNotes : noNotes}
            selectedBlock={tools.selectedBlock}
            visit={visit}
            arranging={arranging}
            jump={tool === 'brief' ? jump : undefined}
            active={tool === 'brief' ? active : undefined}
            onWebsite={
              designing &&
              !tools.reviewing &&
              !tools.busy &&
              !layoutState.layout
                ? openWebsite
                : undefined
            }
            onNavigate={browse}
            onPreviewRendered={(doc) => {
              const target = pendingFragment.current;
              if (!target) return;
              pendingFragment.current = null;
              if (target.page === page)
                doc.defaultView?.requestAnimationFrame(() =>
                  revealSection(target.hash, doc),
                );
            }}
            onMissing={() =>
              fail(
                'This target is hidden or missing. Check the page and update your request.',
              )
            }
            onPick={(n, footerLink) => {
              if (designing) {
                toggle(true);
                if (tools.reviewing || tools.busy) return;
                pick({ kind: 'element', key: n.element });
                tools.select(n.element, n.instance, n.block, footerLink);
                return;
              }
              if (!canLeave || review || !book) {
                noteInput.current?.focus();
                return;
              }
              view(false);
              toggle(true);
              filter(false);
              focus(undefined);
              select('');
              edit(n);
              fail('');
            }}
            onOpen={openNote}
          />
          {!panel && !preview && tool === 'brief' && (
            <button className="nb-float" onClick={() => toggle(true)}>
              <MessageSquareText />
              Annotations · {allOpen.length}
            </button>
          )}
        </div>
        {tool === 'brief' && panel && !preview && (
          <aside className="nb-panel" aria-label="AI brief">
            <div className="nb-heading">
              <div className="nb-row">
                <h2>
                  <Sparkles />
                  Annotations
                </h2>
                {course === 'mcp' && (
                  <SimulationButton
                    kind="mcp"
                    account={ctx.userId!}
                    record={record}
                  />
                )}
                {!practice && (
                  <button
                    className="nb-private"
                    disabled={readonly}
                    onClick={() => sharing(true)}
                  >
                    <Plug />
                    {connectionLabel}
                  </button>
                )}
                <button
                  className="nb-icon nb-close"
                  aria-label="Hide brief"
                  disabled={!!draft}
                  onClick={() => toggle(false)}
                >
                  <X />
                </button>
              </div>
              {review && (
                <div className="nb-review">
                  <h3>Review proposed changes</h3>
                  <p>
                    Check each page before applying. Drafts may include custom
                    scripts.
                  </p>
                  {review.overlaps?.length ? (
                    <ReviewConflicts
                      items={review.overlaps}
                      revision={review.token}
                      proposal
                      disabled={!!busy || ctx.locked}
                      onResolve={(choices) => openProposal(reviewId, choices)}
                    />
                  ) : (
                    !!review.conflicts?.length && (
                      <p role="alert">
                        Both versions changed {review.conflicts.join(', ')}.
                        Compare Original and Proposed. Applying keeps the
                        proposed values for those fields.
                      </p>
                    )
                  )}
                  {!!review.affected?.length && (
                    <p>
                      Affected pages · {review.affected.map(title).join(', ')}
                    </p>
                  )}
                  <div className="nb-switch">
                    <button
                      aria-pressed={original}
                      onClick={() => compare(true)}
                    >
                      Original
                    </button>
                    <button
                      aria-pressed={!original}
                      onClick={() => compare(false)}
                    >
                      Proposed
                    </button>
                  </div>
                  {links.some((l) => l.id === reviewId && l.designProposal) && (
                    <button
                      disabled={!!busy}
                      onClick={() => {
                        setResumeId(reviewId);
                        setReview(undefined);
                        sharing(true);
                      }}
                    >
                      Continue with MCP
                    </button>
                  )}
                  <div className="nb-row">
                    <button
                      disabled={!!busy}
                      onClick={() => setReview(undefined)}
                    >
                      Close
                    </button>
                    <button
                      className="nb-primary"
                      disabled={
                        !!busy ||
                        original ||
                        ctx.locked ||
                        !!review.overlaps?.length
                      }
                      onClick={apply}
                    >
                      Apply changes
                    </button>
                  </div>
                </div>
              )}
              {draft && (
                <form
                  className="nb-compose"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!book || !draft.body.trim() || busy) return;
                    if (
                      !draft.team &&
                      discussion.byId.get(draft.id)?.count &&
                      !confirm(
                        'Make this annotation private and remove its team replies?',
                      )
                    )
                      return;
                    save(
                      editing
                        ? notes.map((n) => (n.id === draft.id ? draft : n))
                        : [...notes, draft],
                      draft.id,
                    );
                  }}
                >
                  <h3>{editing ? 'Edit request' : 'New request'}</h3>
                  <p>
                    {title(draft.page)} · {draft.label}
                    {draft.excerpt ? ' · ' + draft.excerpt.slice(0, 66) : ''}
                  </p>
                  {!practice && <Audience draft={draft} edit={edit} />}
                  <p>
                    {practice
                      ? 'Practice notes stay in this browser.'
                      : draft.team
                        ? 'Visible to teammates and project MCP connections.'
                        : 'Visible only to you.'}
                  </p>
                  {editorsFor(ctx.peers, draft).length > 0 && (
                    <p className="nb-overlap">
                      {editorsFor(ctx.peers, draft).join(', ')} currently
                      editing here
                    </p>
                  )}
                  <textarea
                    ref={noteInput}
                    aria-label="Request"
                    disabled={!!busy}
                    placeholder="What should change here?"
                    value={draft.body}
                    maxLength={3000}
                    onChange={(e) => edit({ ...draft, body: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') edit(undefined);
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey))
                        e.currentTarget.form?.requestSubmit();
                    }}
                  />
                  <div className="nb-row">
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => edit(undefined)}
                    >
                      Cancel
                    </button>
                    <button
                      className="nb-primary"
                      disabled={!book || !!busy || !draft.body.trim()}
                    >
                      {editing ? 'Save changes' : 'Add annotation'}
                    </button>
                  </div>
                </form>
              )}
              {!!allNotes.length && !draft && (
                <div className="nb-tabs">
                  {[false, true].map((v) => (
                    <button
                      key={String(v)}
                      aria-pressed={v === done}
                      onClick={() => {
                        filter(v);
                        select('');
                        focus(undefined);
                      }}
                    >
                      {v ? 'Done' : 'Open'}{' '}
                      <span>
                        {v ? allNotes.length - allOpen.length : allOpen.length}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="nb-list">
              {!draft && !review && (
                <ProposalActions
                  links={links}
                  threads={discussion.threads || []}
                  revision={discussion.revision}
                  busy={readonly}
                  review={openReview}
                  refresh={refresh}
                  run={run}
                />
              )}
              {discussion.offline && (
                <output>Reconnecting to team annotations...</output>
              )}
              {reply &&
                discussion.threads &&
                !discussion.threads.some((t) => t.id === reply.thread) && (
                  <div className="nb-message">
                    <strong>Annotation no longer available</strong>
                    <p>{reply.body}</p>
                    <button onClick={() => respond(undefined)}>
                      Discard reply
                    </button>
                  </div>
                )}
              {book && !draft && !review && !preview && !done && (
                <button
                  className="nb-general"
                  disabled={!!busy}
                  onClick={() => {
                    select('');
                    edit(pageNote(page, ctx.data['site:design']?.version || 0));
                  }}
                >
                  <MessageSquarePlus />
                  Add page request
                </button>
              )}
              {!book && !error && <p>Loading requests…</p>}
              {book && !draft && !allNotes.some((n) => n.done === done) && (
                <div className="nb-empty">
                  <div className="nb-illustration">
                    <MessageSquarePlus />
                    <MousePointer2 />
                  </div>
                  <h3>
                    {done
                      ? 'No completed requests'
                      : allNotes.length
                        ? 'All requests complete'
                        : 'Pin a request'}
                  </h3>
                  <p>
                    {done
                      ? 'Mark a request done to keep it here.'
                      : 'Click an element and describe the change you want.'}
                  </p>
                </div>
              )}
              {allNotes.map((n, i) => {
                const thread = discussion.byId.get(n.id);
                const mine = i < notes.length;
                const editors = editorsFor(ctx.peers, n);
                return (
                  n.done === done && (
                    <article
                      data-current={n.id === active?.id}
                      data-team={!mine}
                      key={n.id}
                      ref={n.id === selected ? activeCard : undefined}
                    >
                      <button
                        className="nb-card"
                        disabled={readonly}
                        onClick={() => openNote(n)}
                      >
                        <b>{i + 1}</b>
                        <span>
                          <small>
                            <strong>{mine ? 'You' : thread?.author}</strong> ·{' '}
                            {mine && !n.team ? 'Private' : 'Team'}
                          </small>
                          <small>
                            {title(n.page)} · {n.label}
                          </small>
                          {n.body}
                        </span>
                      </button>
                      {editors.length > 0 && (
                        <small className="nb-overlap">
                          {editors.join(', ')} editing here
                        </small>
                      )}
                      {mine && !draft && !review && (
                        <div className="nb-actions">
                          <button
                            disabled={!!busy}
                            onClick={() =>
                              save(
                                notes.map((item) =>
                                  item.id === n.id
                                    ? { ...n, done: !done }
                                    : item,
                                ),
                              )
                            }
                          >
                            {done ? <RotateCcw /> : <Check />}
                            {done ? 'Reopen' : 'Done'}
                          </button>
                          <button
                            className="nb-icon"
                            aria-label={'Edit note ' + (i + 1)}
                            disabled={!!busy}
                            onClick={() => {
                              openNote(n);
                              edit(n);
                            }}
                          >
                            <Pencil />
                          </button>
                          <button
                            className="nb-icon"
                            aria-label={'Delete note ' + (i + 1)}
                            disabled={!!busy}
                            onClick={() => {
                              if (
                                confirm(
                                  'Delete request ' +
                                    (i + 1) +
                                    (thread?.count ? ' and its replies' : '') +
                                    '?',
                                )
                              )
                                save(notes.filter((item) => item.id !== n.id));
                            }}
                          >
                            <Trash2 />
                          </button>
                        </div>
                      )}
                      {thread && !draft && !review && (
                        <Discussion
                          key={thread.id}
                          thread={thread}
                          reply={reply}
                          respond={respond}
                          active={n.id === selected}
                          open={() => openNote(n)}
                          refresh={discussion.refresh}
                          change={ctx.discussionVersion}
                          disabled={!!busy}
                        />
                      )}
                    </article>
                  )
                );
              })}
            </div>
          </aside>
        )}
        {website && (
          <WebsiteReview
            link={website}
            resume={() => {
              setResumeId(website.id);
              showWebsite(undefined);
              sharing(true);
            }}
            close={() => showWebsite(undefined)}
            complete={() => {
              showWebsite(undefined);
              void refresh().catch(() => {});
              notify('Website draft discarded.');
            }}
          />
        )}
        {websiteTab && (
          <Suspense fallback={null}>
            <WebsitePanel
              initial={websiteTab}
              page={page}
              editPage={(slug) => {
                openWebsite(undefined);
                browse(slug);
              }}
              close={() => openWebsite(undefined)}
              connect={() => {
                openWebsite(undefined);
                sharing(true);
              }}
            />
          </Suspense>
        )}
        {permissions && (
          <AiLinkDialog
            open={permissions}
            page={page}
            pageTitle={title(page)}
            onOpenChange={(v) => {
              access(v);
              if (!v) void refresh().catch(() => {});
            }}
          />
        )}
        {share && (
          <McpConnections
            manage={() => {
              sharing(false);
              access(true);
            }}
            links={links}
            resumeId={resumeId}
            close={() => {
              setResumeId('');
              sharing(false);
            }}
            refresh={refresh}
          />
        )}
        {(error || busy || status) && (
          <output className="nb-toast">
            {error || busy || status}
            {error && (
              <>
                {/another tab|latest version/i.test(error) && (
                  <button onClick={() => run('Refreshing…', read)}>
                    Refresh notes
                  </button>
                )}
                <button
                  className="nb-icon"
                  aria-label="Dismiss"
                  onClick={() => fail('')}
                >
                  <X />
                </button>
              </>
            )}
          </output>
        )}
      </div>,
      document.body,
    );
  }
  return (
    <DesignSession
      liveLayout={layoutState.page === page ? layoutState.layout : undefined}
      recovery={recovery.design}
      recoveryBlocked={
        sync.conflicted('design') ||
        (syncStatus === 'offline' && !!recovery.design.initial)
      }
      mode={tool}
      initialTarget=""
      initialPage={page}
      pages={pages}
      navigate={changePage}
      ctx={ctx}
      close={() => activate('brief')}
      setNotice={notify}
    >
      {display}
    </DesignSession>
  );
}
