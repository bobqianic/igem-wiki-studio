'use client';
import { ExportPanel } from './export-panel';
import { FontLibraryButton } from './font-library';
import { StudioTutorial } from './studio-tutorial';
import { StudioAppearance } from './studio-appearance';
import { clearCanvasClipboard } from './studio-storage';
import { ToolPicker } from './editor/pickers';
/* oxlint-disable next/no-html-link-for-pages, next/no-img-element -- Standalone self-hosted client; template assets are served directly. */
import { projectNameKey } from './project-name';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Archive,
  Bot,
  LogOut,
  ChevronDown,
  FolderOpen,
  Plus,
  Layers,
  FilePlus2,
  LayoutTemplate,
  ArrowRight,
  Globe,
  Download,
  Trash2,
  RotateCcw,
  MoreHorizontal,
  Eye,
  Pencil,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import type { Project, Projects, TeamTemplate } from './project-api';
import { TemplateChangeDialog } from './template-change-dialog';
import './website-panel.css';
import { ProjectRenameDialog } from './project-rename-dialog';

// The empty workspace has room for a small drawing of each starting point.
// Keep the compact project toolbar and the template artwork independent.
function StartIllustration({ assistant = false }: { assistant?: boolean }) {
  return (
    <svg className="library-start-art" viewBox="0 0 136 84" aria-hidden="true">
      {assistant ? (
        <>
          <g fill="none" stroke="#28b6a4" strokeWidth="2.5">
            <path d="M14 26h9q6 0 6 6v7q0 6 6 6h14m40-8h21q6 0 6-6v-8M82 54h17q7 0 7 7v5" />
            <circle cx="11" cy="26" r="5" fill="white" />
            <circle cx="106" cy="69" r="5" fill="white" />
          </g>
          <g transform="rotate(8 65 42)">
            <rect x="38" y="16" width="54" height="54" rx="17" fill="#72dfca" />
            <rect x="38" y="12" width="54" height="54" rx="17" fill="white" stroke="#009888" strokeWidth="2" />
            <path d="M65 20c2 12 6 17 19 19-13 2-17 6-19 19-2-13-6-17-19-19 13-2 17-7 19-19" fill="#00b797" />
          </g>
          <path fill="#ffa620" d="M116 8q1 9 10 10-9 1-10 10-1-9-10-10 9-1 10-10" />
          <circle cx="22" cy="61" r="4" fill="#1876fc" />
        </>
      ) : (
        <>
          <g transform="rotate(-7 68 41)">
            <rect x="19" y="16" width="91" height="58" rx="8" fill="#85c3ff" />
            <rect x="19" y="12" width="91" height="58" rx="8" fill="white" stroke="#287aff" strokeWidth="2" />
            <path d="M20 26h89" stroke="#b9dcff" strokeWidth="1.6" />
            <circle cx="28" cy="19" r="2" fill="#0c68f8" />
            <circle cx="35" cy="19" r="2" fill="#00bd9d" />
            <circle cx="42" cy="19" r="2" fill="#ffb02a" />
            <rect x="28" y="34" width="35" height="27" rx="4" fill="#d5f4ff" />
            <circle cx="54" cy="41" r="4" fill="#ffb02a" />
            <path d="M28 56l10-12 10 10 5-5 10 10v2H28z" fill="#00b89e" />
            <path d="M71 38h26m-26 7h18" stroke="#93c5fb" strokeWidth="3" strokeLinecap="round" />
            <rect x="69" y="52" width="18" height="7" rx="3.5" fill="#0c68f8" />
          </g>
          <path d="M94 44l31 13-13 5-5 13z" fill="var(--studio-accent)" stroke="white" strokeWidth="2.5" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}

function TemplateCover({ template }: { template: TeamTemplate }) {
  const branded = template.templateId === 'luca';
  return (
    <span
      className={
        'library-template-cover ' +
        (branded ? 'library-branded-art' : 'library-canvas-art')
      }
      aria-hidden="true"
    >
      {branded ? (
        <>
          <b>
            reGELerate<span>Built to connect.</span>
          </b>
          <img src="/templates/notebook-purple/logo-transparent.png" alt="" />
        </>
      ) : (
        <span className="library-cover-page">
          <span className="library-cover-nav">
            <i />
            <i />
            <i />
          </span>
          <span className="library-cover-content">
            <span>
              <b>{template.name}</b>
              <i />
              <i />
            </span>
            <LayoutTemplate size={32} />
          </span>
        </span>
      )}
    </span>
  );
}

export function TemplateLibrary({
  initial,
  name,
  account,
}: {
  initial: Projects;
  name: string;
  account?: string;
}) {
  const [data, setData] = useState(initial),
    [chosen, setChosen] = useState<string | null>(null),
    [title, setTitle] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [deleting, setDeleting] = useState<Project | null>(null),
    [changing, setChanging] = useState<Project | null>(null),
    [renaming, setRenaming] = useState<Project | null>(null),
    [downloading, setDownloading] = useState<Project | null>(null),
    [replacementId, setReplacementId] = useState('');
  const [manage, setManage] = useState<{
    item?: TeamTemplate;
    project?: Project;
    archived?: boolean;
    deleting?: boolean;
  }>();
  const [purging, setPurging] = useState<Project[]>([]);
  const [continueTour, setContinueTour] = useState(false);
  function editorUrl(id: string, mode = '') {
    const flags = continueTour ? (mode || '&design=1') + '&tutorial=1' : mode;
    return '/?studio=1&project=' + encodeURIComponent(id) + flags;
  }
  function templateActions(item: TeamTemplate, archived = false) {
    return (
      <div className="library-team-actions" key={item.id}>
        <button
          type="button"
          className="library-manage-template"
          onClick={() => setManage({ item, archived })}
          aria-label={'Manage ' + item.name}
        >
          {archived ? <Archive size={15} /> : <Pencil size={15} />}
          {archived ? item.name : 'Manage template'}
        </button>
        <button
          type="button"
          className="library-manage-template library-delete-template"
          onClick={() => setManage({ item, archived, deleting: true })}
          aria-label={'Delete template ' + item.name}
        >
          <Trash2 size={15} /> Delete
        </button>
      </div>
    );
  }
  const ownedTrash = (data.deletedProjects || []).filter((p) => p.canPurge);
  function askPurge(items: Project[]) {
    setPurging(items);
    setError('');
  }
  async function purge() {
    if (busy || !purging.length) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'purge',
          targets: purging.map(({ id, name, trashToken }) => ({
            id,
            name,
            trashToken,
          })),
        }),
      });
      const result = (await response.json()) as Projects & {
        error?: string;
        cleanupPending?: number;
      };
      if (!response.ok) {
        if (response.status === 409 || response.status === 403) {
          const latest = await fetch('/api/projects');
          if (latest.ok) setData(await latest.json());
          setPurging([]);
        }
        throw Error(
          result.error || 'Could not permanently delete the selected projects.',
        );
      }
      setData(result);
      setPurging([]);
      if (result.cleanupPending)
        setError(
          'Projects deleted. Some files were busy and could not be removed.',
        );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update Trash.');
    } finally {
      setBusy(false);
    }
  }
  const creating = useRef(false);
  const existing = data.projects.filter(
    (p) => (p.appearanceId || p.templateId) === chosen,
  );
  const sameName = data.projects.find(
    (p) => projectNameKey(p.name) === projectNameKey(title),
  );
  async function create() {
    if (creating.current || sameName) return;
    creating.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          name: title,
          templateId: chosen === 'ai-blank' ? 'blank' : chosen,
        }),
      });
      const result = (await response.json()) as Projects & {
        id: string;
        error?: string;
      };
      if (!response.ok) {
        if (response.status === 409) {
          const latest = await fetch('/api/projects');
          if (latest.ok) setData(await latest.json());
        }
        throw Error(result.error || 'Could not create the project.');
      }
      location.assign(
        editorUrl(
          result.id,
          chosen === 'ai-blank' ? '&connect=1' : '&design=1',
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create project');
      setBusy(false);
      creating.current = false;
    }
  }
  async function makeDefault(id: string) {
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'default', id }),
      });
      const result = (await r.json()) as Projects & { error?: string };
      if (!r.ok) throw Error(result.error);
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not select default');
    } finally {
      setBusy(false);
    }
  }
  async function changeDeleted(action: 'delete' | 'restore', id: string) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, id, replacementId }),
      });
      const result = (await response.json()) as Projects & { error?: string };
      if (!response.ok) {
        // Refresh choices when another teammate changed the project list.
        const latest = await fetch('/api/projects');
        if (latest.ok) setData(await latest.json());
        throw Error(result.error || 'Could not update this project.');
      }
      setData(result);
      setDeleting(null);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Could not update this project.',
      );
    } finally {
      setBusy(false);
    }
  }
  function askDelete(project: Project) {
    setDeleting(project);
    setReplacementId('');
    setError('');
  }
  const needsReplacement =
    deleting?.id === data.defaultId &&
    data.projects.some((p) => p.id !== deleting.id);
  const createForm = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <label htmlFor="library-project-name">Project name</label>
      <Input
        id="library-project-name"
        disabled={busy}
        required
        aria-invalid={!!sameName || !!error}
        aria-describedby={
          sameName
            ? 'library-duplicate'
            : error
              ? 'library-create-error'
              : undefined
        }
        value={title}
        onChange={(e) => {
          setTitle(e.target.value);
          setError('');
        }}
        maxLength={80}
      />
      {error && !sameName && (
        <p role="alert" id="library-create-error">
          {error}
        </p>
      )}
      {sameName && (
        <p
          className="library-name-conflict"
          id="library-duplicate"
          role="alert"
        >
          A project with this name already exists.{' '}
          <a href={'/?studio=1&project=' + encodeURIComponent(sameName.id)}>
            Open existing project
          </a>
          .
        </p>
      )}
      <div className="studio-dialog-actions">
        <button type="button" disabled={busy} onClick={() => setChosen(null)}>
          Cancel
        </button>
        <button
          className="studio-primary"
          disabled={busy || !title.trim() || !!sameName}
          type="submit"
        >
          {busy ? 'Creating project…' : 'Create & open editor'}{' '}
          <ArrowRight size={15} />
        </button>
      </div>
    </form>
  );
  return (
    <div className="template-library">
      {manage && (
        <TemplateSettings
          {...manage}
          projects={data.projects}
          templates={data.teamTemplates || []}
          close={() => setManage(undefined)}
          onSaved={setData}
        />
      )}
      {downloading && (
        <ExportPanel
          downloadProject={downloading}
          disabled={false}
          onClose={() => setDownloading(null)}
        />
      )}
      {renaming && (
        <ProjectRenameDialog
          key={renaming.id}
          project={renaming}
          projects={data.projects}
          onClose={() => setRenaming(null)}
          onRenamed={setData}
        />
      )}
      <header className="library-header">
        <a href="/workspace">
          <svg className="library-brand" viewBox="0 0 32 32" aria-hidden="true">
            <path d="m2 22 14 8 14-8" fill="none" stroke="#0848ba" strokeWidth="3.5" strokeLinejoin="round" />
            <path d="m2 15 14 8 14-8" fill="none" stroke="#00ba9f" strokeWidth="3.5" strokeLinejoin="round" />
            <path d="M1 8.5 16 1l15 7.5L16 17z" fill="#0b70ff" />
          </svg>{' '}
          Website Studio
        </a>
        <StudioTutorial
          surface="workspace"
          account={account}
          onContinue={() => setContinueTour(true)}
        />
        <span>{name}</span>
        <StudioAppearance account={account} workspace />
        <a
          href="/auth/logout"
          aria-label="Sign out"
          title="Sign out"
          onClick={clearCanvasClipboard}
          className="library-action"
        >
          <LogOut size={15} />
          Sign out
        </a>
      </header>
      <main className="library-main">
        {continueTour && (
          <output className="tutorial-handoff">
            <ArrowRight size={17} />
            Open or create a website to continue the tutorial in Studio.
            <button type="button" onClick={() => setContinueTour(false)}>
              Cancel
            </button>
          </output>
        )}
        <div
          className={
            'library-projects-heading' +
            (data.projects.length ? '' : ' library-first-site')
          }
        >
          <div className="library-project-title">
            <h1 className="library-heading">
              {data.projects.length ? (
                <>
                  Your projects <span>{data.projects.length}</span>
                </>
              ) : (
                'Create a website'
              )}
            </h1>
            <FontLibraryButton workspace />
          </div>
          <div className="library-start-actions">
            <button
              className="library-action"
              type="button"
              disabled={busy}
              aria-label="Start from scratch"
              onClick={() => {
                setChosen('blank');
                setTitle('');
                setError('');
              }}
            >
              <span className="library-start-icon">
                <Plus size={19} />
              </span>
              <span>
                Start from scratch
                {!data.projects.length && <small>Open a blank canvas</small>}
              </span>
              {!data.projects.length && <StartIllustration />}
            </button>
            <button
              className="library-action library-start-ai"
              type="button"
              disabled={busy}
              aria-label="Build with AI via MCP"
              onClick={() => {
                setChosen('ai-blank');
                setTitle('');
                setError('');
              }}
            >
              <span className="library-start-icon">
                <Bot size={19} />
              </span>
              <span>
                {data.projects.length ? (
                  'Build with AI via MCP'
                ) : (
                  <>
                    Build with AI<small>Connect an assistant via MCP</small>
                  </>
                )}
              </span>
              {!data.projects.length && <StartIllustration assistant />}
            </button>
          </div>
        </div>
        {error && !chosen && !deleting && !purging.length && (
          <p role="alert" className="library-error">
            {error}
          </p>
        )}
        {!!data.projects.length && (
          <div className="library-projects">
            {data.projects.map((project) => (
              <article key={project.id}>
                <div
                  className={
                    'library-project-icon library-' +
                    (project.appearanceId || project.templateId)
                  }
                >
                  <FolderOpen size={20} />
                </div>
                <div className="library-project-info">
                  <h3>
                    <a href={editorUrl(project.id)}>{project.name}</a>
                  </h3>
                  <p>
                    {data.templates?.find(
                      (t) =>
                        t.id === (project.appearanceId || project.templateId),
                    )?.name || 'Project'}
                    {data.defaultId === project.id && (
                      <span className="library-default-badge">
                        <Globe size={11} />
                        Main website
                      </span>
                    )}
                  </p>
                </div>
                <div className="library-project-actions">
                  <a
                    className="library-action library-view"
                    href={'/?project=' + project.id}
                    aria-label={'View ' + project.name}
                  >
                    <Eye size={15} /> View
                  </a>
                  <a
                    className="library-action studio-primary"
                    href={editorUrl(project.id)}
                  >
                    Open Studio <ArrowRight size={14} />
                  </a>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      className="library-action library-project-more"
                      disabled={busy}
                      aria-label={'More actions for ' + project.name}
                      title="More actions"
                    >
                      <MoreHorizontal size={20} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      sideOffset={8}
                      className="library-project-menu"
                    >
                      <DropdownMenuItem onClick={() => setChanging(project)}>
                        <Layers size={16} /> Change template
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setManage({ project })}>
                        <Layers size={16} /> Save as team template
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setDownloading(project)}>
                        <Download size={16} /> Download website files
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setRenaming(project)}>
                        <Pencil size={16} /> Rename project
                      </DropdownMenuItem>
                      {data.defaultId !== project.id && (
                        <DropdownMenuItem
                          onClick={() => void makeDefault(project.id)}
                        >
                          <Globe size={16} /> Set as main website
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => askDelete(project)}
                      >
                        <Trash2 size={16} /> Delete project…
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </article>
            ))}
          </div>
        )}
        <div className="library-team-heading">
          <h2 className="library-heading">
            Templates <span>{data.teamTemplates?.length || 0}</span>
          </h2>
          <button
            type="button"
            className="library-action studio-primary"
            disabled={busy}
            onClick={() => setManage({})}
          >
            <Plus size={16} /> Create template
          </button>
        </div>
        {!!data.teamTemplates?.length && (
          <div className="library-templates">
            {data.teamTemplates.map((t) => (
              <div key={t.id} className="library-team-card">
                <button
                  type="button"
                  className="library-template"
                  disabled={busy}
                  aria-label={'Use ' + t.name}
                  onClick={() => {
                    setChosen(t.id);
                    setTitle(t.name);
                    setError('');
                  }}
                >
                  <TemplateCover template={t} />
                  <div className="library-template-label">
                    <div>
                      <strong>{t.name}</strong>
                      <small>
                        {t.pageCount} {t.pageCount === 1 ? 'page' : 'pages'} ·
                        Version {t.revision}
                      </small>
                    </div>
                    <span className="library-use-team">
                      Use template <ArrowUpRight size={15} />
                    </span>
                  </div>
                </button>
                {templateActions(t)}
              </div>
            ))}
          </div>
        )}
        {!!data.archivedTemplates?.length && (
          <details>
            <summary className="library-heading">
              Archived templates ({data.archivedTemplates.length})
            </summary>
            <div className="library-archived-templates">
              {data.archivedTemplates.map((t) => templateActions(t, true))}
            </div>
          </details>
        )}
        {!!data.archivedProjects?.length && (
          <details className="library-archive">
            <summary>
              <Archive size={16} />
              Archived projects <ChevronDown size={16} />
            </summary>
            <p>Download a snapshot of work saved with a retired template.</p>
            {data.archivedProjects.map((p) => (
              <div key={p.id} className="library-trash-row">
                <a
                  download={p.name + '.json'}
                  href={'/api/export?project=' + p.id}
                >
                  <Download size={14} />
                  {p.name} · Download snapshot
                </a>
                <button
                  disabled={busy}
                  className="library-action library-remove"
                  onClick={() => askDelete(p)}
                  aria-label={'Delete project ' + p.name}
                >
                  <Trash2 size={14} /> Delete
                </button>
              </div>
            ))}
          </details>
        )}
        {!!data.deletedProjects?.length && (
          <details className="library-archive library-trash">
            <summary>
              <Trash2 size={16} />
              Trash <span>{data.deletedProjects.length}</span>
              <ChevronDown size={16} />
            </summary>
            <div className="library-trash-tools">
              <span>
                {data.deletedProjects.length === 1
                  ? '1 project'
                  : data.deletedProjects.length + ' projects'}
              </span>
              {!!ownedTrash.length && (
                <button
                  type="button"
                  className="library-action library-remove"
                  disabled={busy}
                  onClick={() => askPurge(ownedTrash)}
                >
                  {ownedTrash.length === data.deletedProjects.length
                    ? 'Empty Trash'
                    : 'Delete my trashed projects'}
                </button>
              )}
            </div>
            {data.deletedProjects.map((p) => (
              <div key={p.id} className="library-trash-row">
                <strong>{p.name}</strong>
                {p.canPurge ? (
                  <div className="library-trash-actions">
                    <button
                      type="button"
                      disabled={busy}
                      className="library-action"
                      onClick={() => void changeDeleted('restore', p.id)}
                      aria-label={'Restore project ' + p.name}
                    >
                      <RotateCcw size={14} /> Restore
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className="library-action library-remove"
                      onClick={() => askPurge([p])}
                      aria-label={'Delete forever ' + p.name}
                    >
                      <Trash2 size={14} /> Delete forever
                    </button>
                  </div>
                ) : (
                  <small>
                    Only the project owner can restore or delete this project.
                  </small>
                )}
              </div>
            ))}
          </details>
        )}
      </main>
      <Dialog
        open={!!purging.length}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setPurging([]);
            setError('');
          }
        }}
      >
        <DialogContent
          className="studio-dialog library-dialog library-delete-dialog"
          showCloseButton={!busy}
        >
          <DialogTitle>
            <Trash2 size={19} />
            <span>
              {purging.length === 1
                ? 'Delete “' + purging[0].name + '” forever?'
                : 'Delete ' + purging.length + ' projects forever?'}
            </span>
          </DialogTitle>
          <DialogDescription>
            This permanently deletes the selected projects, their history,
            drafts, AI connections, Studio releases and unshared uploads for
            everyone. This cannot be undone.
          </DialogDescription>
          {purging.length > 1 && (
            <ul className="library-purge-list">
              {purging.map((p) => (
                <li key={p.id}>{p.name}</li>
              ))}
            </ul>
          )}
          {error && (
            <p className="library-error" role="alert">
              {error}
            </p>
          )}
          <div className="studio-dialog-actions">
            <button
              disabled={busy}
              onClick={() => {
                setPurging([]);
                setError('');
              }}
            >
              Cancel
            </button>
            <button
              disabled={busy}
              className="library-confirm-delete studio-danger"
              onClick={() => void purge()}
            >
              {busy ? 'Deleting…' : 'Delete forever'}
            </button>
          </div>
        </DialogContent>
      </Dialog>
      {changing && (
        <TemplateChangeDialog
          project={changing}
          templates={data.templates || []}
          onClose={() => setChanging(null)}
          onChanged={() => {
            void fetch('/api/projects')
              .then((r) => r.json() as Promise<Projects>)
              .then(setData)
              .catch(() =>
                setError('Refresh the library to see the latest template.'),
              );
          }}
        />
      )}
      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setDeleting(null);
            setError('');
          }
        }}
      >
        <DialogContent
          className="studio-dialog library-dialog library-delete-dialog"
          showCloseButton={!busy}
        >
          <DialogTitle>
            <Trash2 size={19} /> <span>Delete “{deleting?.name}”?</span>
          </DialogTitle>
          <DialogDescription>
            The project moves to Trash for everyone and its links stop working.
            You can restore its pages and edits. Shared uploads and templates
            stay available.
          </DialogDescription>
          {needsReplacement ? (
            <label htmlFor="library-replace" className="library-replacement">
              Choose the new main website
              <ToolPicker
                id="library-replace"
                name="Choose the new main website"
                value={replacementId}
                disabled={busy}
                onChange={setReplacementId}
                options={[
                  { value: '', label: 'Select a project…' },
                  ...data.projects
                    .filter((p) => p.id !== deleting?.id)
                    .map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
            </label>
          ) : (
            deleting?.id === data.defaultId && (
              <p className="library-delete-note">
                The main URL will show the project selector until a project is
                created or restored.
              </p>
            )
          )}
          {error && (
            <p role="alert" className="library-error">
              {error}
            </p>
          )}
          <div className="studio-dialog-actions">
            <button
              disabled={busy}
              onClick={() => {
                setDeleting(null);
                setError('');
              }}
            >
              Cancel
            </button>
            <button
              className="library-confirm-delete studio-danger"
              disabled={
                busy ||
                (!!needsReplacement &&
                  !data.projects.some(
                    (p) => p.id === replacementId && p.id !== deleting?.id,
                  ))
              }
              onClick={() =>
                deleting && void changeDeleted('delete', deleting.id)
              }
            >
              {busy ? 'Deleting…' : 'Delete project'}
            </button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={chosen !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setChosen(null);
        }}
      >
        <DialogContent
          className="studio-dialog library-dialog library-create-dialog"
          showCloseButton={!busy}
        >
          <DialogTitle>
            <Layers size={19} />
            <span>
              {chosen === 'blank'
                ? 'New website'
                : data.teamTemplates?.find((t) => t.id === chosen)?.name ||
                  data.templates?.find((t) => t.id === chosen)?.name ||
                  'New project'}
            </span>
          </DialogTitle>
          <DialogDescription>
            {chosen === 'ai-blank'
              ? 'Create a blank site and connect your preferred AI client through MCP.'
              : chosen === 'blank'
                ? 'Start with an empty canvas.'
                : existing.length
                  ? 'Open an existing project or create a new one.'
                  : 'Create a new project from this template.'}
          </DialogDescription>
          {!!existing.length && (
            <div className="library-existing-projects">
              {existing.map((p) => (
                <a key={p.id} href={editorUrl(p.id)}>
                  <span>
                    {p.name}
                    {p.id === data.defaultId && <small>Main website</small>}
                  </span>
                  <span>
                    Open <ArrowRight size={14} />
                  </span>
                </a>
              ))}
            </div>
          )}
          {existing.length ? (
            <details className="library-new-copy">
              <summary>
                <Plus size={16} />
                Create a separate project
                <ChevronDown size={16} />
              </summary>
              {createForm}
            </details>
          ) : (
            createForm
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

type TemplateVersion = { revision: number; created: number; pages: number };
function TemplateSettings({
  item,
  project,
  projects,
  templates,
  archived,
  deleting,
  close,
  onSaved,
}: {
  item?: TeamTemplate;
  project?: Project;
  projects: Project[];
  templates: TeamTemplate[];
  archived?: boolean;
  deleting?: boolean;
  close: () => void;
  onSaved: (d: Projects) => void;
}) {
  const [name, setName] = useState(item?.name || project?.name || '');
  const [versions, setVersions] = useState<TemplateVersion[]>([]);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [base, setBase] = useState(project ? 'project:' + project.id : 'new');
  const [source, setSource] = useState('');
  const [titles, setTitles] = useState<string[]>([]);
  const lastPage = useRef<HTMLInputElement>(null);
  const selected = templates.find((t) => 'template:' + t.id === base);
  const canSave =
    !busy &&
    !!name.trim() &&
    item?.name !== name.trim() &&
    (base !== 'new' || titles.every((t) => t.trim()));
  function creationSource() {
    if (base === 'new') return { pageTitles: titles };
    if (base.startsWith('project:'))
      return { projectId: base.slice('project:'.length) };
    if (selected)
      return {
        sourceTemplateId: selected.id,
        sourceRevision: selected.revision,
      };
    throw Error('Choose a starting design.');
  }
  useEffect(() => {
    if (!item || deleting) return;
    let active = true;
    void templateAction({ operation: 'history', id: item.id })
      .then((result) => {
        if (active) setVersions(result.versions);
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [item, deleting]);
  async function change(operation: string, version?: number) {
    wait(true);
    fail('');
    try {
      onSaved(
        await templateAction({
          operation,
          id: item?.id,
          revision: item?.revision,
          version,
          name,
          ...(operation === 'create' && creationSource()),
          ...(operation === 'replace' && { projectId: source }),
          ...(operation === 'delete' && {
            confirmName: item?.name,
            confirmArchived: !!archived,
          }),
        }),
      );
      close();
    } catch (e) {
      fail((e as Error).message);
      wait(false);
    }
  }
  if (deleting && item) {
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open && !busy) close();
        }}
      >
        <DialogContent
          className="studio-dialog library-dialog library-delete-dialog"
          showCloseButton={!busy}
        >
          <DialogTitle>
            <Trash2 size={19} /> Delete template?
          </DialogTitle>
          <DialogDescription>
            This permanently deletes <strong>{item.name}</strong> and all its
            versions for the team. Existing websites, their history and shared
            media stay intact.
          </DialogDescription>
          {error && (
            <p role="alert" className="library-error">
              {error}
            </p>
          )}
          <div className="studio-dialog-actions">
            <button type="button" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="library-confirm-delete"
              disabled={busy}
              onClick={() => void change('delete')}
            >
              {busy ? 'Deleting…' : 'Delete permanently'}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent
        className="studio-dialog library-dialog library-create-dialog"
        showCloseButton={!busy}
      >
        <DialogTitle>
          <Layers size={19} />
          {item
            ? 'Manage template'
            : project
              ? 'Save as team template'
              : 'Create template'}
        </DialogTitle>
        <DialogDescription>
          {item
            ? 'Changes apply to future projects. Existing websites keep their designs.'
            : 'Start a new design or copy a project or team template.'}
        </DialogDescription>
        <div className="library-template-name-field">
          <label htmlFor="library-template-name">Template name</label>
          <Input
            id="library-template-name"
            value={name}
            disabled={busy}
            maxLength={80}
            placeholder="e.g. Team research wiki"
            onChange={(e) => {
              setName(e.target.value);
              fail('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && canSave) {
                e.preventDefault();
                void change(item ? 'rename' : 'create');
              }
            }}
          />
        </div>
        {!item && (
          <div className="library-template-base">
            <div className="library-source-picker">
              <label htmlFor="library-design-source">Starting design</label>
              <ToolPicker
                id="library-design-source"
                name="Starting design"
                value={base}
                disabled={busy}
                onChange={(next) => {
                  setBase(next);
                  fail('');
                }}
                options={[
                  { value: 'new', label: 'New design', icon: FilePlus2 },
                  ...projects.map((p) => ({
                    value: 'project:' + p.id,
                    label: p.name,
                    icon: FolderOpen,
                    hint: 'Project',
                  })),
                  ...templates.map((t) => ({
                    value: 'template:' + t.id,
                    label: t.name,
                    icon: Layers,
                    hint: 'Team template',
                  })),
                ]}
              />
            </div>
            {base === 'new' ? (
              <fieldset className="library-design-pages" disabled={busy}>
                <legend>Pages</legend>
                <div className="library-home-row">
                  <span>Home</span>
                  <button
                    type="button"
                    className="library-manage-template"
                    disabled={titles.length >= 50}
                    onClick={() => {
                      setTitles([...titles, '']);
                      fail('');
                      requestAnimationFrame(() => lastPage.current?.focus());
                    }}
                  >
                    <Plus size={15} /> Add page
                  </button>
                </div>
                <div className="library-page-names">
                  {titles.map((title, index) => (
                    <div className="library-page-name" key={index}>
                      <Input
                        ref={index === titles.length - 1 ? lastPage : undefined}
                        aria-label={'Page ' + (index + 2) + ' title'}
                        value={title}
                        placeholder="Page title"
                        maxLength={100}
                        onChange={(e) => {
                          setTitles(
                            titles.map((t, i) =>
                              i === index ? e.target.value : t,
                            ),
                          );
                          fail('');
                        }}
                      />
                      <button
                        type="button"
                        className="library-manage-template library-delete-template"
                        aria-label={'Remove page ' + (index + 2)}
                        onClick={() => {
                          setTitles(titles.filter((_, i) => i !== index));
                          fail('');
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              </fieldset>
            ) : (
              <span className="library-source-note">
                {selected
                  ? `Copies ${selected.pageCount} ${selected.pageCount === 1 ? 'page' : 'pages'} from version ${selected.revision}.`
                  : 'Copies the saved project. The original stays unchanged.'}
              </span>
            )}
          </div>
        )}
        <div className="studio-dialog-actions">
          {!item && (
            <button type="button" disabled={busy} onClick={close}>
              Cancel
            </button>
          )}
          {item && (
            <button
              disabled={busy}
              onClick={() => void change(archived ? 'unarchive' : 'archive')}
            >
              <Archive size={15} />
              {archived ? 'Unarchive' : 'Archive'}
            </button>
          )}
          <button
            className="studio-primary"
            disabled={!canSave}
            onClick={() => void change(item ? 'rename' : 'create')}
          >
            {item
              ? 'Rename'
              : busy
                ? 'Saving…'
                : project
                  ? 'Save template'
                  : 'Create template'}
          </button>
        </div>
        {item && (
          <>
            {!!projects.length && !archived && (
              <label className="library-replacement">
                Save a new version from a project
                <ToolPicker
                  name="Source project"
                  value={source}
                  onChange={setSource}
                  disabled={busy}
                  options={[
                    { value: '', label: 'Choose project' },
                    ...projects.map((p) => ({ value: p.id, label: p.name })),
                  ]}
                />
                <button
                  className="library-manage-template"
                  disabled={busy || !source}
                  onClick={() => void change('replace')}
                >
                  Save version {item.revision + 1}
                </button>
              </label>
            )}
            <strong>Version history</strong>
            <div style={{ overflowY: 'auto', maxHeight: 190 }}>
              {versions.map((v) => (
                <div className="library-template-version" key={v.revision}>
                  <span>
                    v{v.revision} · {v.pages} pages ·{' '}
                    {new Date(v.created).toLocaleDateString()}
                  </span>
                  {v.revision === item.revision ? (
                    <strong>Current</strong>
                  ) : (
                    <button
                      disabled={busy}
                      onClick={() => void change('restore', v.revision)}
                    >
                      Restore
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
        {error && (
          <p role="alert" className="library-error">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
function templateAction(data: {
  operation: 'history';
  id: string;
}): Promise<{ versions: TemplateVersion[] }>;
function templateAction(data: Record<string, unknown>): Promise<Projects>;
async function templateAction(data: Record<string, unknown>) {
  const response = await fetch('/api/projects', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'team-template', ...data }),
  });
  const result = (await response.json()) as (
    | Projects
    | { versions: TemplateVersion[] }
  ) & { error?: string };
  if (!response.ok)
    throw Error(result.error || 'Could not update the template.');
  return result;
}
