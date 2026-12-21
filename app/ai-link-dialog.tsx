'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  Copy,
  Link2,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { McpDetails, type McpExpiry, EditMcpAccess, type AccessLink, accessLabels, accessDescription, WorkspacePermission, McpAccessPicker, type McpMode } from './mcp-access';
import { projectFetch } from './project-api';

type AiLink = AccessLink & {
  id: string;
  mode: McpMode;
  page: string | null;
  name: string;
  createdBy: string;
  createdAt: number;
  disconnected?: boolean;
  lastUsedAt: number | null;
  mine: boolean;
  canCopy: boolean;
};
// Setup steps refer to the link; Claude Code also gets a ready command.
const clients: {
  id: string;
  label: string;
  steps: string[];
  command?: (url: string) => string;
}[] = [
  {
    id: 'claude',
    label: 'Claude',
    steps: [
      'Open Settings → Connectors → Add custom connector.',
      'Paste the link as the server URL. No sign-in is needed.',
      'Enable the connector in a chat.',
    ],
  },
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    steps: [
      'In connector settings, turn on Developer mode (under Advanced).',
      'Create a connector with the link as its MCP server URL and no authentication.',
      'Select the connector in a chat.',
    ],
  },
  {
    id: 'code',
    label: 'Claude Code',
    steps: ['Run this command in a terminal to connect Claude Code.'],
    command: (url) => `claude mcp add --transport http prion-wiki "${url}"`,
  },
  {
    id: 'other',
    label: 'Other',
    steps: [
      'Add the link as a Streamable HTTP MCP server. No other authentication is required.',
    ],
  },
];
const when = (time: number) =>
  new Date(time).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  });

