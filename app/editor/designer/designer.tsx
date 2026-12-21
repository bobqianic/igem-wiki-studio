import { ReviewConflicts } from '../conflict-review';
import { navOwner, partAttributes } from '../../document/canvas-parts';
import { lucaNavigation } from '../../site-menu';
import { MergeReview, type Choices } from '../../document/merge-review';
import { sameSnapshot } from '../../document/property-merge';
import type { ReactNode } from 'react';
import {
  draftScope,
  openDraft,
  useDraftBackup,
  type DraftSlot,
  type BackupStatus,
} from '../draft-backup';
import type { CanvasContextValue } from '../../page-canvas';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Bot,
  ChevronDown,
  Blocks,
  Image,
  WandSparkles,
  CodeXml,
  Box,
  History,
  Columns2,
  Layers,
  Paintbrush,
  RotateCcw,
  RotateCw,
  X,
  Download,
  Upload,
  Check,
  LayoutTemplate,
  PanelBottom,
  ArrowLeft,
  ChevronRight,
} from 'lucide-react';
import { mergeSnapshot } from '../../document/property-merge';
import { projectFetch } from '../../project-api';
import { mergeDesign, templateOutline } from '../../document/template-outline';
import {
  DESIGN,
  emptyDesign,
  validateDesign,
  designLimit,
  type Design,
  type Rule,
  type NavEntry,
  pageRules,
  matchesScope,
} from '../../document/template-design';
import type { StudioController } from '../use-studio-controller';
import { ToolPicker } from '../pickers';
import { useCanvasClipboard } from '../brief/use-canvas-clipboard';
import type { QuickTools } from '../brief/quick-edit';
import { Looks, Group, uid, change } from './controls';
import { Connect } from './connect';
import { Branding } from './branding';
import { Structure } from './structure';
import { Library, preset, type Pick } from './library';
import { useLiveDesign, type CanvasSharing } from './use-live-design';
import { DesignPreview } from './preview';
import { VersionComparison } from './version-comparison';
type Version = { version: number; author: string; saved: number };
type Snapshot = { design: Design; version: number; history: Version[] };
type Staged = {
  token: string;
  affected: string[];
  version: number;
  design?: Design;
};
async function request<T>(body?: object): Promise<T> {
  const r = await projectFetch(
    '/api/template-design',
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : { cache: 'no-store' },
  );
  const json = (await r.json()) as T & { error?: string };
  if (!r.ok)
    throw Object.assign(
      Error(json.error || 'Could not reach the template store.'),
      { status: r.status },
    );
  return json;
}
// A history preview never enters the editable draft, live canvas or undo stack.
function RevisionPreview({
  ctx,
  page,
  revision,
  current,
  blocked,
  close,
  restore,
  compare,
  download,
}: {
  ctx: CanvasContextValue;
  page: string;
  revision: { version: number | null; design: Design; base: number };
  current: Snapshot;
  blocked: boolean;
  close: () => void;
  restore: () => void;
  compare: () => void;
  download: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const data = useMemo(
    () => ({
      ...ctx.data,
      [DESIGN]: {
        value: JSON.stringify(revision.design),
        version: revision.version ?? 0,
        author: '',
      },
    }),
    [ctx.data, revision],
  );
  const same = sameSnapshot(revision.design, current.design);
  const changed = revision.base !== current.version;
  return createPortal(
    <dialog
      className="ds ds-history-preview"
      ref={dialog}
      aria-label="Version preview"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="ds-shell">
        <header>
          <button
            onClick={close}
            aria-label="Back to history"
            title="Back to history"
          >
            <ArrowLeft size={17} />
          </button>
          <strong>
            {revision.version
              ? 'Revision ' + revision.version
              : 'Original design'}
          </strong>
          <button
            onClick={compare}
            aria-label="Compare versions"
            title="Compare versions"
          >
            <Columns2 size={16} />
            <span>Compare</span>
          </button>
          <button
            onClick={download}
            aria-label="Download this design"
            title="Download this design"
          >
            <Download size={16} />
          </button>
          <button
            className="ds-primary"
            disabled={same || blocked || changed}
            onClick={restore}
          >
            {same ? 'Already current' : 'Restore version'}
          </button>
        </header>
        {!same && (changed || blocked) && (
          <div className="ds-warning" role="status">
            {changed
              ? 'The design changed. Reopen this preview from the latest history.'
              : 'Finish saving your current edits before restoring.'}
          </div>
        )}
        <DesignPreview data={data} ctx={ctx} page={page} />
      </div>
    </dialog>,
    document.body,
  );
}

const tabs = [
  ['theme', 'Theme', Paintbrush],
  ['components', 'Library', Box],
  ['structure', 'Structure', Layers],
  ['history', 'History', History],
] as const;
export function Designer({
  controller: c,
  initialTarget,
  close,
}: {
  controller: StudioController;
  initialTarget: string;
  close: () => void;
}) {
  return (
    <DesignSession
      ctx={c.document.ctx}
      initialPage={c.document.page}
      setNotice={c.document.setNotice}
      pages={c.navigation.studioPages}
      initialTarget={initialTarget}
      close={close}
    />
  );
}

type PageElement = (advanced: ReactNode) => ReactNode;

function elementTitle(tag = '') {
  if (/^h[1-6]$/.test(tag)) return 'Heading';
  const names: Record<string, string> = {
    a: 'Link',
    p: 'Paragraph',
    span: 'Text',
    strong: 'Text',
    em: 'Text',
    img: 'Image',
    svg: 'SVG graphic',
    section: 'Section',
    layer: 'Section',
    text: 'Text',
    button: 'Button',
    image: 'Image',
    shape: 'Shape',
    video: 'Video',
    audio: 'Audio',
    model: '3D model',
    pdf: 'PDF',
    accordion: 'Collapsible',
    references: 'References',
    html: 'Custom HTML',
    embed: 'Embed',
    equation: 'Equation',
  };
  return names[tag] || 'Element';
}
export type DesignTools = {
  canvas: CanvasSharing;
  quick?: QuickTools;
  customNav: boolean;
  headerKey?: string;
  footerKey?: string;
  sidebarTheme: Design['theme'];
  sidebarLocked: boolean;
  setSiteSidebar: (value?: Design['theme']['sidebarAppearance']) => void;
  designBar: ReactNode;
  undoDesign?: () => void;
  saveDesign?: () => void;
  redoDesign?: () => void;
  properties: (
    layout?: ReactNode,
    changes?: ReactNode,
    pageElement?: PageElement,
  ) => ReactNode;
  reviewing: boolean;
  backup: BackupStatus;
  leaveReview: () => void;
  dirty: boolean;
  automatic: boolean;
  saving: boolean;
  busy: boolean;
  selected: string;
  selectedBlock?: string;
  selectLayer: (id: string) => void;
  select: (
    key: string,
    placement?: string,
    block?: string,
    footerLink?: string,
  ) => void;
  switchPage: (slug: string) => void;
  resetSelection: () => void;
};
type SessionProps = {
  ctx: CanvasContextValue;
  liveLayout?: string;
  initialPage: string;
  pages: { slug: string; title: string }[];
  setNotice: (message: string) => void;
  initialTarget: string;
  close: () => void;
  navigate?: (slug: string) => void;
  children?: (tools: DesignTools) => ReactNode;
  recovery?: DraftSlot<'design'>;
  recoveryBlocked?: boolean;
  mode?: 'brief' | 'design';
};
export function DesignSession({
  ctx,
  liveLayout,
  initialPage,
  pages,
  setNotice,
  initialTarget,
  close,
  navigate,
  children,
  recovery,
  recoveryBlocked = false,
  mode = 'design',
}: SessionProps) {
  const embedded = !!children;
  const storageScope = draftScope(ctx);
  const slot = useMemo(
    () => recovery ?? openDraft(storageScope, 'design'),
    [recovery, storageScope],
  );
  const [older, setOlder] = useState(false);
  const [overlap, setOverlap] = useState<{
    remote: Snapshot;
    base: Design;
    fields: string[];
  }>();
  const [typingDraft, stageTyping] = useState<Design>();
  const textSession = useRef<
    | {
        target: string;
        instance?: string;
        heading: boolean;
        page: string;
        seen: Set<string>;
      }
    | undefined
  >(undefined);
  const dialog = useRef<HTMLDialogElement>(null),
    scroll = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<Snapshot>(),
    [draft, setDraft] = useState<Design>(() => emptyDesign());
  const [preview, setPreview] = useState<{
    compare?: boolean;
    version: number | null;
    base: number;
    design: Design;
  }>();
  const [past, setPast] = useState<Design[]>([]),
    [future, setFuture] = useState<Design[]>([]);
  const [localPage, setLocalPage] = useState(initialPage),
    [requestedScope, setScope] = useState(initialPage);
  const page = embedded ? initialPage : localPage;
  const scope =
    requestedScope === '*' || requestedScope === ':content'
      ? requestedScope
      : page;
  const setPage = navigate || setLocalPage;
  const linked = useMemo(
    () =>
      initialTarget.startsWith('@')
        ? initialTarget.slice(1).split('/')
        : undefined,
    [initialTarget],
  );
  const [tab, setTab] = useState<string>(
    initialTarget === '!ai'
      ? 'connect'
      : linked
        ? 'components'
        : initialTarget
          ? 'structure'
          : 'theme',
  );
  const [selected, setSelected] = useState(
    linked || initialTarget === '!ai' ? '' : initialTarget,
  );
  const [footerLink, setFooterLink] = useState<string>();
  const [filter, setFilter] = useState('');
  const [fromAi, setFromAi] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [retry, retrySave] = useState(false);
  const inFlight = useRef(false);
  const [pick, setPick] = useState<Pick>({ component: '' });
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [review, setReview] = useState<Staged>(),
    [discard, setDiscard] = useState(false);

  function resetSelection() {
    setSelected('');
    setFooterLink(undefined);
    setPick({ component: '' });
    setFilter('');
  }
  function switchPage(slug: string) {
    setBrandScope(undefined);
    setFooterScope(undefined);
    if (scope !== '*' && !(scope === ':content' && slug !== 'home'))
      setScope(slug);
    resetSelection();
    // Keep shared settings reachable even if the destination page hides
    // this region or uses a different native layer ID.
    if (branding) {
      const role = isFooter ? 'footerPart' : 'headerPart';
      const next = templateOutline(ctx.data, slug).filter((it) => it[role]);
      const match =
        next.find((it) => it.key === selected && it[role] === active?.[role]) ||
        next.find((it) => it[role] === (isFooter ? 'footer' : 'header')) ||
        next[0];
      if (match) setSelected(match.key);
      else setTab('theme');
    }
    setPage(slug);
  }
  const pageItems = pages.map((p): [string, string] => [
    p.slug,
    p.title || p.slug,
  ]);
  const scopeOptions: [string, string][] = [
    ['*', 'All pages'],
    [':content', 'All except home'],
    ...pageItems,
  ];
  // New page objects are selectable while the layout autosave is in flight.
  const items = useMemo(
    () =>
      templateOutline(
        liveLayout
          ? { ...ctx.data, ['layout:' + page]: { value: liveLayout } }
          : ctx.data,
        page,
      ),
    [ctx.data, page, liveLayout],
  );
  const header =
    items.find((it) => it.headerPart === 'header') ||
    items.find((it) => it.headerPart === 'layer');
  const footer =
    items.find((it) => it.footerPart === 'footer') ||
    items.find((it) => it.footerPart === 'layer');
  const active =
    tab === 'structure' ? items.find((it) => it.key === selected) : undefined;
  const ancestors: typeof items = [];
  if (embedded && active?.parent) {
    const byKey = new Map(items.map((it) => [it.key, it]));
    const seen = new Set([active.key]);
    let parent = byKey.get(active.parent);
    while (parent && !seen.has(parent.key)) {
      seen.add(parent.key);
      ancestors.unshift(parent);
      parent = parent.parent ? byKey.get(parent.parent) : undefined;
    }
  }
  const isFooter = !!active?.footerPart;
  const branding = isFooter || !!active?.headerPart;
  const [brandScope, setBrandScope] = useState<string>();
  const [footerScope, setFooterScope] = useState<string>();
  const chooseScope = isFooter ? setFooterScope : setBrandScope;
  const brandKeys = new Set(
    items
      .filter((it) => (isFooter ? it.footerPart : it.headerPart))
      .map((it) => it.key),
  );
  const localBrand = draft.rules.some(
    (r) => r.scope === page && brandKeys.has(r.target),
  );
  const chosenScope = isFooter ? footerScope : brandScope;
  const contentBrand =
    page !== 'home' &&
    draft.rules.some((r) => r.scope === ':content' && brandKeys.has(r.target));
  const currentBrandScope =
    chosenScope || (localBrand ? page : contentBrand ? ':content' : '*');
  const brandOptions = [
    ['*', 'All pages'],
    ...(page === 'home' ? [] : [[':content', 'All except home']]),
    [page, 'This page'],
  ];
  const dirty = !!state && !sameSnapshot(draft, state.design);
  const incoming = ctx.data[DESIGN]?.version ?? 0;
  const stale =
    recoveryBlocked ||
    older ||
    !!overlap ||
    (!typingDraft && !saving && !!state && incoming > state.version);
  const validation = useMemo(() => {
    try {
      validateDesign(draft);
      return '';
    } catch (e) {
      return (e as Error).message;
    }
  }, [draft]);
  const data = useMemo(
    () => ({
      ...ctx.data,
      [DESIGN]: {
        value: JSON.stringify(
          validation ? state?.design || emptyDesign() : draft,
        ),
        version: state?.version || 0,
        author: '',
      },
      'studio:inspect': { value: '1', version: 0, author: '' },
    }),
    [ctx.data, draft, state, validation],
  );
  const record = useMemo(
    () =>
      state && (dirty || (typingDraft && typingDraft !== draft))
        ? {
            page,
            version: state.version,
            design: typingDraft || draft,
            fromAi,
            mode,
          }
        : undefined,
    [state, dirty, typingDraft, page, draft, fromAi, mode],
  );
  const invalidTyping = useMemo(() => {
    if (!typingDraft) return false;
    try {
      validateDesign(typingDraft);
      return false;
    } catch {
      return true;
    }
  }, [typingDraft]);
  const backup = useDraftBackup(
    slot,
    !!state && !older,
    record,
    !!validation || invalidTyping,
  );
  // Do not paint an out-of-date recovery snapshot over the shared page
  // while looking up its base. An overlap is shown only to its editor.
  const localDesign =
    dirty && !validation && (!older || overlap) ? draft : undefined;
  const canvas = useLiveDesign({
    ctx,
    state,
    local: localDesign,
    typing: invalidTyping ? undefined : typingDraft,
    active: embedded && !stale && !fromAi && !validation,
    reviewing: !!review,
  });
  const visible =
    canvas.design ?? (older && !overlap ? state?.design : undefined) ?? draft;
  const automatic = embedded && !fromAi;
  const safeToLeave = !record || backup === 'saved' || older;
  const panelTitle = branding
    ? isFooter
      ? 'Footer'
      : 'Header & logo'
    : tab === 'connect'
      ? 'Connect AI to template'
      : tab === 'components'
        ? 'Component library'
        : tab === 'structure'
          ? embedded
            ? selected
              ? active?.vectorDrawing
                ? 'SVG graphic'
                : elementTitle(active?.tag)
              : filter === 'svg'
                ? 'Choose an SVG'
                : filter === 'motion'
                  ? 'Choose an element to animate'
                  : 'Choose an element'
            : 'Structure'
          : tab === 'history'
            ? 'Version history'
            : 'Site theme';
  const [placementId, blockId] = linked || [];
  const load = useCallback(
    (s: Snapshot, recover = false) => {
      const local = recover && slot.initial;
      const resume =
        local && JSON.stringify(local.design) !== JSON.stringify(s.design)
          ? local
          : undefined;
      setOverlap(undefined);
      textSession.current = undefined;
      setSaveError('');
      setOlder(!!resume && resume.version !== s.version);
      stageTyping(undefined);
      if (placementId) {
        const p = s.design.placements.find((x) => x.id === placementId);
        if (p) setPick({ component: p.component, block: blockId || undefined });
      }
      setState(s);
      setDraft(resume?.design || s.design);
      setFromAi(!!resume?.fromAi);
      setPast(resume && resume.version === s.version ? [s.design] : []);
      setFuture([]);
      setReview(undefined);
      setDiscard(false);
    },
    [placementId, blockId, slot],
  );
  async function perform(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  // Keep undo steps relative to the same updated baseline as the visible
  // draft. A conflict choice changes only the disputed properties.
  const rebase = useCallback(
    (
      base: Design,
      remote: Snapshot,
      preferRemote = false,
      resolved?: Design,
    ) => {
      const fold = (value: Design) =>
        mergeDesign(
          base,
          remote.design,
          value,
          [],
          () => ctx.data,
          preferRemote,
        );
      // On recovery the current shared revision is the undo target, even
      // when another editor saved while this browser was closed.
      setPast((list) => (older && !fromAi ? [remote.design] : list.map(fold)));
      setFuture((list) => list.map(fold));
      setDraft(resolved ?? fold);
      stageTyping((value) => (resolved ? undefined : value && fold(value)));
      setState(remote);
      textSession.current = undefined;
      setOverlap(undefined);
      setOlder(false);
      setReview(undefined);
    },
    [ctx.data, older, fromAi],
  );
  // Recompute from the active editor, including text typed while the warning
  // was visible. A new remote revision invalidates the comparison.
  const compareDesign = useCallback(
    (choices?: Choices) => {
      if (!overlap) return;
      const details = new MergeReview(choices),
        unresolved: string[] = [];
      const merged = mergeDesign(
        overlap.base,
        overlap.remote.design,
        typingDraft ?? draft,
        unresolved,
        () => ctx.data,
        false,
        details,
      );
      return { merged, details, unresolved };
    },
    [overlap, ctx.data, typingDraft, draft],
  );
  const disputes = useMemo(
    () => compareDesign()?.details.items ?? [],
    [compareDesign],
  );
  const recoveryVersion = older ? slot.initial?.version : undefined;
  useEffect(() => {
    if (
      !state ||
      busy ||
      saving ||
      !!typingDraft ||
      (!older && incoming <= state.version) ||
      (overlap && overlap.remote.version >= incoming)
    )
      return;
    let active = true;
    void (async () => {
      let base =
        recoveryVersion === undefined
          ? state.design
          : (
              await request<{ design: Design }>({
                action: 'revision',
                revision: recoveryVersion,
              })
            ).design;
      const remote = await request<Snapshot>();
      if (!active) return;
      const session = textSession.current;
      if (session && recoveryVersion === undefined) {
        const { target, instance, heading, page: scope, seen } = session;
        const field = (d: Design) =>
          instance
            ? d.placements.find((x) => x.id === instance)?.overrides?.[target]
            : d.rules.find((x) => x.target === target && x.scope === scope);
        const saved = field(remote.design) as Rule | undefined;
        const key = heading ? 'textHeading' : 'text',
          runs = heading ? 'headingRuns' : 'textRuns';
        const value = saved?.[key];
        if (saved && value !== undefined && seen.has(value)) {
          base = structuredClone(base);
          let prior = field(base) as Rule | undefined;
          if (!prior && !instance) {
            prior = { target, scope };
            base.rules.push(prior);
          }
          if (!prior && instance) {
            const placement = base.placements.find((p) => p.id === instance);
            if (placement)
              (placement.overrides ??= {})[target] = prior = {} as Rule;
          }
          if (prior) {
            prior[key] = value;
            if (saved[runs]) prior[runs] = saved[runs];
            else delete prior[runs];
          }
        }
      }
      const fields: string[] = [];
      const merged = mergeDesign(
        base,
        remote.design,
        typingDraft ?? draft,
        fields,
        () => ctx.data,
      );
      setReview(undefined);
      if (fields.length) {
        setOverlap({ remote, base, fields });
        return;
      }
      validateDesign(merged);
      rebase(base, remote);
    })().catch((e) => {
      if (active) setError(e.message);
    });
    return () => {
      active = false;
    };
  }, [
    incoming,
    state,
    busy,
    saving,
    older,
    overlap,
    draft,
    typingDraft,
    rebase,
    recoveryVersion,
  ]);
  const refresh = () =>
    perform(async () => load(await request<Snapshot>(), !state));
  useEffect(() => {
    const node = dialog.current!;
    node?.showModal();
    let active = true;
    void request<Snapshot>()
      .then((s) => {
        if (active) load(s, true);
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
      node?.close();
    };
  }, [load]);
  useEffect(() => {
    if (safeToLeave) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [safeToLeave]);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [tab, selected, pick.component, review]);
  useEffect(() => {
    if (tab === 'components' && pick.block) {
      const field = scroll.current?.querySelector(
        'textarea, .ds-field input[placeholder="https://"]',
      );
      field?.scrollIntoView({ block: 'nearest' });
    }
  }, [tab, pick.block, pick.instance]);
  const edit = (d: Design, previous: Design = draft) => {
    if (busy || older) return;
    setSaveError('');
    if (!sameSnapshot(d, previous)) setPast((p) => [...p.slice(-59), previous]);
    setDraft(d);
    setFuture([]);
    setReview(undefined);
    setDiscard(false);
    setError('');
  };
  function editVisible(next: Design) {
    edit(
      visible === draft
        ? next
        : mergeSnapshot(
            visible,
            draft,
            next,
            [],
            'design',
            false,
            undefined,
            undefined,
            true,
          ),
    );
  }
  function undo(redo = false) {
    setSaveError('');
    const list = redo ? future : past,
      prev = list.at(-1);
    if (!prev || busy) return;
    (redo ? setPast : setFuture)((v) => [...v, draft]);
    (redo ? setFuture : setPast)(list.slice(0, -1));
    setDraft(prev);
    setReview(undefined);
    setError('');
  }
  function quit() {
    if (busy) return;
    if (dirty && !discard) {
      setDiscard(true);
      return;
    }
    if (discard) slot.store(undefined);
    close();
  }
  const saveLatestDraft = useRef(draft);
  saveLatestDraft.current = draft;
  const saveDesign = useCallback(async () => {
    if (
      !state ||
      !dirty ||
      busy ||
      inFlight.current ||
      validation ||
      stale ||
      review ||
      fromAi ||
      typingDraft
    )
      return;
    inFlight.current = true;
    setSaving(true);
    setSaveError('');
    try {
      const saved = await request<Snapshot>({
        action: 'save',
        version: state.version,
        design: draft,
      });
      // Acknowledging a save must never reset undo or replace newer input.
      if (draft === saveLatestDraft.current) textSession.current = undefined;
      setState(saved);
      setDraft((value) => (value === draft ? saved.design : value));
      ctx.onDesignSaved?.(JSON.stringify(saved.design), saved.version);
    } catch (e) {
      const reason = e as Error & { status?: number };
      if (reason.status === 409) {
        try {
          const latest = await request<Snapshot>();
          if (latest.version > state.version) {
            ctx.onDesignSaved?.(JSON.stringify(latest.design), latest.version);
            return;
          }
        } catch {
          /* Local recovery remains available until reconnection. */
        }
      }
      setSaveError(reason.message || 'Could not save design.');
      retrySave(!reason.status || reason.status >= 500);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }, [
    state,
    dirty,
    busy,
    validation,
    stale,
    review,
    fromAi,
    typingDraft,
    draft,
    ctx.onDesignSaved,
  ]);
  const saveLatest = useRef(saveDesign);
  useEffect(() => {
    saveLatest.current = saveDesign;
  }, [saveDesign]);
  useEffect(() => {
    if (
      !automatic ||
      !dirty ||
      saving ||
      busy ||
      stale ||
      validation ||
      review ||
      typingDraft ||
      saveError ||
      ctx.locked ||
      liveLayout
    )
      return;
    const timer = setTimeout(() => void saveLatest.current(), 450);
    return () => clearTimeout(timer);
  }, [
    automatic,
    dirty,
    draft,
    state,
    saving,
    busy,
    stale,
    validation,
    review,
    typingDraft,
    saveError,
    ctx.locked,
    liveLayout,
  ]);
  useEffect(() => {
    if (!retry || !automatic || !saveError) return;
    const timer = setTimeout(() => setSaveError(''), 4000);
    return () => clearTimeout(timer);
  }, [retry, automatic, saveError]);

  function reviewChanges() {
    if (embedded && !fromAi) {
      void saveDesign();
      return;
    }
    void perform(async () => {
      const result = await request<Staged>({
        action: 'preview',
        version: state?.version,
        design: draft,
      });
      if (result.design && state) {
        const remote = await request<Snapshot>();
        if (remote.version !== result.version)
          throw Error(
            'The page changed during preview. Review the latest changes again.',
          );
        rebase(state.design, remote);
      }
      setReview(result);
    });
  }
  function apply() {
    void perform(async () => {
      const saved = await request<Snapshot>({
        action: 'apply',
        version: state?.version,
        token: review?.token,
      });
      ctx.onDesignSaved?.(JSON.stringify(saved.design), saved.version);
      slot.store(undefined);
      setNotice('Applied \u00b7 revision ' + saved.version);
      if (embedded) load(saved);
      else close();
    });
  }
  function selectLayer(id: string, linkId?: string) {
    if (review || busy) return;
    setFooterLink(linkId);
    if (!id) {
      resetSelection();
      setTab('theme');
      return;
    }
    // A newly inserted layer may precede the next outline by one render.
    setFilter('');
    setPick({ component: '' });
    setSelected(id);
    setTab('structure');
  }
  function select(
    id: string,
    placement?: string,
    block?: string,
    linkId?: string,
  ) {
    if (review || busy) return;
    if (placement) {
      setFooterLink(undefined);
      setSelected('');
      const p = draft.placements.find((i) => i.id === placement);
      if (p) {
        setPick({
          component: p.component,
          block,
          instance: pick.instance === p.id ? p.id : undefined,
        });
        setTab('components');
        return;
      }
    }
    const it =
      items.find((x) => x.key === id) ||
      items.find((x) => id.startsWith(x.key + ':'));
    selectLayer(it?.key || '', linkId);
  }
  const restoreBlocked =
    busy ||
    saving ||
    stale ||
    !!typingDraft ||
    !!ctx.locked ||
    !!liveLayout ||
    (automatic && dirty);
  async function restoreSelected(design: Design) {
    if (
      !state ||
      !preview ||
      restoreBlocked ||
      preview.base !== state.version ||
      inFlight.current
    )
      throw Error('Reopen history after the current edits have saved.');
    validateDesign(design);
    if (!automatic) {
      edit(design);
      setPreview(undefined);
      return;
    }
    // Save exactly the result shown in the comparison. The normal autosave
    // must never silently rebase an explicit restore onto a newer revision.
    inFlight.current = true;
    setBusy(true);
    try {
      const saved = await request<Snapshot>({
        action: 'save',
        version: state.version,
        design,
      });
      if (saved.version !== state.version) {
        setPast((list) => [...list.slice(-59), state.design]);
        setFuture([]);
        textSession.current = undefined;
      }
      setState(saved);
      setDraft(saved.design);
      setSaveError('');
      setError('');
      setPreview(undefined);
      ctx.onDesignSaved?.(JSON.stringify(saved.design), saved.version);
      setNotice('Restored selected changes');
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }
  function previewRevision(version: number | null, compare = false) {
    if (!state || busy || preview) return;
    void perform(async () => {
      const design =
        version === null
          ? emptyDesign()
          : (
              await request<{ design: Design }>({
                action: 'revision',
                revision: version,
              })
            ).design;
      setPreview({ version, design, base: state.version, compare });
    });
  }
  function download() {
    downloadDesign(draft);
  }
  function downloadDesign(design: Design) {
    const a = document.createElement('a'),
      url = URL.createObjectURL(
        new Blob(
          [
            JSON.stringify(
              {
                format: 'studio-design',
                template: ctx.data['site:template'].value,
                design,
              },
              null,
              2,
            ),
          ],
          { type: 'application/json' },
        ),
      );
    a.href = url;
    a.download = 'studio-design.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const warnings = (
    <>
      {' '}
      {backup === 'conflict' && (
        <div className="ds-warning" role="alert">
          Another tab changed this draft. Download your edits before reloading.
          <button onClick={download}>Download</button>
        </div>
      )}
      {backup === 'unavailable' && !validation && (
        <div className="ds-warning" role="alert">
          Browser storage is unavailable. Wait for your edits to save or
          download a copy before closing.
          <button onClick={download}>Download</button>
        </div>
      )}
      {saveError && dirty && (
        <div role="alert" className="ds-warning">
          {saveError}{' '}
          <button onClick={() => void saveDesign()}>Retry save</button>
        </div>
      )}
      {fromAi && dirty && !review && (
        <div className="ds-warning">
          AI draft loaded. Review the changes before applying.
          <button
            onClick={() => {
              if (state) load(state);
              setTab('connect');
            }}
          >
            Discard AI draft
          </button>
        </div>
      )}
      {discard && (
        <div className="ds-warning" role="alert">
          Discard your template draft?
          <div className="ds-spacer" />
          <button onClick={() => setDiscard(false)}>Keep editing</button>
          <button onClick={quit}>Discard draft</button>
        </div>
      )}
      {overlap && (
        <div className="ds-warning" role="alert">
          <span>Some edits overlap. Other changes are kept.</span>
          <ReviewConflicts
            items={disputes}
            revision={overlap.remote.version}
            disabled={busy || incoming > overlap.remote.version || !!ctx.locked}
            onResolve={(choices) => {
              const next = compareDesign(choices);
              if (
                !next?.details.complete ||
                next.unresolved.length ||
                incoming > overlap.remote.version
              )
                throw Error('The template has changed. Reopen the comparison.');
              validateDesign(next.merged);
              rebase(overlap.base, overlap.remote, false, next.merged);
              setError('');
            }}
          />
          <button onClick={() => rebase(overlap.base, overlap.remote, true)}>
            Use their values
          </button>
          <button onClick={() => rebase(overlap.base, overlap.remote)}>
            Keep my values
          </button>
        </div>
      )}
      {stale && !overlap && error && (
        <div className="ds-warning" role="alert">
          A newer version was applied. Download your draft before reloading.
          <button onClick={download}>Download</button>
          <button onClick={refresh}>Reload latest</button>
        </div>
      )}
      {(error || validation) && (
        <div role="alert" className="ds-warning">
          {error || validation}
          {!state && <button onClick={refresh}>Retry</button>}
          {error && (
            <button aria-label="Dismiss" onClick={() => setError('')}>
              <X size={14} />
            </button>
          )}
        </div>
      )}
    </>
  );
  const savedRules = useMemo(
    () => state && pageRules(visible, page),
    [state, visible, page],
  );
  const properties = (
    layout?: ReactNode,
    changes?: ReactNode,
    pageElement?: PageElement,
  ) => {
    const applied = savedRules?.get(selected);
    const contentOverride =
      applied &&
      [
        applied.text,
        applied.src,
        applied.href,
        applied.objectLink,
        applied.alt,
        applied.artwork,
      ].some((v) => v !== undefined);
    // Edit the source of the visible content. A saved template override wins
    // over the page fields, which remain available in Section layout.
    const native =
      pageElement && !contentOverride && !branding && tab === 'structure'
        ? pageElement
        : undefined;
    const elementTools = (
      <>
        {!branding &&
          ((tab === 'structure' && (!embedded || selected)) ||
            tab === 'components') && (
            <div className="ds-control">
              <span>{tab === 'structure' ? 'Apply to' : 'Insert on'}</span>
              <ToolPicker
                showLabel
                className="ds-choice"
                name={tab === 'structure' ? 'Apply to' : 'Insert on'}
                options={scopeOptions.map(([value, label]) => ({
                  value,
                  label,
                }))}
                value={scope}
                onChange={(v) => {
                  setScope(v);
                  setBrandScope(undefined);
                  setFooterScope(undefined);
                  if (v === ':content' && page === 'home')
                    setPage(pages[1]?.slug || page);
                  else if (!['*', ':content'].includes(v)) setPage(v);
                }}
              />
            </div>
          )}
        {tab === 'structure' &&
          (() => {
            const structure = (
              <Structure
                linkData={native ? undefined : ctx.data}
                layout={native ? undefined : layout}
                nested={!!native || branding}
                key={filter}
                filter={filter}
                items={items}
                design={visible}
                edit={editVisible}
                scope={branding ? currentBrandScope : scope}
                current={selected}
                setCurrent={(key) => {
                  setPick({ component: '' });
                  setSelected(key);
                }}
                page={page}
              />
            );
            return branding ? (
              <Group key={selected} label="Advanced" open={false}>
                {structure}
              </Group>
            ) : (
              structure
            );
          })()}
      </>
    );
    return (
      <aside className="ds-tools" aria-label="Template properties">
        {review ? (
          <div className="ds-scroll ds-review">
            <Check size={24} />
            <h2>Review changes</h2>
            <p>
              {review.affected.length}{' '}
              {review.affected.length === 1 ? 'page' : 'pages'} affected. The
              preview shows your pending changes. Saved page fields stay in
              place.
            </p>
            <button
              className="ds-primary"
              disabled={busy || stale}
              onClick={apply}
            >
              Apply changes
            </button>
            <button disabled={busy} onClick={() => setReview(undefined)}>
              Back to editing
            </button>
            <Group label="Affected pages">
              {review.affected.map((slug) => (
                <button
                  className="ds-row"
                  key={slug}
                  aria-pressed={page === slug}
                  onClick={() => switchPage(slug)}
                >
                  {pages.find((p) => p.slug === slug)?.title || slug}
                </button>
              ))}
            </Group>
          </div>
        ) : (
          <>
            {!(embedded && (tab === 'theme' || tab === 'structure')) && (
              <nav className="ds-tabs" aria-label="Template tools">
                {tabs
                  .filter(([key]) => !embedded || key !== 'structure')
                  .map(([key, label, Icon]) => (
                    <button
                      key={key}
                      aria-pressed={tab === key}
                      onClick={() => {
                        setTab(key);
                        if (key !== 'structure') setSelected('');
                        setPick({ component: '' });
                        if (key === 'structure') {
                          setSelected('');
                          setFilter('');
                        }
                      }}
                    >
                      <Icon size={17} />
                      {embedded && key === 'theme'
                        ? 'Overview'
                        : embedded && key === 'components'
                          ? 'Blocks'
                          : label}
                    </button>
                  ))}
              </nav>
            )}
            <div
              className="ds-scroll"
              ref={scroll}
              data-theme-tools={embedded && tab === 'theme' ? '' : undefined}
            >
              {native && ancestors.length > 0 && (
                <nav
                  className="studio-object-path"
                  aria-label="Parent sections"
                >
                  <button
                    type="button"
                    aria-label="Back to properties"
                    title="Back to page overview"
                    onClick={() => select('')}
                  >
                    {pages.find((p) => p.slug === page)?.title || page}
                  </button>
                  {ancestors.map((item) => (
                    <span key={item.key}>
                      <ChevronRight size={13} />
                      <button
                        type="button"
                        title={item.label}
                        onClick={() => select(item.key)}
                      >
                        {item.label}
                      </button>
                    </span>
                  ))}
                </nav>
              )}
              {(!embedded || tab !== 'theme') && (
                <h2>
                  {embedded &&
                    tab === 'structure' &&
                    (!native || !ancestors.length) && (
                      <button
                        type="button"
                        className="ds-back-overview"
                        aria-label="Back to properties"
                        title="Back to properties"
                        onClick={() => select('')}
                      >
                        <ArrowLeft size={16} />
                      </button>
                    )}
                  {embedded && native && active ? (
                    <span className="studio-object-heading">
                      <span title={active.label}>
                        {active.label || panelTitle}
                      </span>
                      {active.label &&
                        active.label.toLowerCase() !==
                          panelTitle.toLowerCase() && (
                          <small>{panelTitle}</small>
                        )}
                    </span>
                  ) : (
                    panelTitle
                  )}
                </h2>
              )}
              {!state ? (
                <p>Loading project design…</p>
              ) : (
                <>
                  {tab === 'connect' && (
                    <Connect
                      page={page}
                      pageTitle={
                        pages.find((p) => p.slug === page)?.title || page
                      }
                      dirty={dirty}
                      version={state.version}
                      edit={(d) => {
                        edit(d);
                        setFromAi(true);
                        setTab('theme');
                      }}
                    />
                  )}
                  {tab === 'theme' && (
                    <>
                      {embedded && <>{layout}</>}
                      {(header || footer) && (
                        <div
                          className="ds-quick"
                          role="group"
                          aria-label="Shared layout"
                        >
                          {header && (
                            <button
                              type="button"
                              onClick={() => select(header.key)}
                            >
                              <LayoutTemplate size={16} />
                              Header &amp; logo
                            </button>
                          )}
                          {footer && (
                            <button
                              type="button"
                              onClick={() => select(footer.key)}
                            >
                              <PanelBottom size={16} /> Footer
                            </button>
                          )}
                        </div>
                      )}
                      {embedded ? (
                        <details className="studio-site-style">
                          <summary>
                            <Paintbrush size={16} />
                            Site styles
                            <span aria-hidden="true">
                              {[
                                visible.theme.accent || '#225e55',
                                visible.theme.background || '#ffffff',
                                visible.theme.heading || '#122d35',
                                visible.theme.color || '#1f2937',
                              ].map((background, i) => (
                                <i key={i} style={{ background }} />
                              ))}
                            </span>
                            <ChevronDown size={15} />
                          </summary>
                          <Looks
                            global
                            style={visible.theme}
                            onChange={(theme) =>
                              editVisible({ ...visible, theme })
                            }
                          />
                        </details>
                      ) : (
                        <Looks
                          global
                          style={visible.theme}
                          onChange={(theme) =>
                            editVisible({ ...visible, theme })
                          }
                        />
                      )}
                      <h2>Tools</h2>
                      <div
                        className="ds-quick"
                        role="group"
                        aria-label="More tools"
                      >
                        {embedded && (
                          <>
                            <button
                              type="button"
                              title="Insert or manage linked components"
                              onClick={() => {
                                setPick({ component: '' });
                                setTab('components');
                              }}
                            >
                              <Blocks size={16} /> Reusable blocks
                            </button>
                          </>
                        )}

                        <button
                          onClick={() => {
                            setSelected('');
                            setFilter('motion');
                            setTab('structure');
                          }}
                        >
                          <WandSparkles size={16} />
                          Animate
                        </button>
                        <button
                          onClick={() => {
                            setSelected('');
                            setFilter('svg');
                            setTab('structure');
                          }}
                        >
                          <Image size={16} />
                          Edit SVG
                        </button>
                        <button
                          onClick={() => {
                            const block = preset(5);
                            edit({
                              ...draft,
                              components: [...draft.components, block],
                              placements: [
                                ...draft.placements,
                                {
                                  id: uid(),
                                  component: block.id,
                                  scope: page,
                                  slot: 'start',
                                },
                              ],
                            });
                            setPick({
                              component: block.id,
                              block: block.blocks[0].id,
                            });
                            setTab('components');
                          }}
                        >
                          <CodeXml size={16} />
                          Add JavaScript
                        </button>
                        {embedded && (
                          <button
                            type="button"
                            onClick={() => {
                              resetSelection();
                              setTab('history');
                            }}
                          >
                            <History size={16} />
                            History
                          </button>
                        )}
                      </div>
                      {Object.keys(draft.theme).length > 0 && (
                        <button
                          className="ds-row"
                          onClick={() => edit({ ...draft, theme: {} })}
                        >
                          <RotateCcw size={14} />
                          Reset site theme
                        </button>
                      )}
                    </>
                  )}
                  {branding && (
                    <>
                      <div
                        className="identity-scope"
                        role="group"
                        aria-label="Apply to"
                      >
                        {brandOptions.map(([id, label]) => (
                          <button
                            type="button"
                            key={id}
                            aria-pressed={currentBrandScope === id}
                            onClick={() => chooseScope(id)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <Branding
                        key={page + ':' + isFooter + ':' + currentBrandScope}
                        footer={isFooter}
                        selected={active}
                        selectedLink={footerLink}
                        resetPage={
                          localBrand && currentBrandScope === page
                            ? () => {
                                edit({
                                  ...draft,
                                  rules: draft.rules.filter(
                                    (r) =>
                                      r.scope !== page ||
                                      !brandKeys.has(r.target),
                                  ),
                                });
                                chooseScope(undefined);
                              }
                            : undefined
                        }
                        page={page}
                        pages={pages}
                        data={ctx.data}
                        items={items}
                        edit={editVisible}
                        busy={busy || !!stale}
                        design={visible}
                        scope={currentBrandScope}
                      />
                    </>
                  )}
                  {native
                    ? native(
                        <Group
                          label="Animation & template overrides"
                          open={false}
                        >
                          {elementTools}
                        </Group>,
                      )
                    : elementTools}
                  {tab === 'components' && (
                    <Library
                      linkData={ctx.data}
                      design={visible}
                      edit={editVisible}
                      scope={scope}
                      scopeOptions={scopeOptions}
                      items={items}
                      page={page}
                      pick={pick}
                      setPick={(next) => {
                        setSelected('');
                        setPick(next);
                      }}
                    />
                  )}
                  {tab === 'history' && (
                    <>
                      {changes}
                      <p>
                        Preview a version or compare two designs before
                        restoring.
                      </p>
                      {state.history.length > 0 && (
                        <button
                          className="ds-row ds-compare"
                          disabled={busy}
                          onClick={() =>
                            previewRevision(state.history[0].version, true)
                          }
                        >
                          <Columns2 size={16} />
                          Compare versions
                        </button>
                      )}
                      <div className="ds-inline">
                        <button onClick={download} disabled={!!validation}>
                          <Download size={14} />
                          Download
                        </button>
                        <label className="ds-file">
                          <Upload size={14} />
                          Import
                          <input
                            type="file"
                            accept=".json"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              if (!f) return;
                              e.target.value = '';
                              try {
                                if (f.size > designLimit * 6)
                                  throw Error('This file is too large.');
                                const file = JSON.parse(await f.text());
                                if (
                                  file.format !== 'studio-design' ||
                                  file.template !==
                                    ctx.data['site:template'].value
                                )
                                  throw Error(
                                    'Choose a design from the same base template.',
                                  );
                                edit(validateDesign(file.design));
                              } catch (e) {
                                setError((e as Error).message);
                              }
                            }}
                          />
                        </label>
                      </div>
                      <Group label={'Saved revisions · ' + state.version}>
                        <strong aria-current="true">
                          Current revision {state.version}
                        </strong>
                        {state.history.map((h) => (
                          <button
                            key={h.version}
                            className="ds-revision"
                            disabled={busy}
                            onClick={() => previewRevision(h.version)}
                          >
                            <strong>
                              {h.version
                                ? 'Revision ' + h.version
                                : 'Original design'}
                            </strong>
                            <small>
                              {h.author} · {new Date(h.saved).toLocaleString()}
                            </small>
                          </button>
                        ))}
                      </Group>
                      <button
                        className="ds-row"
                        disabled={busy}
                        onClick={() => previewRevision(null)}
                      >
                        Reset to original template
                      </button>
                      {preview?.compare ? (
                        <VersionComparison
                          ctx={ctx}
                          pages={pages}
                          page={page}
                          current={state}
                          start={preview}
                          blocked={restoreBlocked}
                          load={async (version) =>
                            (
                              await request<{ design: Design }>({
                                action: 'revision',
                                revision: version,
                              })
                            ).design
                          }
                          close={() => setPreview(undefined)}
                          save={restoreSelected}
                        />
                      ) : (
                        preview && (
                          <RevisionPreview
                            ctx={ctx}
                            page={page}
                            revision={preview}
                            current={state}
                            blocked={restoreBlocked}
                            compare={() =>
                              setPreview({ ...preview, compare: true })
                            }
                            close={() => setPreview(undefined)}
                            download={() => downloadDesign(preview.design)}
                            restore={() => {
                              edit(preview.design);
                              setPreview(undefined);
                            }}
                          />
                        )
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </aside>
    );
  };
  const selection =
    tab === 'structure'
      ? selected
      : tab === 'components'
        ? pick.instance ||
          draft.placements.find((x) => x.component === pick.component)?.id ||
          ''
        : '';
  // The canvas lives in its own document. Route both keyboard surfaces through
  // the same history, including redo when undo restored the saved snapshot.
  function handleHistory(e: KeyboardEvent) {
    if ((e.target as Element)?.closest?.('.studio-tutorial')) return;
    if (
      e.defaultPrevented ||
      preview ||
      !(e.metaKey || e.ctrlKey) ||
      e.altKey ||
      busy ||
      stale ||
      review
    )
      return;
    const key = e.key.toLowerCase();
    if (key === 's' && dirty) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!validation) reviewChanges();
      return;
    }
    if (
      (key !== 'z' && key !== 'y') ||
      (e.target as Element)?.closest?.(
        'input,textarea,select,math-field,[contenteditable=true],[role=textbox],.studio-picker',
      )
    )
      return;
    const redo = key === 'y' || e.shiftKey;
    if (!(redo ? future : past).length) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    undo(redo);
  }
  useEffect(() => {
    if (
      !embedded ||
      mode !== 'design' ||
      (!past.length && !future.length && !dirty)
    )
      return;
    window.addEventListener('keydown', handleHistory, true);
    return () => window.removeEventListener('keydown', handleHistory, true);
  });
  const clipboard = useCanvasClipboard(ctx.userId);
  const canvasId = JSON.stringify([
    ctx.projectId,
    ctx.data['site:template']?.value,
    ctx.data['site:appearance']?.value,
  ]);
  const [multiPanel, setMultiPanel] = useState<ReactNode>(null);
  const withChanges = (changes: Parameters<QuickTools['batch']>[0]): Design => {
    const nextRules = new Map(
      draft.rules.filter((r) => r.scope === page).map((r) => [r.target, r]),
    );
    const placements = [...draft.placements];
    for (const { target, instance, patch: incomingPatch } of changes) {
      let patch = incomingPatch;
      // The inspector and direct edits must update the same label. Keep
      // geometry on the link, while the header owns menu content and order.
      const owner = !instance && navOwner(target);
      if (owner && owner === header?.key && patch.text !== undefined) {
        const label = patch.text.trim();
        const row = nextRules.get(owner) ?? {target:owner, scope:page};
        const source: NavEntry[] = row.navigation ?? pageRules(draft,page).get(owner)?.navigation ?? lucaNavigation(ctx.data);
        const rename = <T extends NavEntry,>(entry:T):T =>
          partAttributes(owner,'nav',entry.id)['data-template-key'] === target
            ? {...entry,label} : entry;
        if (label) nextRules.set(owner,{...row,navigation:source.map(entry =>
          'links' in entry ? {...rename(entry),links:entry.links.map(rename)} : rename(entry)
        )});
        patch = {...patch,text:undefined};
      }
      if (!instance && patch.textHeading !== undefined && items.some(it => it.key === target && it.footerPart)) {
        patch = {...patch,footerHeading:patch.textHeading,textHeading:undefined};
      }
      if (instance) {
        const index = placements.findIndex((p) => p.id === instance);
        if (index < 0) continue;
        const p = placements[index],
          overrides = { ...p.overrides };
        const local = overrides[target];
        const next = change(local || {}, patch);
        if (
          next.groupId === null &&
          !draft.components
            .find((c) => c.id === p.component)
            ?.blocks.find((b) => b.id === target)?.groupId
        )
          delete next.groupId;
        if (patch.style) next.style = change(local?.style || {}, patch.style);
        if (Object.keys(next).length) overrides[target] = next;
        else delete overrides[target];
        placements[index] = { ...p, overrides };
      } else {
        const current = nextRules.get(target);
        const next = change<Rule>(current || { target, scope: page }, patch);
        // Only keep a null override when it masks an inherited group.
        if (
          next.groupId === null &&
          !draft.rules.some(
            (r) =>
              r.target === target &&
              r.scope !== page &&
              matchesScope(r.scope, page) &&
              r.groupId,
          )
        )
          delete next.groupId;
        if (patch.style) next.style = change(current?.style || {}, patch.style);
        if (patch.headingStyle)
          next.headingStyle = change(
            current?.headingStyle || {},
            patch.headingStyle,
          );
        if (Object.keys(next).length > 2) nextRules.set(target, next);
        else nextRules.delete(target);
      }
    }
    const rules = [
      ...draft.rules.filter((r) => r.scope !== page),
      ...nextRules.values(),
    ];
    return { ...draft, rules, placements };
  };
  const batch: QuickTools['batch'] = (changes) => {
    if (!changes.length || busy || stale || review) return;
    setScope(page);
    edit(withChanges(changes));
  };
  const draftActions = !review && dirty && fromAi && (
    <div className="unified-actions">
      <button
        title="Undo design change"
        aria-label="Undo design change"
        disabled={!past.length || busy}
        onClick={() => undo()}
      >
        <RotateCcw size={15} />
      </button>
      <button
        title="Redo design change"
        aria-label="Redo design change"
        disabled={!future.length || busy}
        onClick={() => undo(true)}
      >
        <RotateCw size={15} />
      </button>
      <button
        disabled={busy}
        onClick={() => {
          if (state && confirm('Discard this design draft?')) load(state);
        }}
      >
        Discard
      </button>
      <button
        className="ds-primary"
        disabled={!dirty || busy || !!validation || stale}
        onClick={reviewChanges}
      >
        Review changes
      </button>
    </div>
  );
  const renderedRules = useMemo(
    () => pageRules(visible, page),
    [visible, page],
  );
  if (children)
    return children({
      canvas,
      customNav: !!(header && renderedRules.get(header.key)?.navigation),
      quick:
        !state || busy || stale || review || ctx.locked
          ? undefined
          : {
              items,
              page,
              rules: renderedRules,
              linkData: ctx.data,
              draft: visible,
              batch,
              clipboard,
              prose: fromAi ? undefined : ctx.liveCanvas?.prose,
              stageText: (change, active) =>
                stageTyping(
                  change ? withChanges([change]) : active ? draft : undefined,
                ),
              finishText: (change, prior, seen) => {
                const { target, instance, patch } = change;
                textSession.current = seen
                  ? {
                      target,
                      instance,
                      heading: patch.textHeading !== undefined,
                      page,
                      seen,
                    }
                  : undefined;
                setScope(page);
                edit(
                  withChanges([change]),
                  prior
                    ? withChanges([{ target, instance, patch: prior }])
                    : draft,
                );
              },
              canvasId,
              notify: setNotice,
              commit: (next, keepSelection) => {
                validateDesign(next);
                if (!keepSelection) {
                  resetSelection();
                  setTab('theme');
                }
                setScope(page);
                editVisible(next);
              },
              selectionPanel: setMultiPanel,
              apply: (target, patch, instance) =>
                batch([{ target, patch, instance }]),
            },
      headerKey: header?.key,
      footerKey: footer?.key,
      sidebarTheme: visible.theme,
      sidebarLocked: !state || busy || !!stale || !!review,
      setSiteSidebar: (value) => {
        if (!state || stale || review) return;
        const theme = { ...visible.theme };
        if (value) theme.sidebarAppearance = value;
        else delete theme.sidebarAppearance;
        editVisible({ ...visible, theme });
      },
      undoDesign:
        past.length && !busy && !review && !stale ? () => undo() : undefined,
      saveDesign:
        automatic &&
        dirty &&
        !saving &&
        !busy &&
        !review &&
        !stale &&
        !validation
          ? () => void saveDesign()
          : undefined,
      redoDesign:
        future.length && !busy && !review && !stale
          ? () => undo(true)
          : undefined,
      designBar: (
        <div className="ds index-design-bar">
          {warnings}
          {draftActions}
        </div>
      ),
      selected: selection,
      selectedBlock: tab === 'components' ? pick.block : undefined,
      automatic,
      saving,
      dirty,
      busy,
      select,
      selectLayer,
      switchPage,
      resetSelection,
      reviewing: !!review,
      leaveReview: () => setReview(undefined),
      backup: older ? 'saved' : backup,
      properties: (layout, changes, pageElement) => (
        <div className="ds unified-design" data-dirty={dirty}>
          {warnings}
          {!review && multiPanel
            ? multiPanel
            : properties(layout, changes, pageElement)}
          {draftActions}
        </div>
      ),
    });
  return createPortal(
    <dialog
      className="ds"
      aria-label="Template designer"
      ref={dialog}
      data-dirty={dirty}
      onCancel={(e) => {
        e.preventDefault();
        quit();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          if (dirty && !busy && !validation && !review) reviewChanges();
        }
        if (
          (e.ctrlKey || e.metaKey) &&
          e.key.toLowerCase() === 'z' &&
          !(e.target as Element).closest('input,textarea')
        ) {
          e.preventDefault();
          undo(e.shiftKey);
        }
      }}
    >
      <div className="ds-shell">
        <header className="ds-top">
          <button
            aria-label="Back to page editor"
            title="Back to page editor"
            onClick={quit}
          >
            <ArrowLeft size={17} />
            <span className="ds-editor-label">Page editor</span>
          </button>
          <div className="ds-brand">
            <LayoutTemplate size={19} />
            Template
            <small>{dirty ? 'Draft' : 'v' + (state?.version ?? '…')}</small>
          </div>
          <ToolPicker
            name="Preview page"
            value={page}
            onChange={switchPage}
            options={pageItems.map(([value, label]) => ({ value, label }))}
          />
          <div className="ds-spacer" />
          {!review && (
            <button
              className="ds-ai-open"
              aria-pressed={tab === 'connect'}
              onClick={() => setTab(tab === 'connect' ? 'theme' : 'connect')}
            >
              <Bot size={17} />
              Connect AI
            </button>
          )}
          <button
            disabled={!past.length || busy}
            title="Undo template edit"
            onClick={() => undo()}
          >
            <RotateCcw size={16} />
          </button>
          <button
            disabled={!future.length || busy}
            title="Redo template edit"
            onClick={() => undo(true)}
          >
            <RotateCw size={16} />
          </button>
          {review ? (
            <button disabled={busy} onClick={() => setReview(undefined)}>
              Keep editing
            </button>
          ) : (
            <button
              className="ds-primary"
              onClick={reviewChanges}
              disabled={busy || !dirty || !!validation || stale}
            >
              Review changes
            </button>
          )}
        </header>
        {warnings}
        <div className="ds-layout">
          {properties()}
          <DesignPreview
            data={data}
            ctx={ctx}
            page={page}
            select={select}
            selected={selection}
          />
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
