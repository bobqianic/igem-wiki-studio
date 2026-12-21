import {
  accessLabels,
  McpDetails,
  expiryLabel,
  type McpExpiry,
  EditMcpAccess,
  accessDescription,
  McpAccessPicker,
  WorkspacePermission,
  type McpMode,
} from '../../mcp-access';
import { ToolPicker } from '../pickers';
import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Clock3,
  Copy,
  Link2,
  Pencil,
  ShieldCheck,
  X,
  Unplug,
  Settings2,
  Plus,
} from 'lucide-react';
import { api, copy, type Link } from './api';

type Props = {
  links: Link[];
  resumeId?: string;
  close: () => void;
  refresh: () => Promise<void>;
  manage: () => void;
};

export function McpConnections({
  links,
  resumeId,
  close,
  refresh,
  manage,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selection, select] = useState(
    links.find((l) => l.id === resumeId)?.id ||
      links.find((l) => !l.disconnected && l.mode === 'standard')?.id ||
      links.find((l) => !l.disconnected)?.id ||
      links[0]?.id ||
      '',
  );
  const [returnTo, setReturnTo] = useState('');
  const [name, setName] = useState('Website assistant');
  const [days, setDays] = useState<McpExpiry>(1);
  const [editing, edit] = useState(false);
  const [workspaceTools, setWorkspaceTools] = useState(false);
  const [mode, setMode] = useState<McpMode>('standard');
  const [secret, setSecret] = useState({ id: '', url: '' }),
    [feedback, report] = useState(''),
    [manual, setManual] = useState(''),
    [busy, setBusy] = useState(false);
  const link = links.find((l) => l.id === selection);
  const url = secret.id === link?.id ? secret.url : '';
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    report('');
    setManual('');
    try {
      await action();
    } catch (e) {
      report((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const connect = () =>
    run(async () => {
      if (link?.disconnected) {
        const result = await api<{ url: string }>('mcp-links', {
          action: 'reconnect-proposal',
          id: link.id,
        });
        setSecret({ id: link.id, url: result.url });
      } else {
        const created = await api<{ link: Link; url: string }>('mcp-links', {
          name: name.trim(),
          mode,
          workspaceTools,
          days,
        });
        select(created.link.id);
        setSecret({ id: created.link.id, url: created.url });
      }
      await refresh();
    });
  function selectLink(id: string) {
    select(id);
    edit(false);
    setMode('standard');
    setName('Website assistant');
    setDays(1);
    setWorkspaceTools(false);
    report('');
    setManual('');
    setSecret({ id: '', url: '' });
  }
  const copyURL = () =>
    run(async () => {
      if (!link) return;
      const value =
        url ||
        (
          await api<{ url: string }>('mcp-links', {
            action: 'reveal',
            id: link.id,
          })
        ).url;
      await copy(value, report, setManual);
    });
  const creating = !link;
  const showEditor = !!(editing && link?.canChangeAccess && !link.disconnected);
  const heading = showEditor
    ? 'Edit connection'
    : creating && !links.length
      ? 'Connect AI via MCP'
      : creating && returnTo
        ? 'New connection'
        : 'MCP connections';
  const copied = feedback === 'Copied to clipboard';
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => report(''), 2200);
    return () => window.clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    const d = dialog.current!;
    d.scrollTop = 0;
    d.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  }, [showEditor, creating]);
  function startNew() {
    setReturnTo(link?.id || '');
    selectLink('');
  }
  return (
    <dialog
      ref={dialog}
      className="nb-dialog nb-connections"
      aria-label="MCP connections"
      onCancel={close}
    >
      <header className="nb-connection-heading">
        <span className="nb-connection-mark" aria-hidden="true">
          <Link2 />
        </span>
        <h2 tabIndex={-1}>{heading}</h2>
        {link && !showEditor && (
          <button className="nb-new-link" disabled={busy} onClick={startNew}>
            <Plus />
            New link
          </button>
        )}
        <button className="nb-icon" aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      {showEditor && link ? (
        <EditMcpAccess
          key={link.id + '-' + link.accessVersion + '-' + link.detailsVersion}
          link={link}
          refresh={refresh}
          cancel={() => edit(false)}
        />
      ) : !link ? (
        <div className="nb-connection-form">
          <McpDetails
            name={name}
            onName={setName}
            days={days}
            onDays={setDays}
            disabled={busy}
          />
          <McpAccessPicker mode={mode} onChange={setMode} disabled={busy} />
          {mode === 'standard' && (
            <WorkspacePermission
              value={workspaceTools}
              onChange={setWorkspaceTools}
              disabled={busy}
            />
          )}
          <div className="nb-connection-create">
            {links.length > 0 && (
              <button
                className="nb-secondary"
                disabled={busy}
                onClick={() =>
                  selectLink(
                    links.find((l) => l.id === returnTo)?.id || links[0].id,
                  )
                }
              >
                Cancel
              </button>
            )}
            <button
              className="nb-primary"
              disabled={busy || !name.trim()}
              onClick={connect}
            >
              <Link2 />
              Create private link
            </button>
          </div>
        </div>
      ) : (
        <div className="nb-connection-body">
          <div className="nb-link-chooser">
            {links.length === 1 ? (
              <h3>{link.name}</h3>
            ) : (
              <ToolPicker
                id="brief-connection"
                disabled={busy}
                name="MCP connection"
                value={link.id}
                onChange={selectLink}
                options={links.map((l, i) => ({
                  value: l.id,
                  label: links.some(
                    (other) => other !== l && other.name === l.name,
                  )
                    ? l.name + ' (' + (i + 1) + ')'
                    : l.name,
                  hint: l.disconnected ? 'Inactive' : accessLabels[l.mode],
                }))}
              />
            )}
            {link.canChangeAccess && !link.disconnected && (
              <button
                className="nb-link-edit"
                aria-label="Edit connection"
                onClick={() => {
                  edit(true);
                  report('');
                  setManual('');
                }}
                disabled={busy}
              >
                <Pencil /> Edit
              </button>
            )}
          </div>
          {link.disconnected ? (
            <>
              <p>
                This link is inactive. Create a 24-hour link to continue the
                saved proposal.
              </p>
              <button className="nb-primary" disabled={busy} onClick={connect}>
                <Link2 /> Create new link for proposal
              </button>
            </>
          ) : (
            <>
              <div className="nb-link-meta">
                <span className="nb-link-permission">
                  <ShieldCheck /> {accessLabels[link.mode]}
                </span>
                <span>
                  <Clock3 /> {expiryLabel(link.expiresAt)}
                </span>
              </div>
              <p>
                {accessDescription(link.mode)}
                {link.workspaceTools && ' Workspace tools enabled.'}
              </p>
              {link.pausedProposal && (
                <p className="nb-link-notice">
                  Draft paused. Choose Edit to resume it.
                </p>
              )}
              {(url || !link.lastUsedAt) && (
                <div className="nb-link-setup">
                  <p>
                    Paste the private URL into your AI client’s HTTP MCP
                    settings
                    {['localhost', '127.0.0.1'].includes(location.hostname)
                      ? ' on this computer'
                      : ''}
                    .
                  </p>
                  {url && !manual && (
                    <input
                      aria-label="Private MCP URL"
                      type="password"
                      readOnly
                      value={url}
                      onFocus={(e) => e.target.select()}
                    />
                  )}
                </div>
              )}
              <button
                className="nb-primary nb-copy-link"
                disabled={busy}
                onClick={copyURL}
              >
                {copied ? <Check /> : <Copy />}
                <span aria-live="polite">
                  {copied ? 'Copied to clipboard' : 'Copy connection URL'}
                </span>
              </button>
              {link.brief && !link.brief.scope && (
                <button
                  className="nb-secondary"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await api('brief', { action: 'unshare', link: link.id });
                      await refresh();
                    })
                  }
                >
                  Remove previously shared personal notes
                </button>
              )}
            </>
          )}
        </div>
      )}
      {feedback && !copied && <output className="nb-status">{feedback}</output>}
      {manual && (
        <textarea
          aria-label="Copy manually"
          readOnly
          value={manual}
          ref={(el) => el?.focus()}
          onFocus={(e) => e.target.select()}
        />
      )}
      {!showEditor && (link || !links.length) && (
        <div className="nb-row nb-link-actions">
          <button disabled={busy} onClick={manage}>
            <Settings2 /> Manage access
          </button>
          {link && !link.disconnected && (
            <button
              className="nb-danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (
                    !confirm(
                      'Revoke “' + link.name + '” for every client using it?',
                    )
                  )
                    return;
                  await api('mcp-links', { action: 'revoke', id: link.id });
                  if (!link.website && !link.designProposal)
                    selectLink(links.find((l) => l.id !== link.id)?.id || '');
                  setSecret({ id: '', url: '' });
                  await refresh();
                  report('Disconnected.');
                })
              }
            >
              <Unplug /> Revoke link
            </button>
          )}
        </div>
      )}
    </dialog>
  );
}
