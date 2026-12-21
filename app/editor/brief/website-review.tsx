import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  FileCode2,
  Globe,
  Layers,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { ReviewConflicts } from '../conflict-review';
import type { Choices, Conflict } from '../../document/merge-review';
import { ToolPicker } from '../pickers';
import { api, type Link, type WebsiteDraft } from './api';
import './website-review.css';

type Details = WebsiteDraft & {
  token: string;
  stale?: boolean;
  conflicts?: string[];
  overlaps?: Conflict[];
  keys: number;
  files: { name: string; size: number }[];
  removed: string[];
  data: Record<string, { value: string }>;
};

function codeFiles(data: Details['data']) {
  const scripts: { name: string; text: string }[] = [];
  const visit = (v: unknown, path: string) => {
    if (!v || typeof v !== 'object') return;
    for (const [k, val] of Object.entries(v)) {
      if (
        typeof val === 'string' &&
        [
          'javascript',
          'customJs',
          'html',
          'customHtml',
          'markup',
          'css',
          'customCss',
        ].includes(k) &&
        val.trim()
      )
        scripts.push({ name: path + ' / ' + k, text: val });
      else if (typeof val === 'object') visit(val, path + ' / ' + k);
    }
  };
  for (const [key, row] of Object.entries(data))
    if (key.startsWith('layout:') || key.startsWith('site:')) {
      try {
        visit(JSON.parse(row.value), key);
      } catch {
        /* Plain text fields have no code tree. */
      }
    }
  return scripts;
}

