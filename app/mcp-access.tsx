import { useId, useState } from 'react';
import { api } from './editor/brief/api';

export const accessLabels = {
  readonly: 'Read only',
  template: 'Draft only',
  standard: 'Full access',
  developer: 'Developer',
} as const;

export type McpMode = keyof typeof accessLabels;

export function accessDescription(mode: McpMode, pageOnly = false) {
  switch (mode) {
    case 'readonly':
      return pageOnly
        ? 'Can view this page and shared site settings. Cannot make changes or drafts.'
        : 'Can view the site and team feedback. Cannot make changes or drafts.';
    case 'template':
      return 'AI can prepare drafts. Only you can apply them.';
    case 'standard':
      return pageOnly
        ? 'Can edit and remove content on this page without approval.'
        : 'Can edit the site, upload files and delete pages without approval.';
    case 'developer':
      return 'Can edit the entire site and its template source. Requires separate confirmation.';
  }
}

export function McpAccessPicker({
  mode,
  onChange,
  disabled,
  advanced = false,
  pageOnly = false,
  fixedPage = false,
  existingDraft = false,
}: {
  mode: McpMode;
  onChange: (mode: McpMode) => void;
  disabled: boolean;
  advanced?: boolean;
  pageOnly?: boolean;
  fixedPage?: boolean;
  existingDraft?: boolean;
}) {
  const id = useId();
  const choices: McpMode[] = ['readonly'];
  if (existingDraft || mode === 'template') choices.push('template');
  choices.push('standard');
  if (advanced && !fixedPage) choices.push('developer');
  return (
    <div className="ai-connect-field mcp-access">
      <span id={id}>Access level</span>
      <div
        className="ai-connect-segments"
        role="radiogroup"
        aria-labelledby={id}
        aria-describedby={id + '-help'}
      >
        {choices.map((value) => (
          <label key={value}>
            <input
              type="radio"
              name={id}
              value={value}
              disabled={disabled}
              checked={mode === value}
              onChange={() => onChange(value)}
            />
            <span>{accessLabels[value]}</span>
          </label>
        ))}
      </div>
      <small id={id + '-help'} aria-live="polite">
        {accessDescription(mode, pageOnly)}
      </small>
    </div>
  );
}

export type McpExpiry = 1 | 7 | 30 | 'never';
export function expiryLabel(expiresAt: number | null) {
  return expiresAt === null
    ? 'Never expires'
    : 'Expires ' +
        new Date(expiresAt).toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
}
export function McpDetails({
  name,
  onName,
  days,
  onDays,
  expiresAt,
  disabled,
  reset,
}: {
  name: string;
  onName: (value: string) => void;
  days?: McpExpiry;
  onDays: (days: McpExpiry) => void;
  expiresAt?: number | null;
  disabled: boolean;
  reset?: () => void;
}) {
  const id = useId();
  const options = [1, 7, 30, 'never'] as const;
  const selected = days ?? (expiresAt === null ? 'never' : undefined);
  return (
    <div className="mcp-details">
      <label className="ai-connect-field">
        <span>Connection name</span>
        <input
          type="text"
          value={name}
          required
          maxLength={60}
          disabled={disabled}
          onChange={(event) => onName(event.target.value)}
        />
      </label>
      <div className="ai-connect-field">
        <div className="mcp-expiry-title">
          <span id={id}>Expiry</span>
          {days === undefined && expiresAt != null && (
            <span>{expiryLabel(expiresAt)}</span>
          )}
          {days !== undefined && reset && (
            <button
              type="button"
              className="mcp-change"
              onClick={reset}
              disabled={disabled}
            >
              Keep current
            </button>
          )}
        </div>
        <div
          className="ai-connect-segments"
          role="radiogroup"
          aria-labelledby={id}
        >
          {options.map((value) => (
            <label key={value}>
              <input
                name={id}
                type="radio"
                checked={value === selected}
                disabled={disabled}
                onChange={() => onDays(value)}
              />
              <span>
                {value === 'never'
                  ? 'Never'
                  : value === 1
                    ? '1 day'
                    : value + ' days'}
              </span>
            </label>
          ))}
        </div>
        {selected === 'never' && (
          <small>
            This link stays active until you revoke it or set an expiry.
          </small>
        )}
        {reset && days !== undefined && days !== 'never' && (
          <small>The new expiry starts when you save.</small>
        )}
      </div>
    </div>
  );
}

