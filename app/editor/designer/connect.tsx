import { AiLinkDialog } from '../../ai-link-dialog';
import { ToolPicker } from '../pickers';
import { useState, useEffect } from 'react';
import { Link2, ArrowRight } from 'lucide-react';
import { projectFetch } from '../../project-api';
import type { Design } from '../../document/template-design';
type Connection = {
  id: string;
  name: string;
  mine: boolean;
  mode: string;
  expiresAt: number | null;
  pending?: number;
};
async function call<T>(body?: object) {
  const response = await projectFetch(
    '/api/mcp-links',
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : { cache: 'no-store' },
  );
  const json = (await response.json()) as T & { error?: string };
  if (!response.ok) throw Error(json.error || 'Connection unavailable.');
  return json as T;
}
export function Connect({
  page,
  pageTitle,
  dirty,
  version,
  edit,
}: {
  page: string;
  pageTitle: string;
  dirty: boolean;
  version: number;
  edit: (d: Design) => void;
}) {
  const [links, setLinks] = useState<Connection[]>(),
    [id, select] = useState(''),
    [open, setOpen] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const result = await call<{ links: Connection[] }>();
        if (active) setLinks(result.links);
      } catch (e) {
        if (active) setError((e as Error).message);
      }
    };
    void refresh();
    const interval = setInterval(refresh, 4000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);
  const available =
    links?.filter((l) => l.mode === 'template' && l.mine && l.pending) || [];
  const link = available.find((l) => l.id === id) || available[0];
  const run = async (action: () => Promise<void>) => {
    setError('');
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ds-connect">
      <button className="ds-primary" onClick={() => setOpen(true)}>
        <Link2 size={15} /> MCP connections
      </button>
      <AiLinkDialog
        open={open}
        onOpenChange={setOpen}
        page={page}
        pageTitle={pageTitle}
      />
      {error && <p role="alert">{error}</p>}
      {link && (
        <>
          {available.length > 1 && (
            <ToolPicker
              name="Template connection"
              value={link.id}
              disabled={busy}
              onChange={select}
              options={available.map((l) => ({
                value: l.id,
                label:
                  l.name +
                  ' · ' +
                  (l.expiresAt === null
                    ? 'Never expires'
                    : new Date(l.expiresAt).toLocaleString()),
              }))}
            />
          )}
          <section>
            <strong>Saved proposal</strong>
            {dirty ? (
              <p>
                Finish or discard your current draft before opening another one.
              </p>
            ) : link.pending ? (
              <>
                <p>
                  The draft can include scripts in isolated blocks. Review it
                  before applying.
                </p>
                <button
                  className="ds-primary"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const result = await call<{
                        version: number;
                        design: Design;
                      }>({ action: 'template-draft', id: link.id });
                      if (version !== result.version)
                        throw Error(
                          'Refresh this design before opening a newer draft.',
                        );
                      edit(result.design);
                    })
                  }
                >
                  Open AI draft <ArrowRight size={14} />
                </button>
              </>
            ) : null}
          </section>
        </>
      )}
    </div>
  );
}