export function WebsiteReview({
  link,
  close,
  complete,
  resume,
}: {
  link: Link;
  close: () => void;
  complete: () => void;
  resume: () => void;
}) {
  const initial = link.website!;
  const modal = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Details>();
  const [page, choose] = useState('home');
  const [error, fail] = useState('');
  const [busy, wait] = useState(true);
  const [name, rename] = useState(initial.name);
  const [templateName, renameTemplate] = useState(initial.templateName ?? '');
  const [copyName, setCopyName] = useState(
    initial.name.slice(0, 70) + ' (copy)',
  );
  const [confirm, ask] = useState(false);
  const [reload, again] = useState(0);
  const [original, compare] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const current = draft ?? initial;
  const create = current.kind === 'project',
    template = current.kind === 'template';
  const code = useMemo(() => (draft ? codeFiles(draft.data) : []), [draft]);
  const [index, pick] = useState(0);
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    let open = true;
    void api<Details>('mcp-links', { action: 'review-website', id: link.id })
      .then((r) => {
        if (open) {
          setDraft(r);
          choose('home');
          pick(0);
          compare(false);
        }
      })
      .catch((e) => {
        if (open) fail(e.message);
      })
      .finally(() => {
        if (open) wait(false);
      });
    return () => {
      open = false;
    };
  }, [link.id, reload]);
  async function decide(
    discard: boolean,
    recovery?: 'copy-website' | 'merge-website',
    choices?: Choices,
  ) {
    if (discard && !confirm) {
      ask(true);
      return;
    }
    wait(true);
    fail('');
    try {
      const result = await api<{ id?: string; templateId?: string }>(
        'mcp-links',
        {
          action: recovery ?? (discard ? 'discard-website' : 'approve-website'),
          id: link.id,
          draft: current.id,
          revision: current.revision,
          token: draft?.token,
          choices,
          name:
            recovery === 'copy-website' ? copyName : create ? name : undefined,
          templateName: current.templateName ? templateName : undefined,
        },
      );
      if (recovery === 'merge-website') {
        setDraft(undefined);
        again((v) => v + 1);
        return;
      }
      if (discard) {
        complete();
        return;
      }
      location.assign(
        result.id
          ? '/?studio=1&project=' + encodeURIComponent(result.id)
          : '/workspace',
      );
    } catch (e) {
      fail((e as Error).message);
      wait(false);
      if (choices) throw e;
    }
  }
  const heading = create
    ? 'Create website'
    : template
      ? 'Save template'
      : 'Apply changes';
  const [before, setBefore] = useState<Details['data']>();
  useEffect(() => {
    if (current.kind !== 'edit' || !draft) return;
    let open = true;
    void api<{ values: Record<string, string> }>('export')
      .then(({ values }) => {
        if (open)
          setBefore(
            Object.fromEntries(
              Object.entries(values).map(([k, value]) => [k, { value }]),
            ),
          );
      })
      .catch(() => {});
    return () => {
      open = false;
    };
  }, [current.kind, draft]);
  const display = original ? before : draft?.data;
  const send = () => {
    if (display)
      frame.current?.contentWindow?.postMessage(
        { type: 'prion-preview-data', page, data: display },
        location.origin,
      );
  };
  return (
    <dialog
      ref={modal}
      className="nb-dialog nb-site-review"
      aria-label="Review website draft"
      onCancel={close}
    >
      <div className="nb-review-head">
        {template ? <Layers /> : <Globe />}
        <div>
          <small>
            {create
              ? 'New website'
              : template
                ? 'Team template'
                : 'Update current website'}{' '}
            · {link.name}
          </small>
          <h2>{current.name}</h2>
        </div>
        <button
          className="nb-icon"
          onClick={close}
          aria-label="Close website review"
        >
          <X />
        </button>
      </div>
      <div className="nb-review-body">
        <div className="nb-site-canvas">
          {display ? (
            <iframe
              key={page + '-' + String(original) + '-' + reload}
              title="Proposed website"
              ref={frame}
              src="/studio-preview"
              onLoad={send}
            />
          ) : (
            <p>{busy ? 'Opening preview…' : 'Preview unavailable'}</p>
          )}
        </div>
        <div className="nb-site-info">
          <div className="nb-site-summary">
            <b>
              {current.pages.length}{' '}
              {current.pages.length === 1 ? 'page' : 'pages'}
            </b>{' '}
            · {current.uploads} {current.uploads === 1 ? 'upload' : 'uploads'}
          </div>
          <ToolPicker
            id="review-page"
            name="Preview page"
            value={page}
            onChange={(slug) => {
              choose(slug);
              compare(false);
            }}
            options={current.pages.map((slug) => ({
              value: slug,
              label: slug === 'home' ? 'Home' : '/' + slug,
            }))}
          />
          {before && (
            <div className="nb-site-toggle">
              {[true, false].map((v) => (
                <button
                  key={String(v)}
                  aria-pressed={original === v}
                  onClick={() => compare(v)}
                >
                  {v ? 'Original' : 'Proposed'}
                </button>
              ))}
            </div>
          )}
          <p>
            {template
              ? 'This adds a reusable template to the team library. The current project stays unchanged.'
              : create
                ? 'This creates a separate project. Your current site stays unchanged.'
                : 'Approval updates the saved website for everyone.'}
          </p>
          {create && (
            <label>
              Website name
              <input
                maxLength={80}
                value={name}
                disabled={busy}
                onChange={(e) => {
                  rename(e.target.value);
                  fail('');
                }}
              />
            </label>
          )}
          {current.templateName && (
            <label>
              {template ? 'Template name' : 'Also save as team template'}
              <input
                maxLength={80}
                value={templateName}
                disabled={busy}
                onChange={(e) => {
                  renameTemplate(e.target.value);
                  fail('');
                }}
              />
            </label>
          )}
          <small>
            Saved on server · {new Date(current.updatedAt).toLocaleString()}
          </small>
          {!!draft?.removed.length && (
            <p role="alert">Removes {draft.removed.join(', ')}</p>
          )}
          {!!draft?.files.length && (
            <details>
              <summary>Uploaded files</summary>
              {draft.files.map((f, i) => (
                <p key={i}>
                  {f.name} · {Math.ceil(f.size / 1024)} KB
                </p>
              ))}
            </details>
          )}
          {!!code.length && (
            <details>
              <summary>
                <FileCode2 />
                Review code ({code.length})
              </summary>
              <p>Inspect custom scripts before approving.</p>
              <ToolPicker
                id="review-code"
                name="Code block"
                value={String(index)}
                onChange={(v) => pick(Number(v))}
                options={code.map((item, i) => ({
                  value: String(i),
                  label: item.name,
                }))}
              />
              <pre>{code[index]?.text}</pre>
            </details>
          )}
          {draft?.stale && (
            <>
              <h3>The original site changed</h3>
              {draft.overlaps?.length ? (
                <ReviewConflicts
                  items={draft.overlaps}
                  revision={draft.token}
                  disabled={busy}
                  proposal
                  onResolve={(choices) =>
                    decide(false, 'merge-website', choices)
                  }
                />
              ) : draft.conflicts?.length ? (
                <p role="alert">
                  Changes overlap in {draft.conflicts.join(', ')}. Keep both
                  versions by creating a new project.
                </p>
              ) : (
                <button
                  className="nb-primary"
                  disabled={busy}
                  onClick={() => void decide(false, 'merge-website')}
                >
                  Merge and review changes
                </button>
              )}
              <label>
                New project name
                <input
                  value={copyName}
                  maxLength={80}
                  onChange={(e) => setCopyName(e.target.value)}
                />
              </label>
              <button
                disabled={busy || !copyName.trim()}
                onClick={() => void decide(false, 'copy-website')}
              >
                Save draft as new project
              </button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button
            disabled={busy}
            onClick={() => {
              wait(true);
              fail('');
              ask(false);
              again((v) => v + 1);
            }}
          >
            <RotateCcw /> Refresh draft
          </button>
          {confirm ? (
            <div>
              <p>Discard this proposal and its pending uploads?</p>
              <button
                className="nb-danger"
                disabled={busy}
                onClick={() => void decide(true)}
              >
                Confirm discard
              </button>
              <button onClick={() => ask(false)}>Cancel</button>
            </div>
          ) : (
            <div className="nb-site-actions">
              {!draft?.stale && (
                <button
                  className="nb-primary"
                  disabled={
                    busy ||
                    !draft ||
                    !!error ||
                    (create && !name.trim()) ||
                    (!!current.templateName && !templateName.trim())
                  }
                  onClick={() => void decide(false)}
                >
                  <Check />
                  {heading}
                </button>
              )}
              <button disabled={busy} onClick={resume}>
                Continue with MCP
              </button>
              <button
                className="nb-danger"
                disabled={busy}
                onClick={() => void decide(true)}
              >
                <Trash2 />
                Discard draft
              </button>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
