'use client';
import { Layers, RotateCcw } from 'lucide-react';
import { ToolPicker } from './editor/pickers';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import type { Blocks } from './content';
import type { Project, Projects } from './project-api';
import { pageCatalog } from './custom-pages';

type Status = {
  theme: string;
  version: number;
  rollback: null | { id: number; theme: string; created: number };
};
export function TemplateChangeDialog({
  project,
  templates,
  onClose,
  onChanged,
}: {
  project: Project;
  templates: NonNullable<Projects['templates']>;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [selected, setSelected] = useState('');
  const [preview, setPreview] = useState<{
    token: string;
    data: Blocks;
  } | null>(null);
  const [page, setPage] = useState('home');
  const [width, setWidth] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth <= 550 ? 390 : 1200,
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [ready, setReady] = useState(false),
    [reviewed, setReviewed] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const request = useCallback(
    async (body: Record<string, unknown>) => {
      const response = await fetch('/api/template-change', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, id: project.id }),
      });
      const result = (await response.json()) as Status & {
        token: string;
        data: Blocks;
        error?: string;
      };
      if (!response.ok)
        throw Error(result.error || 'Could not change template.');
      return result;
    },
    [project.id],
  );
  useEffect(() => {
    let alive = true;
    request({ action: 'status' })
      .then((result) => {
        if (alive) {
          setStatus(result);
          setSelected(result.theme === 'blank' ? '' : result.theme);
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [request]);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        event.origin !== location.origin ||
        event.source !== frame.current?.contentWindow
      )
        return;
      if (event.data?.type === 'prion-preview-ready') setReady(true);
      if (event.data?.type === 'prion-preview-rendered') setReviewed(true);
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, []);
  // Preserve the selected layout breakpoint even in a narrow dialog.
  useEffect(() => {
    const surface = frame.current?.parentElement;
    if (!surface) return;
    const observer = new ResizeObserver(([entry]) => {
      const fit = Math.min(1, entry.contentRect.width / width);
      if (fit > 0) surface.style.setProperty('--preview-fit', String(fit));
    });
    observer.observe(surface);
    return () => observer.disconnect();
  }, [preview, width]);
  useEffect(() => {
    if (ready && preview)
      frame.current?.contentWindow?.postMessage(
        { type: 'prion-preview-data', data: preview.data, page },
        location.origin,
      );
  }, [ready, preview, page]);
  async function act(action: 'preview' | 'apply' | 'rollback') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await request({
        action,
        templateId: selected,
        token: preview?.token,
        changeId: status?.rollback?.id,
        version: status?.version,
      });
      if (action === 'preview') {
        setStatus(result);
        setReady(false);
        setReviewed(false);
        setPreview({ token: result.token, data: result.data });
      } else {
        onChanged();
        onClose();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change template.');
      if (action === 'apply') {
        setPreview(null);
        setReviewed(false);
      }
    } finally {
      setBusy(false);
    }
  }
  const name = (id: string) => templates.find((t) => t.id === id)?.name || id;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        className="studio-dialog library-dialog template-change-dialog"
        data-preview={preview ? 'true' : undefined}
        showCloseButton={!busy}
      >
        <DialogTitle>
          <Layers size={19} />
          <span>Change template · {project.name}</span>
        </DialogTitle>
        <DialogDescription>
          Save your drafts first. Your pages, layouts, logo and custom CSS stay
          in place.
        </DialogDescription>
        {templates.length ? (
          <div className="template-change-controls">
            <label htmlFor="preview-template">
              Template
              <ToolPicker
                id="preview-template"
                name="Template"
                value={selected}
                placeholder="Choose a template"
                disabled={busy || !status}
                onChange={(id) => {
                  setSelected(id);
                  setPreview(null);
                  setReady(false);
                  setReviewed(false);
                }}
                options={templates
                  .filter((t) => t.id !== 'blank')
                  .map((t) => ({
                    value: t.id,
                    label: t.name,
                    hint: t.id === status?.theme ? 'Current' : undefined,
                  }))}
              />
            </label>
            <button
              className={preview ? undefined : 'studio-primary'}
              disabled={
                busy || !status || !selected || selected === status.theme
              }
              onClick={() => void act('preview')}
            >
              {busy ? 'Working…' : 'Preview template'}
            </button>
            {preview && (
              <>
                <label htmlFor="preview-page">
                  Page
                  <ToolPicker
                    id="preview-page"
                    name="Page"
                    value={page}
                    onChange={setPage}
                    options={[
                      { value: 'home', label: 'Home' },
                      ...pageCatalog(preview.data)
                        .filter((p) => p.slug !== 'home')
                        .map((p) => ({ value: p.slug, label: p.title })),
                    ]}
                  />
                </label>
                <label htmlFor="preview-viewport">
                  Viewport
                  <ToolPicker
                    id="preview-viewport"
                    name="Viewport"
                    value={String(width)}
                    onChange={(value) => setWidth(Number(value))}
                    options={[
                      { value: '1200', label: 'Desktop' },
                      { value: '768', label: 'Tablet' },
                      { value: '390', label: 'Mobile' },
                    ]}
                  />
                </label>
              </>
            )}
          </div>
        ) : (
          <p>
            No other template styles are available. Your current design is
            unchanged.
          </p>
        )}
        {error && (
          <p role="alert" className="library-error">
            {error}
          </p>
        )}
        {preview && (
          <div className="template-change-preview">
            <iframe
              key={preview.token}
              ref={frame}
              src="/studio-preview"
              title="Template change preview"
              style={{ width }}
            />
          </div>
        )}
        {status?.rollback && (
          <div className="template-change-rollback">
            <button disabled={busy} onClick={() => void act('rollback')}>
              <RotateCcw size={15} /> Roll back to {name(status.rollback.theme)}
            </button>
            <small>
              Restore the previous style and keep recent content edits.
            </small>
          </div>
        )}
        {preview && (
          <div className="template-change-footer">
            <small>
              If a teammate saves changes, preview again before applying.
            </small>
            <button
              className="studio-primary"
              disabled={busy || !reviewed}
              onClick={() => void act('apply')}
            >
              Apply previewed template
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
