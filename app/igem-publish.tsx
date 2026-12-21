import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowUpRight,
  Check,
  CircleAlert,
  CloudUpload,
  ExternalLink,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Unplug,
} from 'lucide-react';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import {
  destination,
  parseTeamInput,
  validTeamName,
  validYear,
} from '../scripts/competition.mjs';
import { projectFetch } from './project-api';

type Job = {
  id: string;
  team: string;
  year?: string;
  teamId: string;
  merge: boolean;
  requiredPages: string[];
  running: boolean;
  phase: string;
  message: string;
  completed?: number;
  total?: number;
  pipeline?: string;
  review?: string;
  wiki?: string;
  started: number;
};
type Status = { enabled: boolean; connected?: boolean; job?: Job };
const stages: Record<string, string> = {
  preparing: 'Checking your wiki',
  signin: 'Sign in to continue',
  upload: 'Uploading media',
  verify: 'Verifying uploads',
  source: 'Updating GitLab',
  merging: 'Checking merge',
  deploying: 'Deploying on GitLab Pages',
  review: 'Merge request ready',
  deployed: 'Deployment succeeded',
  unchanged: 'Wiki up to date',
  pipeline: 'Check GitLab Pages',
  error: 'Publish paused',
};
async function request(body?: object) {
  const res = await projectFetch('/api/igem/publish', {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    ...(body
      ? {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
    signal: AbortSignal.timeout(15000),
  });
  if (!body && res.status === 403) return { enabled: false } as Status;
  if (!res.headers.get('content-type')?.includes('application/json'))
    throw Error('Cannot reach Studio. Check your connection.');
  const status = (await res.json()) as Status & { error?: string };
  if (!res.ok)
    throw Error(status.error || 'Could not read the publishing status.');
  return status as Status;
}

type DestinationFields = {
  team: string;
  year: string;
  setTeam: (v: string) => void;
  setYear: (v: string) => void;
};

export function WikiDestination({
  team,
  year,
  setTeam,
  setYear,
  teamId,
  setTeamId,
  onEnter,
  onChange,
}: DestinationFields & {
  teamId?: string;
  setTeamId?: (v: string) => void;
  onEnter?: () => void;
  onChange?: () => void;
}) {
  const target =
    validTeamName(team) && validYear(year)
      ? destination(team, year)
      : undefined;
  const badId = !!teamId && !/^[1-9]\d{0,7}$/.test(teamId);
  return (
    <div className="wiki-address">
      <div
        className="wiki-destination"
        data-direct={!!setTeamId}
        onKeyDown={(e) => {
          if (onEnter && e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onEnter();
          }
        }}
      >
        <label className="wiki-input">
          Wiki URL or team name
          <input
            value={team}
            autoComplete="off"
            spellCheck={false}
            maxLength={2048}
            placeholder="Paste your wiki URL"
            aria-describedby="wiki-team-hint"
            aria-invalid={!!team && !validTeamName(team)}
            onChange={(e) => {
              const next = parseTeamInput(e.target.value);
              if (next.year) setYear(next.year);
              setTeam(next.team);
              onChange?.();
            }}
          />
        </label>
        <label className="wiki-input">
          Year
          <input
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            placeholder="YYYY"
            value={year}
            aria-describedby="wiki-team-hint"
            aria-invalid={!validYear(year)}
            onChange={(e) => {
              setYear(e.target.value);
              onChange?.();
            }}
          />
        </label>
        {setTeamId && (
          <label className="wiki-input">
            Team ID
            <input
              autoComplete="off"
              inputMode="numeric"
              maxLength={8}
              placeholder="e.g. 1234"
              aria-describedby="wiki-team-hint"
              value={teamId}
              aria-invalid={badId}
              onChange={(e) => setTeamId(e.target.value.trim())}
            />
          </label>
        )}
      </div>
      <small id="wiki-team-hint" aria-live="polite">
        {team && !validTeamName(team)
          ? 'Use a full iGEM wiki URL or a registered team name with letters, digits and hyphens.'
          : !validYear(year)
            ? 'Enter a four-digit competition year.'
            : badId
              ? 'Use the numeric ID from your iGEM team profile.'
              : target
                ? target.wiki
                : 'Paste the full wiki URL to fill in the team and year.'}
      </small>
    </div>
  );
}

export function IgemPublish({
  team,
  setTeam,
  validTeam,
  requiredPages,
  setRequiredPages,
  options,
  disabled,
  close,
  year,
  setYear,
}: DestinationFields & {
  validTeam: boolean;
  requiredPages: string[];
  setRequiredPages: (p: string[]) => void;
  options: ReactNode;
  disabled: boolean;
  close: () => void;
}) {
  const [status, setStatus] = useState<Status>();
  const [teamId, setTeamId] = useState('');
  const [merge, setMerge] = useState(true);
  const [showJob, show] = useState(true);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [reload, setReload] = useState(0);
  const initialized = useRef(false);
  const requestKey = useRef<string>('');
  useEffect(() => {
    requestKey.current = '';
  }, [team, year, teamId, merge, requiredPages]);
  const job = status?.job;
  const current = showJob ? job : undefined;
  const running = !!job?.running;
  const validId = /^[1-9]\d{0,7}$/.test(teamId);
  const successful =
    current?.phase === 'deployed' || current?.phase === 'unchanged';
  const retry =
    !!current?.year && ['error', 'pipeline', 'review'].includes(current.phase);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const state = await request();
        if (!active) return;
        setStatus(state);
        if (!initialized.current && state.job) {
          setTeam(state.job.team);
          setYear(state.job.year || '');
          setTeamId(state.job.teamId);
          setRequiredPages(state.job.requiredPages);
          setMerge(state.job.merge);
          show(
            state.job.running ||
              ['error', 'pipeline', 'review'].includes(state.job.phase),
          );
        }
        initialized.current = true;
        if (state.job?.running) {
          show(true);
          timer = setTimeout(load, 1200);
        }
      } catch (e) {
        if (!active) return;
        setError((e as Error).message);
      }
    };
    if (!sending) void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [sending, reload, setTeam, setYear, setRequiredPages]);

  async function run(action: 'start' | 'retry' | 'disconnect') {
    if (sending) return;
    setSending(true);
    setError('');
    try {
      const data = { team, year, teamId, merge, requiredPages };
      const state = await request(
        action === 'start'
          ? {
              action,
              ...data,
              requestId: (requestKey.current ||= crypto.randomUUID()),
            }
          : { action, id: job?.id },
      );
      requestKey.current = '';
      setStatus(state);
      if (action !== 'disconnect') show(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }
  const pending = status == null;
  const counted =
    typeof current?.total === 'number' &&
    current.total > 0 &&
    typeof current.completed === 'number' &&
    current.completed >= 0 &&
    current.completed <= current.total;
  return (
    <>
      <header className="wiki-heading">
        <span className="wiki-emblem" data-ready={successful}>
          {successful ? <Check /> : <CloudUpload />}
        </span>
        <div>
          <DialogTitle>
            {current
              ? stages[current.phase] || 'Publishing wiki'
              : 'Publish to iGEM'}
          </DialogTitle>
          <DialogDescription>
            {current
              ? (current.year ? current.year + ' / ' : '') +
                current.team +
                ' · Team ' +
                current.teamId
              : 'Send your saved wiki to iGEM Uploads and GitLab.'}
          </DialogDescription>
        </div>
      </header>
      <div className="wiki-body">
        {error && (
          <div className="wiki-export-error" role="alert">
            {error}{' '}
            <button
              className="wiki-text"
              disabled={sending}
              onClick={() => {
                setError('');
                setReload((r) => r + 1);
              }}
            >
              Refresh status
            </button>
          </div>
        )}
        {pending ? (
          !error && <p role="status">Checking publishing access…</p>
        ) : !status.enabled ? (
          <p className="wiki-notice">
            Direct publishing needs a Studio publisher with access to the server
            desktop.
          </p>
        ) : current ? (
          <>
            <section className="wiki-preparing">
              <div>
                {running ? (
                  <LoaderCircle className="wiki-spin" />
                ) : successful ? (
                  <Check />
                ) : (
                  <CircleAlert />
                )}
                <strong>
                  {running
                    ? 'Publishing'
                    : current.phase === 'error'
                      ? 'Needs attention'
                      : successful
                        ? 'Complete'
                        : 'Next step'}
                </strong>
                {counted && (
                  <span>
                    {current.completed} of {current.total} files
                  </span>
                )}
              </div>
              {counted && (
                <div
                  className="wiki-track"
                  role="progressbar"
                  aria-label="Files processed"
                  aria-valuemin={0}
                  aria-valuemax={current.total}
                  aria-valuenow={current.completed}
                >
                  <span
                    style={{
                      width: (100 * current.completed!) / current.total! + '%',
                    }}
                  />
                </div>
              )}
              <p role={current.phase === 'error' ? 'alert' : 'status'}>
                {current.message}
              </p>
            </section>
            {running && (
              <p>
                You can close this panel. Reopen Publish wiki to check progress.
              </p>
            )}
            {current.wiki && (
              <a href={current.wiki} target="_blank" rel="noreferrer">
                Open team wiki <ArrowUpRight />
              </a>
            )}
            {current.review && (
              <a href={current.review} target="_blank" rel="noreferrer">
                View GitLab merge request <ExternalLink />
              </a>
            )}
            {current.pipeline && (
              <a href={current.pipeline} target="_blank" rel="noreferrer">
                View pipeline <ExternalLink />
              </a>
            )}
          </>
        ) : (
          <>
            <WikiDestination
              team={team}
              year={year}
              setTeam={setTeam}
              setYear={setYear}
              teamId={teamId}
              setTeamId={setTeamId}
              onChange={() => {
                if (job && team === job.team && year === job.year)
                  setTeamId('');
              }}
            />
            {options}
            <label className="wiki-review" htmlFor="wiki-review-only">
              Create a merge request only
              <Switch
                id="wiki-review-only"
                checked={!merge}
                onCheckedChange={(v) => setMerge(!v)}
              />
            </label>
            <div className="wiki-disclosure">
              <ShieldCheck />
              <p>
                {merge
                  ? 'Studio uploads media and requests a merge into main. GitLab approvals still apply.'
                  : 'Studio uploads media and opens a GitLab request for review.'}{' '}
                When prompted, sign in on the computer running Studio.
              </p>
            </div>
            {job && (
              <button className="wiki-text" onClick={() => show(true)}>
                Last publish · {stages[job.phase]} <ArrowUpRight />
              </button>
            )}
          </>
        )}
        {status?.connected && !running && (
          <button
            type="button"
            className="wiki-text"
            disabled={sending}
            onClick={() => run('disconnect')}
          >
            <Unplug />
            End browser session
          </button>
        )}
        {disabled && !running && <p>Save your changes before publishing.</p>}
      </div>
      {status?.enabled && (
        <footer className="wiki-actions">
          {current ? (
            <>
              {running ? (
                <button
                  className="wiki-alternate"
                  disabled={sending}
                  onClick={() => run('disconnect')}
                >
                  Stop publishing
                </button>
              ) : (
                <button
                  className="wiki-alternate"
                  onClick={() => {
                    show(false);
                    setError('');
                    requestKey.current = '';
                  }}
                >
                  Publish settings
                </button>
              )}
              {retry ? (
                <button
                  className="wiki-action"
                  disabled={sending || disabled}
                  onClick={() => run('retry')}
                >
                  <RefreshCw />
                  {current.phase === 'error'
                    ? 'Retry'
                    : current.phase === 'review' && current.merge
                      ? 'Retry merge'
                      : 'Check status'}
                </button>
              ) : (
                <button className="wiki-action" onClick={close}>
                  {running ? 'Run in background' : 'Done'}
                </button>
              )}
            </>
          ) : (
            <button
              className="wiki-action"
              disabled={disabled || sending || !validTeam || !validId}
              onClick={() => run('start')}
            >
              <CloudUpload />
              {merge ? 'Publish to iGEM' : 'Send for review'}
            </button>
          )}
        </footer>
      )}
    </>
  );
}
