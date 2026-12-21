'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Box,
  Clapperboard,
  Expand,
  LayoutGrid,
  Music2,
  Check,
  Copy,
  FileText,
  GripVertical,
  Play,
  Images,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { apiProjectId, practiceId, projectFetch } from './project-api';
import { uploadMedia } from './upload-media';
import { mediaTypes } from './media-format';
import type { useInsertDrag } from './editor/insert-drag';
import type { InsertDestination } from './document/operations';
import { useMediaThumbnail } from './media-thumbnails';
import { PdfReader } from './pdf-reader';
import './media-library.css';

export type LibraryFile = {
  name: string;
  url: string;
  alt: string;
  kind: 'image' | 'pdf' | 'video' | 'audio' | 'model';
  type: string;
  folder: string;
  archived: boolean;
  fields: string[];
  created: number;
  bytes: number;
  version: number;
  published: boolean;
};
const categories = [
  { kind: 'image', label: 'Images', singular: 'image', icon: Images },
  { kind: 'video', label: 'Videos', singular: 'video', icon: Clapperboard },
  { kind: 'audio', label: 'Audio', singular: 'audio', icon: Music2 },
  { kind: 'pdf', label: 'PDFs', singular: 'PDF', icon: FileText },
  { kind: 'model', label: '3D models', singular: '3D model', icon: Box },
] as const;
const views = [
  'Active files',
  'Uploaded files',
  'Template files',
  'Unused files',
  'Archived files',
] as const;
const categoryFor = (kind?: string) => categories.find((c) => c.kind === kind);
const accepts = (kind?: string) =>
  Object.entries(mediaTypes)
    .filter(
      ([, type]) =>
        !kind ||
        (kind === 'pdf'
          ? type === 'application/pdf'
          : type.startsWith(kind + '/')),
    )
    .map(([extension]) => '.' + extension)
    .join(',');

type Options = {
  label?: string;
  initialUrl?: string;
  action?: string;
  kind?: string;
  disabled?: boolean;
  drag?: ReturnType<typeof useInsertDrag>;
  onUse: (item: LibraryFile, destination?: InsertDestination) => void;
};
async function request(update?: LibraryFile) {
  const res = await projectFetch(
    '/api/media-library',
    update
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(update),
        }
      : { cache: 'no-store' },
  );
  const data = (await res.json()) as { items: LibraryFile[]; error?: string };
  if (!res.ok) throw Error(data.error || 'Could not load project files.');
  return data.items as LibraryFile[];
}

function PreviewImage({
  kind,
  url,
  selected = false,
}: {
  kind: 'video' | 'pdf';
  url: string;
  selected?: boolean;
}) {
  const card = useRef<HTMLSpanElement>(null);
  const cover = useMediaThumbnail(kind, url, selected ? undefined : card);
  const Icon = kind === 'video' ? Clapperboard : FileText;
  return (
    <span ref={card} className="ml-cover">
      {cover ? (
        <img src={cover} draggable={false} alt="" />
      ) : selected && cover === undefined ? (
        <small role="status">Loading preview…</small>
      ) : (
        <Icon size={32} aria-hidden />
      )}
      {kind === 'video' && cover && (
        <span className="ml-play">
          <Play size={12} fill="currentColor" aria-hidden />
        </span>
      )}
    </span>
  );
}

