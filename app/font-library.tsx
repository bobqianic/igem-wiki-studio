import { GoogleBrowser } from './google-font-browser';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  CaseSensitive,
  Eye,
  EyeOff,
  Pencil,
  Pin,
  Search,
  Upload,
  X,
  Check,
} from 'lucide-react';
import { loadFonts, updateFonts, useFonts } from './font-store';
import './font-library.css';

// A canvas selection may scroll out of view and lose its toolbar during
// reflow. Keep the open dialog with the canvas until the user closes it.
const FontDialog = createContext<((open: boolean) => void) | null>(null);

export function CanvasFontDialog({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <FontDialog.Provider value={setOpen}>
      {children}
      {open && createPortal(<FontLibrary close={() => setOpen(false)} />, document.body)}
    </FontDialog.Provider>
  );
}

export function FontLibraryButton({
  compact = false,
  workspace = false,
}: {
  compact?: boolean;
  workspace?: boolean;
}) {
  const openDialog = useContext(FontDialog);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={compact ? 'manage-fonts' : 'library-action manage-fonts'}
        aria-label="Manage fonts"
        title="Manage fonts across all projects"
        onClick={() => (openDialog ?? setOpen)(true)}
      >
        <CaseSensitive size={compact ? 18 : 20} />
        {!compact && (workspace ? 'Font library' : 'Fonts')}
      </button>
      {open &&
        createPortal(
          <FontLibrary close={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}

function FontLibrary({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const fonts = useFonts();
  const [query, search] = useState('');
  const [filter, setFilter] = useState('All');
  const [google, browse] = useState(false);
  const [busy, working] = useState(false);
  const [error, report] = useState('');
  const [pending, setPending] = useState<{
    label: string;
    file?: File;
    id?: string;
  }>();
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    loadFonts().catch((e) => report(e.message));
    return () => el.close();
  }, []);
  const visible = fonts.filter(
    (f) =>
      (filter === 'All' ||
        (filter === 'Hidden'
          ? f.hidden
          : filter === 'Pinned'
            ? f.pinned
            : filter === 'Google'
              ? f.origin === 'Google Fonts'
              : f.origin === filter)) &&
      (f.label + ' ' + f.category + ' ' + f.origin)
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  async function save(action: Record<string, unknown>, file?: File) {
    working(true);
    report('');
    try {
      if (file) {
        if (!file.size || file.size > 8 * 1024 * 1024)
          throw Error('Choose a font up to 8 MB.');
        try {
          await new FontFace(
            'StudioUploadPreview',
            await file.arrayBuffer(),
          ).load();
        } catch {
          throw Error(
            'This file could not be opened as a font. Try another file.',
          );
        }
      }
      await updateFonts(action, file);
      if (file || action.action === 'rename') {
        setFilter('Uploaded');
        search('');
        setPending(undefined);
      }
    } catch (e) {
      report(
        e instanceof Error ? e.message : 'Font settings could not be saved.',
      );
    } finally {
      working(false);
    }
  }
  return (
    <dialog
      className="font-library"
      ref={dialog}
      aria-labelledby="font-library-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="font-library-head">
        <div>
          <h2 id="font-library-title">Font library</h2>
          <p>Shared by all projects and templates</p>
        </div>
        <button
          type="button"
          onClick={close}
          disabled={busy}
          aria-label="Close font library"
        >
          <X size={19} />
        </button>
      </div>
      <div className="font-source" role="group" aria-label="Font source">
        <button
          type="button"
          disabled={busy}
          aria-pressed={!google}
          onClick={() => browse(false)}
        >
          Workspace fonts
        </button>
        <button
          type="button"
          disabled={busy}
          aria-pressed={google}
          onClick={() => {
            report('');
            browse(true);
          }}
        >
          Google Fonts
        </button>
      </div>
      {google ? (
        <GoogleBrowser working={working} />
      ) : (
        <>
          <div className="font-library-tools">
            <label>
              <Search size={16} />
              <input
                type="search"
                aria-label="Search fonts"
                placeholder="Search fonts or styles"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <input
              hidden
              ref={upload}
              type="file"
              aria-label="Font file"
              accept=".ttf,.otf,.woff,.woff2"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) {
                  report('');
                  setPending({
                    label: file.name
                      .replace(/\.[^.]+$/, '')
                      .replace(/[-_]+/g, ' ')
                      .slice(0, 64),
                    file,
                  });
                }
              }}
            />
            <button
              className="font-primary"
              type="button"
              disabled={busy}
              title="TTF, OTF, WOFF or WOFF2 up to 8 MB"
              onClick={() => upload.current?.click()}
            >
              <Upload size={15} /> Upload font
            </button>
          </div>
          {pending && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void save(
                  { action: 'rename', id: pending.id, label: pending.label },
                  pending.file,
                );
              }}
            >
              <label>
                Font name
                <input
                  autoFocus
                  aria-label="Font name"
                  value={pending.label}
                  required
                  maxLength={64}
                  onChange={(e) =>
                    setPending({ ...pending, label: e.target.value })
                  }
                />
              </label>
              <button
                className="font-primary"
                disabled={busy || !pending.label.trim()}
              >
                <Check size={15} />
                {pending.file ? 'Add font' : 'Save name'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPending(undefined);
                  report('');
                }}
                disabled={busy}
              >
                Cancel
              </button>
              {pending.file && (
                <p>
                  Only upload fonts you can share with your team and embed on a
                  website.
                </p>
              )}
            </form>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="font-filters" aria-label="Filter fonts">
            {[
              'All',
              'Pinned',
              'Google',
              'Uploaded',
              'Bundled',
              'Device',
              'Hidden',
            ].map((f) => (
              <button
                type="button"
                key={f}
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
              >
                {f}
              </button>
            ))}
          </div>
          <div className="font-list">
            {visible.map((f) => (
              <div className="font-row" key={f.id}>
                <div>
                  <strong style={{ fontFamily: f.family }}>{f.label}</strong>
                  <small>
                    {f.origin} · {f.category}
                    {f.hidden ? ' · Hidden' : ''}
                  </small>
                </div>
                <span style={{ fontFamily: f.family }} aria-hidden="true">
                  Aa Bb 123
                </span>
                {f.origin === 'Uploaded' && (
                  <button
                    type="button"
                    disabled={busy}
                    title="Rename"
                    aria-label={'Rename ' + f.label}
                    onClick={() => {
                      report('');
                      setPending({ label: f.label, id: f.id });
                    }}
                  >
                    <Pencil size={15} />
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={!!f.pinned}
                  title={f.pinned ? 'Unpin' : 'Pin to top'}
                  aria-label={(f.pinned ? 'Unpin ' : 'Pin ') + f.label}
                  onClick={() =>
                    save({ action: 'pinned', id: f.id, value: !f.pinned })
                  }
                >
                  <Pin size={16} />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  title={f.hidden ? 'Show in menus' : 'Hide from menus'}
                  aria-label={(f.hidden ? 'Show ' : 'Hide ') + f.label}
                  onClick={() =>
                    save({ action: 'hidden', id: f.id, value: !f.hidden })
                  }
                >
                  {f.hidden ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            ))}
            {!visible.length && (
              <p className="font-empty">
                {query
                  ? 'No matching fonts'
                  : filter === 'Pinned'
                    ? 'Pin a font to put it first in every font menu.'
                    : filter === 'Uploaded'
                      ? 'Upload a TTF, OTF, WOFF or WOFF2 file up to 8 MB.'
                      : 'No fonts here yet.'}
              </p>
            )}
          </div>
          <p className="font-library-note">
            Hidden fonts stay in existing designs. Device fonts depend on what
            visitors have installed.
          </p>
        </>
      )}
    </dialog>
  );
}