/** Create, copy and revoke MCP links that let an external AI edit this project. */
export function AiLinkDialog({
  open,
  onOpenChange,
  page,
  pageTitle,onTemplate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  page: string;
  pageTitle: string;onTemplate?:()=>void;
}) {
  const [links, setLinks] = useState<AiLink[] | null>(null);
  const [editing, edit] = useState<string | null>(null);
  const [view, setView] = useState<'mine' | 'team'>('mine');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('Claude');
  const [scope, setScope] = useState<'project' | 'page'>('project');
  const [days, setDays] = useState<McpExpiry>(7);
  const [mode, setMode] = useState<McpMode>('standard');
  const [workspaceTools,setWorkspaceTools]=useState(false);
  const canLimitPage = mode === 'standard' || mode === 'readonly';
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [client, setClient] = useState('claude');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [revoking, setRevoking] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const response = await projectFetch('/api/mcp-links', {
        cache: 'no-store',
      });
      const result = (await response.json()) as {
        links?: AiLink[];
        error?: string;
      };
      if (!response.ok) throw Error(result.error);
      setLinks((result.links || []).filter(l=>!l.disconnected));
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : 'Could not load AI links.',
      );
    }
  }, []);
  useEffect(() => {
    if (open) void load();
  }, [open, load]);
  useEffect(() => { setConfirmation(null); }, [mode, name, scope, days, workspaceTools]);
  // Closing forgets revealed links and resets the dialog.
  function close(next: boolean) {
    if (!next) {
      setUrls({});
      setExpanded(null);
      setFresh(null);
      setCreating(false);
      setError('');
      setRevoking(null);
      edit(null);
      setView('mine');
      setDays(7);
      setLinks(null);
      setMode('standard');
      setConfirmation(null);
    }
    onOpenChange(next);
  }
  async function post<T>(body: object): Promise<T | null> {
    setBusy(true);
    setError('');
    try {
      const response = await projectFetch('/api/mcp-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = (await response.json()) as T & { error?: string };
      if (!response.ok) throw Error(result.error);
      return result;
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Request failed.');
      return null;
    } finally {
      setBusy(false);
    }
  }
  async function urlFor(link: AiLink) {
    if (urls[link.id]) return urls[link.id];
    const result = await post<{ url: string }>({
      action: 'reveal',
      id: link.id,
    });
    if (result) setUrls((all) => ({ ...all, [link.id]: result.url }));
    return result?.url;
  }
  async function copy(key: string, text: string | undefined) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(
        () => setCopied((current) => (current === key ? '' : current)),
        1600,
      );
    } catch {
      setError('Copy failed. Open the setup steps and copy the link there.');
    }
  }
  const mine = (links || []).filter((l) => l.mine);
  const showForm = creating || (links !== null && !mine.length);
  const guide = clients.find((c) => c.id === client)!;
  const revokeControls = (link: AiLink) =>
    revoking === link.id ? (
      <span className="ai-connect-confirm">
        <button
          type="button"
          className="is-danger"
          disabled={busy}
          onClick={async () => {
            const result = await post<{ links: AiLink[] }>({
              action: 'revoke',
              id: link.id,
            });
            if (result) setLinks(result.links.filter(l=>!l.disconnected));
            setRevoking(null);
          }}
        >
          Revoke
        </button>
        <button type="button" onClick={() => setRevoking(null)}>
          Keep
        </button>
      </span>
    ) : (
      <button
        type="button"
        className="ai-connect-icon-button is-danger"
        title="Revoke: the link stops working immediately"
        aria-label={'Revoke ' + link.name}
        onClick={() => setRevoking(link.id)}
      >
        <Trash2 size={15} />
      </button>
    );
  const meta = (link: AiLink, withOwner = false) =>
    [
      withOwner ? (link.mine ? 'You' : link.createdBy) : null,
      accessLabels[link.mode],
      link.page ? 'Page: ' + link.page : 'Whole project',
      link.expiresAt === null ? 'Never expires' : 'expires ' + when(link.expiresAt),
      link.lastUsedAt ? 'last used ' + when(link.lastUsedAt) : 'not used yet',
    ]
      .filter(Boolean)
      .join(' · ');
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="ai-connect gap-0 p-0 sm:max-w-[560px]">
        <header className="ai-connect-head">
          <span className="ai-connect-icon" aria-hidden="true">
            <Bot size={20} />
          </span>
          <div>
            <DialogTitle>Connect an AI</DialogTitle>
            <DialogDescription>
              Choose what your AI can do. Anyone with a private MCP link has
              its current permissions. You can change access at any time.
            </DialogDescription>
          </div>
        </header>
        {onTemplate&&<button type="button" className="ds-connect-template" onClick={()=>{close(false);onTemplate()}}><Bot size={16}/>Connect AI to the template →</button>}
        <div className="ai-connect-toolbar">
          <div className="ai-connect-view" role="tablist" aria-label="Links">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'mine'}
              onClick={() => setView('mine')}
            >
              Your links <span>{mine.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'team'}
              onClick={() => setView('team')}
            >
              Team <span>{links?.length ?? 0}</span>
            </button>
          </div>
          {view === 'mine' && !showForm && (
            <button
              type="button"
              className="ai-connect-new"
              onClick={() => {
                setMode('standard');
                setScope('project');
                setConfirmation(null);
                edit(null);
                setDays(7);
                setCreating(true);
                setFresh(null);
              }}
            >
              <Plus size={15} /> New link
            </button>
          )}
        </div>
        <div className="ai-connect-body">
          {view === 'mine' ? (
            <>
              {showForm && (
                <form
                  className="ai-connect-form"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    if (mode === 'developer' && !confirmation) {
                      const grant = await post<{ confirmation: string }>({ action: 'prepare-developer' });
                      if (grant) setConfirmation(grant.confirmation);
                      return;
                    }
                    const result = await post<{ url: string; link: AiLink }>({
                      action: 'create',
                      name,
                      days,
                      page: canLimitPage && scope === 'page' ? page : null,
                      mode, workspaceTools,
                      ...(mode === 'developer' ? { confirmation, confirmDeveloper: true } : {}),
                    });
                    if (!result) return;
                    setUrls((all) => ({
                      ...all,
                      [result.link.id]: result.url,
                    }));
                    setLinks((all) => [result.link, ...(all || [])]);
                    setExpanded(result.link.id);
                    setFresh(result.link.id);
                    setCreating(false);
                    setConfirmation(null);
                    setMode('standard');
                    void load();
                  }}
                >
                  {!confirmation && <>
                  <McpAccessPicker
                    mode={mode}
                    onChange={setMode}
                    disabled={busy}
                    advanced
                    pageOnly={scope === 'page'}
                  />
                  <McpDetails name={name} onName={setName} days={days} onDays={setDays} disabled={busy} />
                  {canLimitPage && <div className="ai-connect-field">
                    <span id="ai-connect-scope">Scope</span>
                    <div
                      className="ai-connect-segments"
                      role="radiogroup"
                      aria-labelledby="ai-connect-scope"
                    >
                      {(
                        [
                          ['project', 'Whole project'],
                          ['page', 'Only “' + pageTitle + '”'],
                        ] as const
                      ).map(([value, label]) => (
                        <label key={value}>
                          <input
                            type="radio"
                            name="ai-connect-scope"
                            checked={scope === value}
                            onChange={() => setScope(value)}
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                  </div>}
                  </>}
                  {(mode==='developer'||(mode==='standard'&&scope==='project')) && <WorkspacePermission value={workspaceTools} onChange={setWorkspaceTools}/>}
                  {mode === 'developer' && confirmation && (
                    <section className="ai-connect-developer" aria-label="Developer permissions" aria-live="polite">
                      <strong>{confirmation ? 'Confirm developer access' : 'Project source access'}</strong>
                      <p>This link can edit all pages and read and change this wiki’s template/component source. Anyone holding the link has these permissions until it expires or you revoke it.</p>
                      <p>Source edits are saved per project with rollback history and included in the next website-source ZIP. Design and Preview use those same project components. Source changes build automatically in the background, including the first override. Updates wait for saved edits and an idle editor; failed builds keep the current editor open.</p>
                      <p>Server files, credentials, build scripts and dependencies cannot be changed. Revoking a link stops access; saved edits remain.</p>
                      {confirmation && <p><b>Allow “{name}” developer access {days === 'never' ? 'with no expiry' : 'for ' + days + (days === 1 ? ' day' : ' days')}?</b></p>}
                    </section>
                  )}
                  <div className="ai-connect-actions">
                    {confirmation && <button type="button" disabled={busy} onClick={() => setConfirmation(null)}>Back</button>}
                    {mine.length > 0 && (
                      <button type="button" onClick={() => setCreating(false)}>
                        Cancel
                      </button>
                    )}
                    <button
                      className="ai-connect-primary"
                      disabled={busy || !name.trim()}
                    >
                      <Link2 size={16} />
                      {busy ? 'Working…' : mode === 'developer' ? (confirmation ? 'Confirm & create developer link' : 'Review developer access') : 'Create link'}
                    </button>
                  </div>
                </form>
              )}
              {mine.length > 0 && (
                <ul className="ai-connect-list">
                  {mine.map((link) => {
                    const url = urls[link.id];
                    const isOpen = expanded === link.id;
                    const command = url && guide.command?.(url);
                    return (
                      <li
                        key={link.id}
                        className={
                          (isOpen ? 'is-open' : '') +
                          (fresh === link.id ? ' is-fresh' : '')
                        }
                      >
                        <div className="ai-connect-row">
                          <span
                            className="ai-connect-avatar"
                            aria-hidden="true"
                          >
                            {link.name.slice(0, 1).toUpperCase()}
                          </span>
                          <div className="ai-connect-row-text">
                            <strong>
                              {link.name}
                              {fresh === link.id && <em>New</em>}
                            </strong>
                            <small>{meta(link)}</small>
                            {link.canChangeAccess && (
                              <button type="button" className="mcp-change" aria-expanded={editing === link.id}
                                onClick={() => {
                                  edit(editing === link.id ? null : link.id);
                                  setExpanded(null);
                                  setCreating(false);
                                }}>
                                {link.pausedProposal ? 'Edit connection (draft paused)' : 'Edit connection'}
                              </button>
                            )}
                          </div>
                          {link.canCopy ? (
                            <>
                              <button
                                type="button"
                                className="ai-connect-copy"
                                disabled={busy}
                                onClick={async () =>
                                  copy(link.id, await urlFor(link))
                                }
                              >
                                {copied === link.id ? (
                                  <Check size={14} />
                                ) : (
                                  <Copy size={14} />
                                )}
                                {copied === link.id ? 'Copied' : 'Copy link'}
                              </button>
                              <button
                                type="button"
                                className="ai-connect-icon-button ai-connect-toggle"
                                aria-expanded={isOpen}
                                aria-label={'Setup steps for ' + link.name}
                                title="Setup steps"
                                onClick={async () => {
                                  setExpanded(isOpen ? null : link.id);
                                  if (!isOpen) await urlFor(link);
                                }}
                              >
                                <ChevronDown size={16} />
                              </button>
                            </>
                          ) : (
                            <span
                              className="ai-connect-note"
                              title="Links created before this update cannot be shown again. Create a new link."
                            >
                              Can’t copy
                            </span>
                          )}
                          {revokeControls(link)}
                        </div>
                        {editing === link.id && link.canChangeAccess && (
                          <EditMcpAccess key={link.id + '-' + link.accessVersion + '-' + link.detailsVersion} link={link} refresh={load} cancel={() => edit(null)} />
                        )}
                        {isOpen && url && (
                          <div className="ai-connect-guide">
                            <div className="ai-connect-url">
                              <input
                                readOnly
                                aria-label={link.name + ' link'}
                                value={url}
                                onFocus={(e) => e.currentTarget.select()}
                              />
                            </div>
                            <div className="ai-connect-tabs" role="tablist">
                              {clients.map((c) => (
                                <button
                                  key={c.id}
                                  type="button"
                                  role="tab"
                                  aria-selected={client === c.id}
                                  onClick={() => setClient(c.id)}
                                >
                                  {c.label}
                                </button>
                              ))}
                            </div>
                            <ol className="ai-connect-steps">
                              {guide.steps.map((step) => (
                                <li key={step}>{step}</li>
                              ))}
                            </ol>
                            {command && (
                              <div className="ai-connect-url is-command">
                                <input
                                  readOnly
                                  aria-label="Terminal command"
                                  value={command}
                                  onFocus={(e) => e.currentTarget.select()}
                                />
                                <button
                                  type="button"
                                  className="ai-connect-copy"
                                  onClick={() =>
                                    void copy('cmd-' + link.id, command)
                                  }
                                >
                                  {copied === 'cmd-' + link.id ? (
                                    <Check size={14} />
                                  ) : (
                                    <Copy size={14} />
                                  )}
                                  {copied === 'cmd-' + link.id
                                    ? 'Copied'
                                    : 'Copy'}
                                </button>
                              </div>
                            )}
                            <p className="ai-connect-meta">
                              {accessDescription(link.mode, !!link.page)}{link.workspaceTools && ' Workspace tools enabled.'}
                            </p>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {links === null && <p className="ai-connect-empty">Loading…</p>}
            </>
          ) : (
            <>
              <p className="ai-connect-hint">
                Every active link in this project. Only the person who created a
                link can copy it; anyone can revoke a link they do not trust.
              </p>
              {links && links.length ? (
                <ul className="ai-connect-list">
                  {links.map((link) => (
                    <li key={link.id}>
                      <div className="ai-connect-row">
                        <span
                          className={
                            'ai-connect-avatar' + (link.mine ? '' : ' is-other')
                          }
                          aria-hidden="true"
                        >
                          {link.name.slice(0, 1).toUpperCase()}
                        </span>
                        <div className="ai-connect-row-text">
                          <strong>{link.name}</strong>
                          <small>{meta(link, true)}</small>
                        </div>
                        {revokeControls(link)}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ai-connect-empty">
                  No active links in this project.
                </p>
              )}
            </>
          )}
          {error && (
            <p className="ai-connect-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