export function LibraryButton(options: Options) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={options.disabled}
        className="library-open"
        onClick={() => setOpen(true)}
        title="Media library"
        aria-haspopup="dialog"
      >
        <Images size={16} />
        {options.label || 'Media library'}
      </button>
      {open &&
        createPortal(
          <Library {...options} close={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}
function Library({
  onUse,
  drag,
  action = 'Insert on page',
  initialUrl,
  kind,
  disabled,
  close,
}: Options & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<LibraryFile[]>([]);
  const [item, select] = useState<LibraryFile>();
  const [query, search] = useState('');
  const [view, filter] = useState<string>(views[0]);
  const [category, setCategory] = useState<LibraryFile['kind']>();
  const active = categoryFor(kind || category);
  const [reading, setReading] = useState(false);
  const pdfUrl = item?.kind === 'pdf' ? item.url : undefined;
  const expanded = reading && !!pdfUrl;
  const backButton = useRef<HTMLButtonElement>(null);
  const previewButton = useRef<HTMLButtonElement>(null);

  function showReader(open: boolean) {
    setReading(open);
    requestAnimationFrame(() =>
      (open ? backButton : previewButton).current?.focus(),
    );
  }

  const [folder, setFolder] = useState('');
  const [busy, progress] = useState('Loading files…');
  const [error, report] = useState('');
  const [copied, copy] = useState(false);
  const [over, hover] = useState(false);
  const matches = (x: LibraryFile) => !kind || x.kind === kind;
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    let active = true;
    request()
      .then((rows) => {
        if (active) {
          setItems(rows);
          const target=initialUrl && rows.find(x=>x.url===initialUrl && matches(x));
          if(target){
            if(target.archived) filter('Archived files');
            setCategory(target.kind);select(target);
          } else select(
            rows.find(
              (x) => !x.archived && matches(x) && (kind || x.kind === 'image'),
            ),
          );
        }
      })
      .catch((e) => active && report(e.message))
      .finally(() => active && progress(''));
    return () => {
      active = false;
      d.close();
    };
  }, []);
  const options = items.filter(matches);
  const folders = [
    ...new Set(options.map((x) => x.folder).filter(Boolean)),
  ].sort();
  const visible = options.filter(
    (x) =>
      x.archived === (view === 'Archived files') &&
      (!folder || x.folder === folder) &&
      (!active || x.kind === active.kind) &&
      (view !== 'Uploaded files' || x.url.startsWith('/api/media/')) &&
      (view !== 'Template files' || x.url.startsWith('/templates/')) &&
      (view !== 'Unused files' || !x.fields.length) &&
      [x.name, x.alt, x.url, x.folder, ...x.fields]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const original = items.find((x) => x.url === item?.url);
  const dirty =
    !!item &&
    (item.name !== original?.name ||
      item.alt !== original.alt ||
      item.folder !== original.folder);
  function pick(x?: LibraryFile) {
    if (dirty && !window.confirm('Discard unsaved file details?')) return;
    copy(false);
    select(x);
    report('');
  }
  function reset() {
    search('');
    filter(views[0]);
    setReading(false);
    setCategory(undefined);
    setFolder('');
  }
  async function save(file: LibraryFile, use = false) {
    progress('Saving…');
    report('');
    try {
      const rows = await request(file);
      setItems(rows);
      const saved = rows.find((x) => x.url === file.url)!;
      if (file.archived !== original?.archived) setReading(false);
      select(file.archived === original?.archived ? saved : undefined);
      if (use) {
        onUse(saved);
        close();
      }
    } catch (e) {
      report((e as Error).message);
    } finally {
      progress('');
    }
  }
  function useFile(x: LibraryFile) {
    if (busy || disabled || x.archived) return;
    if (dirty && item?.url !== x.url) return;
    if (item?.url === x.url && dirty) {
      void save(item, true);
      return;
    }
    try {
      onUse(x);
      close();
    } catch (e) {
      report((e as Error).message);
    }
  }
  async function upload(files: File[]) {
    if (busy || !files.length || disabled) return;
    if (dirty && !window.confirm('Discard unsaved file details?')) return;
    const failures: string[] = [];
    let last = '';
    report('');
    try {
      for (const [i, file] of files.entries()) {
        try {
          if (
            kind &&
            !accepts(kind)
              .split(',')
              .includes('.' + file.name.split('.').pop()?.toLowerCase())
          )
            throw Error('Choose a supported ' + active?.singular + ' file.');
          const title = 'Uploading ' + (i + 1) + ' of ' + files.length;
          progress(title);
          const result = await uploadMedia(file, (v) =>
            progress(title + ' · ' + v + '%'),
          );
          last = result.url;
        } catch (e) {
          failures.push(file.name + ' — ' + (e as Error).message);
        }
      }
      const rows = await request();
      setItems(rows);
      const added = rows.find((x) => x.url === last && matches(x));
      if (added) {
        reset();
        if (added.kind === category) setCategory(category);
        copy(false);
        select(added);
      }
      report(failures.join(' '));
    } catch (e) {
      report((e as Error).message);
    } finally {
      progress('');
    }
  }
  function dismiss() {
    if (!dirty || window.confirm('Discard unsaved file details?')) close();
  }
  const icon = (x: LibraryFile) => {
    const Icon = categoryFor(x.kind)?.icon || FileText;
    if (x.kind === 'image')
      return <img loading="lazy" draggable={false} src={x.url} alt="" />;
    if (x.kind === 'pdf' || x.kind === 'video')
      return <PreviewImage key={x.url} url={x.url} kind={x.kind} />;
    return <Icon size={32} aria-hidden />;
  };
  const allowDrag =
    !!drag && !disabled && !busy && !dirty && view !== 'Archived files';
  function startDrag(
    event: React.PointerEvent<HTMLButtonElement>,
    file: LibraryFile,
  ) {
    const dialog = ref.current;
    if (!drag || !allowDrag || file.archived || !dialog) return;
    const button = event.currentTarget;
    const grid = button.parentElement!;
    const scrollTop = grid.scrollTop;
    drag.start(event, file.kind, file.name, {
      thumbnail: button.querySelector('img')?.src,
      // Hiding the backdrop alone leaves the page inert. Close the native
      // dialog without unmounting the picker, preserving filters and focus.
      revealCanvas: () => dialog.close(),
      finish: (target) => {
        if (!dialog.isConnected) return;
        if (target) {
          try {
            onUse(file, target);
            close();
            return;
          } catch (e) {
            report((e as Error).message);
          }
        }
        dialog.showModal();
        grid.scrollTop = scrollTop;
        button.focus({ preventScroll: true });
      },
    });
  }
  return (
    <dialog
      className="studio-library"
      aria-label="Media library"
      ref={ref}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        if (expanded) showReader(false);
        else dismiss();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        hover(true);
      }}
      onDragLeave={(e) => {
        if (
          !(e.relatedTarget instanceof Node) ||
          !e.currentTarget.contains(e.relatedTarget)
        )
          hover(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        hover(false);
        void upload(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="ml-head">
        <span className="ml-mark">
          <Images size={21} />
        </span>
        <div>
          <h2>Media library</h2>
          <small>
            {apiProjectId()===practiceId
              ? (item?.alt && !dirty ? 'Choose Insert on page to use your image.' : 'Add Alt text and choose Save details.')
              : (kind ? active?.label : 'This project') + ' · ' + options.filter((x) => !x.archived).length + ' files'}
          </small>
        </div>
        <input
          hidden
          ref={input}
          type="file"
          multiple
          aria-label="Choose library files"
          accept={accepts(active?.kind)}
          onChange={(e) => {
            void upload(Array.from(e.target.files || []));
            e.target.value = '';
          }}
        />
        {apiProjectId()!==practiceId && <button
          className="ml-primary"
          disabled={!!busy || disabled}
          onClick={() => input.current?.click()}
        >
          <Upload size={16} />
          Upload{active ? ' ' + active.singular : ''}
        </button>}
        <button aria-label="Close media library" onClick={dismiss}>
          <X size={18} />
        </button>
      </div>
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="ml-body">
        <div className="ml-browser">
          {expanded ? (
            <>
              <div className="ml-reader-heading">
                <button ref={backButton} onClick={() => showReader(false)}>
                  <ArrowLeft size={16} />
                  Back to files
                </button>
                <strong>{item?.name}</strong>
              </div>
              <div className="ml-reader">
                <PdfReader src={pdfUrl} title={item?.name || 'PDF preview'} />
              </div>
            </>
          ) : (
            <>
              <div className="ml-filters">
                <div className="ml-search">
                  <Search size={16} />
                  <input
                    aria-label="Search media"
                    placeholder="Search files, descriptions or pages"
                    value={query}
                    onChange={(e) => {
                      search(e.target.value);
                      if (!dirty) select(undefined);
                    }}
                  />
                </div>
                <select
                  aria-label="Library view"
                  disabled={dirty}
                  value={view}
                  onChange={(e) => {
                    filter(e.target.value);
                    pick();
                  }}
                >
                  {views.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
                {folders.length > 0 && (
                  <select
                    aria-label="Filter by folder"
                    value={folder}
                    onChange={(e) => {
                      setFolder(e.target.value);
                      if (!dirty) select(undefined);
                    }}
                  >
                    <option value="">All folders</option>
                    {folders.map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </select>
                )}
              </div>
              {!kind && (
                <div role="group" aria-label="Media type" className="ml-tabs">
                  {[
                    { kind: undefined, label: 'All', icon: LayoutGrid },
                    ...categories,
                  ].map(({ kind: key, label, icon: Icon }) => (
                    <button
                      key={label}
                      aria-pressed={category === key}
                      disabled={dirty}
                      onClick={() => {
                        if (category === key) return;
                        setCategory(key);
                        if (key && item?.kind !== key) pick();
                      }}
                    >
                      <Icon size={16} aria-hidden />
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <div className="ml-grid" key={active?.kind || 'all'}>
                {visible.map((x) => (
                  <button
                    key={x.url}
                    title={allowDrag ? 'Drag onto canvas · ' + x.name : x.name}
                    aria-pressed={item?.url === x.url}
                    data-library-drag={allowDrag || undefined}
                    onPointerDown={(e) => startDrag(e, x)}
                    onDragStart={(e) => e.preventDefault()}
                    onClick={(e) => {
                      if (!allowDrag || !e.detail || !drag?.suppress.current) pick(x);
                    }}
                    onDoubleClick={() => {
                      if (!drag?.suppress.current) useFile(x);
                    }}
                  >
                    <span className="ml-thumb" data-kind={x.kind}>
                      {icon(x)}
                      {allowDrag && (
                        <span className="ml-grip" aria-hidden>
                          <GripVertical size={16} />
                        </span>
                      )}
                    </span>
                    <strong>{x.name}</strong>
                    <small>
                      {x.kind === 'model' ? '3D MODEL' : x.kind.toUpperCase()}
                      {x.folder ? ' · ' + x.folder : ''}
                    </small>
                  </button>
                ))}
                {!busy && !visible.length && (
                  <div className="ml-empty">
                    <Images size={38} />
                    <strong>
                      {active && !query && !folder && view === views[0]
                        ? 'No ' +
                          (active.kind === 'pdf'
                            ? 'PDFs'
                            : active.label.toLowerCase()) +
                          ' yet'
                        : options.length
                          ? 'No matching files'
                          : 'Drop your first file here'}
                    </strong>
                    {options.length ? (
                      <button
                        disabled={dirty}
                        onClick={() => {
                          reset();
                          pick();
                        }}
                      >
                        Clear filters
                      </button>
                    ) : (
                      <small>
                        Choose Upload or drag files from your computer.
                      </small>
                    )}
                  </div>
                )}
              </div>
              <small>
                {view === 'Archived files'
                  ? 'Restore a file to use it again.'
                  : dirty
                    ? 'Save file details to continue.'
                    : drag
                      ? 'Drag a file onto the canvas · Double-click to insert'
                      : 'Drop files here to upload · Double-click a file to insert it'}
              </small>
            </>
          )}
        </div>
        <aside>
          {item ? (
            <>
              {item.kind === 'pdf' ? (
                !expanded && (
                  <button
                    className="ml-document"
                    ref={previewButton}
                    onClick={() => showReader(true)}
                    aria-label="Preview PDF"
                  >
                    <span className="ml-preview">
                      <PreviewImage
                        key={item.url}
                        kind="pdf"
                        url={item.url}
                        selected
                      />
                    </span>
                    <span>
                      <Expand size={15} />
                      Preview PDF
                    </span>
                  </button>
                )
              ) : (
                <div className="ml-preview" data-kind={item.kind}>
                  {item.kind === 'audio' ? (
                    <audio controls preload="none" src={item.url} />
                  ) : item.kind === 'video' ? (
                    <video
                      controls
                      playsInline
                      preload="metadata"
                      src={item.url}
                    />
                  ) : (
                    icon(item)
                  )}
                </div>
              )}
              <small>
                {item.type}{' '}
                {item.bytes
                  ? ' · ' +
                    (item.bytes < 1048576
                      ? Math.ceil(item.bytes / 1024) + ' KB'
                      : (item.bytes / 1048576).toFixed(1) + ' MB')
                  : ''}
              </small>
              <label>
                File name
                <input
                  value={item.name}
                  maxLength={180}
                  onChange={(e) => select({ ...item, name: e.target.value })}
                />
              </label>
              {item.kind === 'image' && (
                <label>
                  Alt text
                  <input
                    value={item.alt}
                    placeholder="Describe the image"
                    maxLength={1000}
                    onChange={(e) => select({ ...item, alt: e.target.value })}
                  />
                </label>
              )}
              <label>
                Folder
                <input
                  list="studio-media-folders"
                  maxLength={80}
                  value={item.folder}
                  placeholder="Create or choose a folder"
                  onChange={(e) => select({ ...item, folder: e.target.value })}
                />
              </label>
              <datalist id="studio-media-folders">
                {folders.map((f) => (
                  <option value={f} key={f} />
                ))}
              </datalist>
              {dirty && (
                <button
                  disabled={!!busy || !item.name.trim()}
                  onClick={() => void save(item)}
                >
                  <Check size={15} />
                  Save details
                </button>
              )}
              <small className="ml-used">
                {item.fields.length
                  ? 'Referenced in ' +
                    item.fields.map((x) => x.replace(/^layout:/, '')).join(', ')
                  : 'No saved references'}
              </small>
              <div className="ml-actions">
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(item.url);
                      copy(true);
                    } catch {
                      report('Copy this URL manually: ' + item.url);
                    }
                  }}
                >
                  <Copy size={14} />
                  {copied ? 'Copied' : 'Copy URL'}
                </button>
                <button
                  title="Existing links keep working"
                  disabled={!!busy || disabled}
                  onClick={() =>
                    void save({ ...item, archived: !item.archived })
                  }
                >
                  {item.archived ? (
                    <ArchiveRestore size={14} />
                  ) : (
                    <Archive size={14} />
                  )}
                  {item.archived ? 'Restore' : 'Archive'}
                </button>
              </div>
              {!item.archived && (
                <button
                  className="ml-primary"
                  disabled={disabled || !!busy}
                  onClick={() => useFile(item)}
                >
                  {action}
                </button>
              )}
            </>
          ) : (
            <div className="ml-empty">
              <Images size={28} />
              <small>Choose a file to see its details.</small>
            </div>
          )}
        </aside>
      </div>
      {over && <div className="ml-drop">Drop to upload</div>}
    </dialog>
  );
}
