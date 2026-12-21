import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  FileText,
  Frame,
  Image as Picture,
  MousePointer2,
  Play,
  Search,
  Type,
  X,
  Shapes,
  Film,
  Music,
  EyeOff,
} from 'lucide-react';
import type { StudioController } from './use-studio-controller';
import type { CanvasNode } from '../canvas-schema';
import { editorImageURL } from '../editor-image';
import { VectorGraphic } from '../vector-graphic';

const icon = {
  text: Type,
  image: Picture,
  section: Frame,
  button: MousePointer2,
  video: Film,
  audio: Music,
  pdf: FileText,
  shape: Shapes,
};
function name(n: CanvasNode) {
  const label =
    n.name ||
    n.title ||
    n.linkLabel ||
    n.alt ||
    (n.vector ? 'SVG graphic' : n.kind);
  return label.slice(0, 1).toUpperCase() + label.slice(1);
}
function Thumbnail({
  item,
  childrenOf,
}: {
  item: CanvasNode;
  childrenOf: Map<string, CanvasNode[]>;
}) {
  const candidates = [item],
    seen = new Set<string>();
  for (const n of candidates) {
    if (seen.has(n.id)) continue;
    seen.add(n.id);
    if (n.vector) return <VectorGraphic vector={n.vector} label="" />;
    if (n.kind === 'image' && n.src && /^\/api\/media\//.test(n.src))
      return <img loading="lazy" src={editorImageURL(n.src, 160)} alt="" />;
    const nested = childrenOf.get(n.id);
    if (nested) candidates.push(...nested.filter((x) => !x.hidden));
  }
  const Icon = icon[item.kind as keyof typeof icon] || Frame;
  return <Icon size={17} />;
}

export function SectionBrowser({
  controller,
  parent,
}: {
  controller: StudioController;
  parent?: CanvasNode;
}) {
  const { current, disabled } = controller.document;
  const [all, showAll] = useState(false),
    [query, setQuery] = useState(''),
    [search, showSearch] = useState(false);
  const childrenOf = new Map<string, CanvasNode[]>();
  for (const id of current.order) {
    const n = controller.layers.layerNodes.get(id);
    if (!n || n.deleted) continue;
    const parent = n.parentId || '';
    if (!childrenOf.has(parent)) childrenOf.set(parent, []);
    childrenOf.get(parent)!.push(n);
  }
  const list = childrenOf.get(parent?.id || '') || [];
  if (!list.length) return null;
  const q = query.trim().toLowerCase();
  const candidates = list.slice();
  if (q) {
    // Include nested objects without making users navigate the layer tree.
    const seen = new Set<string>();
    for (const n of candidates) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      const children = childrenOf.get(n.id);
      if (children) candidates.push(...children);
    }
  }
  const matches = q
    ? candidates.filter((n) =>
        [name(n), n.kind, n.title, n.alt, n.linkLabel, n.vector && 'SVG'].some(
          (field) => field && field.toLowerCase().includes(q),
        ),
      )
    : list;
  const max = parent ? 3 : 5;
  const expanded = all || !!q;
  const title = parent ? 'Inside this section' : 'On this page';
  function visit(n: CanvasNode) {
    controller.selection.select(n.id);
    const doc = controller.stage.artboard.current?.ownerDocument || document;
    const frame = doc.querySelector<HTMLIFrameElement>(
      '.nb-frame iframe[title="Website canvas"]',
    );
    const target = (
      frame?.contentDocument || controller.stage.artboard.current
    )?.querySelector<HTMLElement>('[data-layer-id="' + CSS.escape(n.id) + '"]');
    target?.scrollIntoView({
      block:
        target.offsetHeight >
        (target.ownerDocument.documentElement.clientHeight || 0)
          ? 'start'
          : 'center',
      inline: 'nearest',
    });
  }
  return (
    <section className="section-browser" aria-label={title}>
      <div className="section-browser-head">
        <strong>{title}</strong>
        <span>{list.length}</span>
        {(!parent ||
          list.length > max ||
          list.some((n) => childrenOf.has(n.id))) && (
          <button
            type="button"
            aria-pressed={search}
            aria-label={search ? 'Close search' : 'Search sections and objects'}
            title={search ? 'Close search' : 'Search sections and objects'}
            onClick={() => {
              showSearch(!search);
              setQuery('');
            }}
          >
            {search ? <X size={16} /> : <Search size={16} />}
          </button>
        )}
      </div>
      {search && (
        <input
          type="search"
          autoFocus
          placeholder={
            parent ? 'Search this section' : 'Search sections and objects'
          }
          aria-label={parent ? 'Search this section' : 'Search this page'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              showSearch(false);
              setQuery('');
            }
          }}
        />
      )}
      {matches.slice(0, expanded ? undefined : max).map((n) => (
        <button
          key={n.id}
          type="button"
          className="section-browser-row"
          disabled={disabled}
          onClick={() => visit(n)}
          title={'Edit ' + name(n)}
        >
          <span className="section-browser-thumb" data-kind={n.kind} aria-hidden="true">
            <Thumbnail item={n} childrenOf={childrenOf} />
          </span>
          <span className="section-browser-label">
            {name(n)}
            {q && n.parentId && n.parentId !== parent?.id && (
              <small>
                {controller.layers.layerNodes.get(n.parentId)?.name}
              </small>
            )}
          </span>
          {n.hidden && <EyeOff size={14} aria-label="Hidden" />}
          {(n.scene || n.track) && (
            <span className="section-browser-motion" title="Animation timeline">
              <Play size={11} fill="currentColor" />
            </span>
          )}
          <ChevronRight size={15} aria-hidden="true" />
        </button>
      ))}
      {!matches.length && <small>No matching sections or objects</small>}
      {!q && list.length > max && (
        <button
          type="button"
          className="section-browser-more"
          aria-expanded={all}
          onClick={() => showAll(!all)}
        >
          {all ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
          {all ? 'Show fewer' : 'Show all ' + list.length}
        </button>
      )}
    </section>
  );
}