export function WorkspacePermission({
  value,
  onChange,
  disabled,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="mcp-workspace-switch"
      role="switch"
      aria-checked={value}
      onClick={() => onChange(!value)}
      disabled={disabled}
    >
      <span>
        <strong>Workspace tools</strong>
        <small>
          Manage projects, shared fonts and access. Can publish, roll back, read submissions and move projects to Trash within your role.
          Applies to everyone with this link.
        </small>
      </span>
      <i aria-hidden="true" />
    </button>
  );
}
export type AccessLink = {
  workspaceTools?: boolean;
  id: string;
  name: string;
  page?: string | null;
  mode: McpMode;
  accessVersion: number;
  detailsVersion: number;
  expiresAt: number | null;
  canChangeAccess?: boolean;
  pausedProposal?: boolean;
  website?: unknown;
  designProposal?: unknown;
};

export function EditMcpAccess({
  link,
  cancel,
  refresh,
}: {
  link: AccessLink;
  cancel: () => void;
  refresh: () => Promise<void>;
}) {
  const [mode, setMode] = useState(link.mode);
  const [workspaceTools, setWorkspaceTools] = useState(!!link.workspaceTools);
  const [name, setName] = useState(link.name);
  const [days, setDays] = useState<McpExpiry>();
  const changed =
    workspaceTools !== !!link.workspaceTools ||
    mode !== link.mode ||
    name.trim() !== link.name ||
    days !== undefined;
  const [grant, confirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, report] = useState('');
  const developer =
    mode === 'developer' &&
    (mode !== link.mode ||
      days !== undefined ||
      workspaceTools !== !!link.workspaceTools);
  const change = async () => {
    setBusy(true);
    report('');
    const target = {
      id: link.id,
      accessVersion: link.accessVersion,
      detailsVersion: link.detailsVersion,
    };
    try {
      if (developer && !grant) {
        const result = await api<{ confirmation: string }>('mcp-links', {
          action: 'prepare-developer',
          ...target,
        });
        confirm(result.confirmation);
        return;
      }
      await api('mcp-links', {
        action: 'change-access',
        ...target,
        workspaceTools,
        name: name.trim(),
        days,
        mode,
        ...(developer ? { confirmation: grant, confirmDeveloper: true } : {}),
      });
      await refresh();
      cancel();
    } catch (e) {
      report((e as Error).message);
      confirm('');
      await refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="mcp-edit-access" aria-label="Edit connection">
      {grant ? (
        <>
          <strong>Confirm Developer access for {name.trim()}?</strong>
          <p>
            {days === 'never' || (days === undefined && link.expiresAt === null)
              ? 'This link will never expire.'
              : days
                ? 'Access lasts ' + days + (days === 1 ? ' day.' : ' days.')
                : expiryLabel(link.expiresAt)}
          </p>
          <p>
            Everyone with this URL will be able to edit all pages and read and
            change this project's template and component source. Saved edits
            remain after you remove access.
          </p>
        </>
      ) : (
        <>
          <McpDetails
            name={name}
            onName={setName}
            disabled={busy}
            days={days}
            onDays={(v) =>
              setDays(v === 'never' && link.expiresAt === null ? undefined : v)
            }
            expiresAt={link.expiresAt}
            reset={() => setDays(undefined)}
          />
          <McpAccessPicker
            advanced
            existingDraft={link.mode === 'template'}
            fixedPage={!!link.page}
            pageOnly={!!link.page}
            mode={mode}
            disabled={busy}
            onChange={(next) => {
              setMode(next);
              report('');
            }}
          />
          {!link.page && (mode === 'standard' || mode === 'developer') && (
            <WorkspacePermission
              value={workspaceTools}
              onChange={setWorkspaceTools}
              disabled={busy}
            />
          )}
          {link.pausedProposal && mode !== 'template' && (
            <button
              type="button"
              className="mcp-change"
              disabled={busy}
              onClick={() => setMode('template')}
            >
              Resume saved draft
            </button>
          )}
          {mode !== link.mode && (
            <p>New permissions apply to everyone using this URL.</p>
          )}
          {mode !== link.mode &&
          mode !== 'template' &&
          (link.website || link.designProposal || link.pausedProposal) ? (
            <p>
              Your saved draft will stay paused. You can resume it in Edit
              connection.
            </p>
          ) : null}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="ai-connect-actions">
        <button
          type="button"
          disabled={busy}
          onClick={grant ? () => confirm('') : cancel}
        >
          {grant ? 'Back' : 'Cancel'}
        </button>
        <button
          type="button"
          className="ai-connect-primary"
          disabled={busy || !changed || !name.trim()}
          onClick={change}
        >
          {busy
            ? 'Saving...'
            : grant
              ? 'Confirm Developer access'
              : developer
                ? 'Review developer access'
                : 'Save changes'}
        </button>
      </div>
    </section>
  );
}
