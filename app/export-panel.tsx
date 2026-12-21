'use client';
import {
  apiProjectId,
  projectFetch,
  projectURL,
  type Project,
} from './project-api';
import { prepareExport, ExportRequestError } from './export-request';
import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Check,
  ChevronDown,
  CircleAlert,
  FileDown,
  CloudUpload,
  Globe2,
  HardDrive,
  Trophy,
  FileCode2,
  Images,
  Download,
  LoaderCircle,
  RefreshCw,
  ArrowUpRight,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import './export-panel.css';
import type { Website } from './website';
import { IgemPublish, WikiDestination } from './igem-publish';
import {
  currentYear,
  destination as wikiDestination,
  validTeamName,
  validYear,
} from '../scripts/competition.mjs';
import { igemAwards } from './igem-pages';
type Bundle = {
  key: string;
  filename: string;
  url: string;
  bytes: number;
  files: number;
};
type ExportPlan = {
  hiddenTextPages?: string[];
  publicationFiles?: { file: string; kind: string }[];
  hostedTextBytes?: number;
  project: string;
  exportedAt: string;
  expiresAt: string;
  externalFiles: number;
  sourceChanges?: string[];
  googleFontsDownloaded?: number;
  recordingTodos?: {
    source: string;
    kind: string;
    locations: { page?: string; pageTitle: string; layerName: string }[];
  }[];
  downloads: Bundle[];
};
type MediaIssue = {
  source: string;
  kind: string;
  reason: string;
  locations: {
    page?: string;
    pageTitle: string;
    layerId?: string;
    layerName: string;
    field: string;
  }[];
};
function downloadMediaReport(issues: MediaIssue[]) {
  const report = issues
    .map((issue, index) =>
      [
        `${index + 1}. ${issue.source}`,
        issue.reason,
        ...issue.locations.map(
          (location) =>
            `Where: ${location.pageTitle} → ${location.layerName} → ${location.field}${location.layerId ? ` (layer: ${location.layerId})` : ''}`,
        ),
      ].join('\n'),
    )
    .join('\n\n');
  const url = URL.createObjectURL(
    new Blob([report], { type: 'text/plain;charset=utf-8' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'export-media-issues.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const parts = [
  {
    key: 'source',
    title: 'Website source',
    destination: 'iGEM GitLab',
    icon: FileCode2,
  },
  {
    key: 'assets',
    title: 'Images & files',
    destination: 'iGEM Uploads',
    icon: Images,
  },
];
function size(bytes: number) {
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  if (bytes < 1024 ** 3) return (bytes / 1024 ** 2).toFixed(1) + ' MB';
  return (bytes / 1024 ** 3).toFixed(1) + ' GB';
}
type Estimate = { bytes: number; limit: number; hostedTextBytes: number };
const mib = (bytes: number) => Number((bytes / 1048576).toFixed(2)) + ' MiB';
function PagesSize({ projectId }: { projectId?: string }) {
  const [size, setSize] = useState<Estimate | null>();
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const r = await projectFetch(
          '/api/export/pages-size',
          {
            signal: controller.signal,
            cache: 'no-store',
          },
          projectId,
        );
        if (!r.ok) throw Error();
        const result = (await r.json()) as Estimate;
        if (!controller.signal.aborted) setSize(result);
      } catch {
        if (!controller.signal.aborted) setSize(null);
      }
      if (!controller.signal.aborted) timer = setTimeout(load, 10000);
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [projectId]);
  const over = size && size.bytes >= size.limit;
  const near = size && size.bytes >= size.limit * 0.85;
  return (
    <section
      className="wiki-capacity"
      data-tone={over ? 'danger' : near ? 'caution' : 'normal'}
      aria-live="polite"
    >
      <div>
        <HardDrive />
        <span>Estimated GitLab Pages size</span>
        <strong>
          {size ? (
            <>
              {mib(size.bytes)} <span>of {mib(size.limit)}</span>
            </>
          ) : size === null ? (
            'Unavailable'
          ) : (
            'Measuring…'
          )}
        </strong>
      </div>
      {size && near && (
        <p>
          {over
            ? 'At or over the limit. Reduce page size before publishing.'
            : 'Close to the limit. The final build checks the exact size.'}
        </p>
      )}
      {!!size?.hostedTextBytes && (
        <p>
          {mib(size.hostedTextBytes)} of HTML data will be hosted separately.
        </p>
      )}
    </section>
  );
}
function PortableFormNote({ projectId }: { projectId?: string }) {
  const [omitted, setOmitted] = useState<boolean>();
  useEffect(() => {
    const controller = new AbortController();
    projectFetch(
      '/api/website',
      {
        signal: controller.signal,
        cache: 'no-store',
      },
      projectId,
    )
      .then(async (r) => {
        if (!r.ok) return;
        const { settings } = (await r.json()) as { settings: Website };
        const { form, pages } = settings;
        if (!controller.signal.aborted)
          setOmitted(!!form && !form.endpoint && !pages?.[form.page]?.draft);
      })
      .catch(() => {
        /* The portable ZIP is still available without a settings preview. */
      });
    return () => controller.abort();
  }, [projectId]);
  return omitted === false ? null : (
    <p className="wiki-notice">
      Studio inbox forms are omitted. Set an external endpoint under Site →
      Contact to include a working form.
    </p>
  );
}
type Progress = { message: string; completed?: number; total?: number };
function Preparation({ message, completed, total }: Progress) {
  const measured =
    typeof total === 'number' &&
    total > 0 &&
    typeof completed === 'number' &&
    completed >= 0 &&
    completed <= total;
  return (
    <section className="wiki-preparing">
      <div>
        <LoaderCircle className="wiki-spin" />
        <strong>Preparing wiki files</strong>
        {measured && (
          <span>
            {completed} of {total} {total === 1 ? 'file' : 'files'}
          </span>
        )}
      </div>
      {measured && (
        <div
          className="wiki-track"
          role="progressbar"
          aria-label="Files processed"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={completed}
        >
          <span style={{ width: (100 * completed) / total + '%' }} />
        </div>
      )}
      <p role="status">{message}</p>
    </section>
  );
}
type ExportProps = {
  disabled: boolean;
  toolbar?: boolean;
  standalone?: boolean;
  downloadProject?: Project;
  onClose?: () => void;
};

export function ExportPanel(props: ExportProps) {
  const projectId = props.downloadProject?.id ?? apiProjectId();
  return <ProjectExport key={projectId} projectId={projectId} {...props} />;
}

function ProjectExport({
  disabled,
  toolbar,
  projectId,
  downloadProject,
  standalone = !!downloadProject,
  onClose,
}: ExportProps & { projectId?: string }) {
  const [open, setOpen] = useState(standalone);
  const [busy, setBusy] = useState(false);
  const [portable, setPortable] = useState(false);
  const [base, setBase] = useState('/');
  async function downloadWebsite() {
    const current = ++generation.current;
    setError('');
    setBusy(true);
    try {
      const res = await projectFetch(
        '/api/export/website',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ base }),
        },
        projectId,
      );
      if (!res.ok)
        throw Error(
          ((await res.json()) as { error?: string }).error ||
            'Website export failed.',
        );
      const zip = await res.blob();
      if (current !== generation.current) return;
      const url = URL.createObjectURL(zip);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'website.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      if (current === generation.current) setError((e as Error).message);
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  const preference = 'studio:igem:team:' + projectId;
  const [team, setTeam] = useState(() => {
    try {
      return localStorage.getItem(preference) || '';
    } catch {
      return '';
    }
  });
  const [year, setYear] = useState(() => {
    try {
      const saved = localStorage.getItem(preference + ':year');
      if (saved && validYear(saved)) return saved;
    } catch {
      /* Storage is optional. */
    }
    return currentYear();
  });
  const validTeam = validTeamName(team) && validYear(year);
  const [requiredPages, setRequiredPages] = useState<string[]>([]);
  const [plan, setPlan] = useState<ExportPlan | null>(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<Progress>({ message: '' });
  const pendingExport = useRef<{
    key: string;
    requestId: string;
    statusURL?: string;
  } | null>(null);
  const [mediaIssues, setMediaIssues] = useState<MediaIssue[]>([]);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const dialogRef = useRef<HTMLDivElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!error) return;
    dialogRef.current?.scrollTo({ top: 0 });
    errorRef.current?.focus({ preventScroll: true });
  }, [error]);
  useEffect(() => {
    if (open) dialogRef.current?.scrollTo({ top: 0 });
  }, [open, portable, plan, busy]);
  async function prepare() {
    if (!validTeam || busy || disabled) return;
    const current = ++generation.current;
    setBusy(true);
    setError('');
    setMediaIssues([]);
    setProgress({ message: 'Checking saved pages…' });
    setPlan(null);
    try {
      const key = JSON.stringify({
        team,
        year,
        requiredPages,
        project: projectId,
      });
      if (!pendingExport.current || pendingExport.current.key !== key)
        pendingExport.current = { key, requestId: crypto.randomUUID() };
      const pending = pendingExport.current;
      const result = await prepareExport({
        fetcher: (url, init) => projectFetch(url, init, projectId),
        body: { team, year, requiredPages, requestId: pending.requestId },
        resumeURL: pending.statusURL,
        onJob: (url) => {
          pending.statusURL = url;
        },
        onProgress: (message, counts) => {
          if (current === generation.current)
            setProgress({ message, ...counts });
        },
        active: () => current === generation.current,
      });
      if (current === generation.current && result) {
        setPlan(result as unknown as ExportPlan);
        try {
          localStorage.setItem(preference, team);
          localStorage.setItem(preference + ':year', year);
        } catch {
          /* Storage is optional. */
        }
        pendingExport.current = null;
      }
    } catch (failure) {
      if (
        current === generation.current &&
        failure instanceof ExportRequestError
      ) {
        setMediaIssues(failure.mediaIssues as MediaIssue[]);
        if (
          failure.terminal ||
          ![502, 503, 504, 520, 521, 522, 523, 524].includes(failure.status)
        )
          pendingExport.current = null;
      }
      if (current === generation.current)
        setError(
          failure instanceof Error
            ? failure.message
            : 'Export failed. Please retry.',
        );
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  function changeOpen(value: boolean) {
    generation.current++;
    if (value) {
      setPortable(false);
    } else onClose?.();
    setOpen(value);
    setPlan(null);
    setError('');
    setMediaIssues([]);
    setBusy(false);
  }
  function reset() {
    setError('');
    setMediaIssues([]);
    setPlan(null);
  }
  const options = (
    <>
      <details className="wiki-fold wiki-awards">
        <summary>
          <Trophy />
          Award pages
          <span>
            {requiredPages.length
              ? requiredPages.length + ' selected'
              : 'Optional'}
          </span>
          <ChevronDown />
        </summary>
        <p>
          Medal pages are always checked. Select any awards you’re entering to
          check their pages too.
        </p>
        <div>
          {igemAwards.map(([slug, label]) => (
            <label key={slug} title={'/' + slug}>
              <input
                type="checkbox"
                checked={requiredPages.includes(slug)}
                onChange={(e) => {
                  setRequiredPages(
                    e.target.checked
                      ? [...requiredPages, slug]
                      : requiredPages.filter((id) => id !== slug),
                  );
                  reset();
                }}
              />
              {label}
            </label>
          ))}
        </div>
      </details>
      {open && <PagesSize projectId={projectId} />}
    </>
  );
  const direct = !downloadProject;
  const isReady = !!plan && !portable;
  const title = portable
    ? 'Portable website'
    : isReady
      ? 'Wiki files ready'
      : 'Download website files';
  const description = portable
    ? 'A single ZIP for your own web server.'
    : isReady
      ? 'Download both ZIPs and open them in the iGEM upload helper.'
      : 'Get the iGEM source and media ZIPs or a portable website.';
  return (
    <>
      {!standalone && (
        <button
          className={toolbar ? 'nb-move wiki-trigger' : undefined}
          type="button"
          disabled={disabled}
          title={disabled ? 'Save or cancel your draft first' : 'Publish wiki'}
          aria-label="Publish wiki"
          onClick={() => changeOpen(true)}
        >
          {toolbar && <CloudUpload />}
          <span>Publish wiki</span>
        </button>
      )}
      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogContent className="wiki-export-dialog">
          {direct && open ? (
            <IgemPublish
              team={team}
              validTeam={validTeam}
              setTeam={setTeam}
              year={year}
              setYear={setYear}
              requiredPages={requiredPages}
              setRequiredPages={setRequiredPages}
              options={options}
              disabled={disabled}
              close={() => changeOpen(false)}
            />
          ) : (
            <>
              <header className="wiki-heading">
                <span className="wiki-emblem" data-ready={isReady}>
                  {portable ? <Globe2 /> : isReady ? <Check /> : <FileDown />}
                </span>
                <div>
                  <DialogTitle>{title}</DialogTitle>
                  <DialogDescription>
                    {downloadProject && (
                      <strong>{downloadProject.name} · </strong>
                    )}
                    {description}
                  </DialogDescription>
                </div>
              </header>
              <div className="wiki-body" ref={dialogRef}>
                {error && (
                  <div
                    className="wiki-export-error"
                    role="alert"
                    ref={errorRef}
                    tabIndex={-1}
                  >
                    {mediaIssues.length ? (
                      <>
                        <strong>
                          {mediaIssues.length} media{' '}
                          {mediaIssues.length === 1
                            ? 'file needs'
                            : 'files need'}{' '}
                          attention
                        </strong>
                        <p>
                          Fix these saved references, then prepare the ZIPs
                          again.
                        </p>
                        <ol className="wiki-export-issues">
                          {mediaIssues.map((issue) => (
                            <li key={issue.source}>
                              <code>{issue.source}</code>
                              <p>{issue.reason}</p>
                              <ul>
                                {issue.locations.map((location, index) => (
                                  <li key={index}>
                                    <span>
                                      {location.pageTitle} →{' '}
                                      {location.layerName} · {location.field}
                                    </span>
                                    {location.layerId && (
                                      <small>Layer: {location.layerId}</small>
                                    )}
                                    {location.page && (
                                      <a
                                        target="_blank"
                                        rel="noreferrer"
                                        href={projectURL(
                                          location.page === 'home'
                                            ? '/'
                                            : `/${encodeURIComponent(location.page)}`,
                                          true,
                                          projectId,
                                        )}
                                      >
                                        Open page ↗
                                      </a>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            </li>
                          ))}
                        </ol>
                        <button
                          type="button"
                          className="wiki-export-report"
                          onClick={() => downloadMediaReport(mediaIssues)}
                        >
                          <Download size={15} />
                          Download error report
                        </button>
                      </>
                    ) : (
                      error
                    )}
                  </div>
                )}
                {portable ? (
                  <>
                    <label className="wiki-input">
                      Hosting path
                      <input
                        autoComplete="off"
                        maxLength={200}
                        disabled={busy}
                        value={base}
                        onChange={(e) => setBase(e.target.value)}
                      />
                    </label>
                    <p>
                      Use / for the root or a folder like /my-site/. Extract the
                      ZIP there and serve it over HTTP.
                    </p>
                    <p>
                      Includes local images, audio, video and custom HTML.
                      External links still use their original hosts.
                    </p>
                    <PortableFormNote projectId={projectId} />
                  </>
                ) : busy ? (
                  <Preparation {...progress} />
                ) : plan ? (
                  <>
                    <div className="wiki-bundles">
                      {parts.map(({ key, title, destination, icon: Icon }) => {
                        const bundle = plan.downloads.find(
                          (item) => item.key === key,
                        );
                        if (!bundle) return null;
                        const url =
                          key === 'source'
                            ? wikiDestination(team, year).repository
                            : 'https://teams.igem.org/go/deliverables/wiki/uploads';
                        return (
                          <div key={key} className="wiki-bundle">
                            <Icon />
                            <div>
                              <strong>{title}</strong>
                              <small>
                                <a href={url} target="_blank" rel="noreferrer">
                                  {destination} <ArrowUpRight />
                                </a>{' '}
                                · {bundle.files}{' '}
                                {bundle.files === 1 ? 'file' : 'files'}
                              </small>
                            </div>
                            <a
                              href={projectURL(bundle.url, false, projectId)}
                              className="wiki-action"
                              download={bundle.filename}
                              aria-label={'Download ' + title + ' ZIP'}
                              title={size(bundle.bytes) + ' uncompressed'}
                              onClick={(e) => {
                                if (Date.now() >= Date.parse(plan.expiresAt)) {
                                  e.preventDefault();
                                  setPlan(null);
                                  setError(
                                    'The download links expired. Prepare your wiki files again.',
                                  );
                                }
                              }}
                            >
                              <Download />
                              Download<span> ZIP</span>
                            </a>
                          </div>
                        );
                      })}
                    </div>
                    <p className="wiki-snapshot" role="status">
                      {year}/{team} · Checked required pages · Links expire{' '}
                      {new Date(plan.expiresAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                    {!!plan.recordingTodos?.length && (
                      <details className="wiki-notice" open>
                        <summary>
                          <CircleAlert />
                          {plan.recordingTodos.length}{' '}
                          {plan.recordingTodos.length === 1
                            ? 'recording needs'
                            : 'recordings need'}{' '}
                          an embed
                          <ChevronDown />
                        </summary>
                        <p>
                          These recordings become placeholders. Replace them
                          with{' '}
                          <a
                            href="https://video.igem.org/"
                            target="_blank"
                            rel="noreferrer"
                          >
                            Video Universe
                          </a>{' '}
                          embeds and prepare the files again.
                        </p>
                        <ul>
                          {plan.recordingTodos.map((item, index) => (
                            <li key={index}>
                              {item.locations.map((location, i) =>
                                location.page ? (
                                  <a
                                    key={i}
                                    target="_blank"
                                    rel="noreferrer"
                                    href={projectURL(
                                      location.page === 'home'
                                        ? '/'
                                        : '/' + location.page + '/',
                                      true,
                                      projectId,
                                    )}
                                  >
                                    {location.pageTitle} · {location.layerName}
                                  </a>
                                ) : (
                                  <span key={i}>
                                    {location.pageTitle} · {location.layerName}
                                  </span>
                                ),
                              )}
                              <small>
                                {item.source || 'No recording URL saved'}
                              </small>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {!!plan.hiddenTextPages?.length && (
                      <p className="wiki-notice" role="status">
                        Hidden text or code is in the source for{' '}
                        {plan.hiddenTextPages.join(', ')}. Remove private
                        content before sharing.
                      </p>
                    )}
                    <section className="wiki-helper">
                      <strong>Finish in GitLab</strong>
                      <p>
                        The helper uploads your files to iGEM and opens a merge
                        request. Review and merge it in GitLab to publish.
                      </p>
                      <a
                        href="/upload-helper.zip"
                        download="regelerate-upload-helper.zip"
                      >
                        <Download />
                        Download upload helper
                      </a>
                      <small>
                        Windows, macOS and Linux · Requires Node.js 24
                      </small>
                    </section>
                    <details className="wiki-fold">
                      <summary>
                        Export details
                        <ChevronDown />
                      </summary>
                      <p>
                        {plan.project} · Saved snapshot from{' '}
                        {new Date(plan.exportedAt).toLocaleString()}
                      </p>
                      {plan.externalFiles > 0 && (
                        <p>
                          External files in the manifest · {plan.externalFiles}
                        </p>
                      )}
                      {!!plan.googleFontsDownloaded && (
                        <p>
                          Google Font files with licences ·{' '}
                          {plan.googleFontsDownloaded}. The helper connects
                          their URLs.
                        </p>
                      )}
                      {!!plan.sourceChanges?.length && (
                        <>
                          <p>
                            Developer edits take effect after building the
                            source. Studio Preview uses the installed release.
                          </p>
                          <ul>
                            {plan.sourceChanges.map((name) => (
                              <li key={name}>
                                <code>{name}</code>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                      {!!plan.publicationFiles?.length && (
                        <>
                          <p>
                            Upload references · {plan.publicationFiles.length}
                          </p>
                          <ul>
                            {plan.publicationFiles.map(({ file, kind }, i) => (
                              <li key={i}>
                                {kind} · {file || 'External reference'}
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                      <p>
                        Includes CC BY 4.0 and third-party licences. External
                        media may require its original file.
                      </p>
                    </details>
                  </>
                ) : (
                  <>
                    <WikiDestination
                      team={team}
                      year={year}
                      setTeam={setTeam}
                      setYear={setYear}
                      onChange={reset}
                      onEnter={() => void prepare()}
                    />
                    {options}
                    <details className="wiki-help">
                      <summary>
                        How do I publish?
                        <ChevronDown />
                      </summary>
                      <ol>
                        <li>
                          Replace raw audio and video with{' '}
                          <a
                            href="https://video.igem.org/"
                            target="_blank"
                            rel="noreferrer"
                          >
                            Video Universe
                          </a>{' '}
                          embeds. Unconverted recordings become placeholders.
                        </li>
                        <li>
                          Prepare your wiki, then download the source and media
                          ZIPs.
                        </li>
                        <li>
                          Open both in the{' '}
                          <a
                            href="/upload-helper.zip"
                            download="regelerate-upload-helper.zip"
                          >
                            upload helper
                          </a>{' '}
                          and sign in to iGEM. Review and merge the resulting
                          GitLab request to publish.
                        </li>
                      </ol>
                    </details>
                  </>
                )}
                {disabled && !busy && (
                  <p className="wiki-notice">
                    Save your changes before exporting.
                  </p>
                )}
              </div>
              {(!busy || portable) && (
                <footer className="wiki-actions">
                  {portable ? (
                    <>
                      <button
                        type="button"
                        className="wiki-alternate"
                        disabled={busy}
                        onClick={() => {
                          setPortable(false);
                          reset();
                        }}
                      >
                        <ArrowLeft />
                        iGEM wiki
                      </button>
                      <button
                        className="wiki-action"
                        type="button"
                        disabled={
                          disabled ||
                          busy ||
                          !/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(base)
                        }
                        onClick={() => void downloadWebsite()}
                      >
                        {busy ? (
                          <LoaderCircle className="wiki-spin" />
                        ) : (
                          <Download />
                        )}
                        {busy ? 'Building website…' : 'Download website ZIP'}
                      </button>
                    </>
                  ) : plan ? (
                    <>
                      <button className="wiki-alternate" onClick={reset}>
                        <ArrowLeft />
                        Export settings
                      </button>
                      <button
                        className="wiki-secondary"
                        disabled={disabled}
                        onClick={prepare}
                      >
                        <RefreshCw />
                        Prepare fresh export
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        className="wiki-alternate"
                        onClick={() => {
                          setPortable(true);
                          reset();
                        }}
                      >
                        <Globe2 />
                        Portable website
                      </button>
                      <button
                        className="wiki-action"
                        type="button"
                        disabled={!validTeam || disabled}
                        onClick={prepare}
                      >
                        <Archive />
                        {error ? 'Try again' : 'Prepare wiki files'}
                      </button>
                    </>
                  )}
                </footer>
              )}
            </>
          )}{' '}
        </DialogContent>
      </Dialog>
    </>
  );
}
