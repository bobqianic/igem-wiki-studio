'use client';
import { useEffect, useState } from 'react';
import { Folder, Plus, Globe, Check, Pencil } from 'lucide-react';
import { ProjectRenameDialog } from './project-rename-dialog';
import { ToolPicker } from './editor/pickers';
import { practiceId, projectFetch, type Projects } from './project-api';

export function StudioProjects({
  current,
  onSwitch,
}: {
  current: string;
  onSwitch: (id: string) => void;
}) {
  const [data, setData] = useState<Projects | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState(false);
  const project = data?.projects.find((p) => p.id === current);
  useEffect(() => {
    const controller = new AbortController();
    projectFetch('/api/projects', { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error('Could not load projects.');
        setData(await r.json());
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, []);
  async function change() {
    setBusy(true);
    setError('');
    try {
      const response = await projectFetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'default', id: current }),
      });
      const result = (await response.json()) as Projects & {
        id: string;
        error?: string;
      };
      if (!response.ok)
        throw Error(result.error || 'Could not update projects.');
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update project.');
    } finally {
      setBusy(false);
    }
  }
  if (current === practiceId) return null;
  return (
    <div className="studio-projects">
      {renaming && project && data && (
        <ProjectRenameDialog
          key={project.id}
          project={project}
          projects={data.projects}
          onClose={() => setRenaming(false)}
          onRenamed={setData}
        />
      )}
      <div className="studio-projects-heading">
        <span>
          <Folder size={14} /> Project
        </span>
        <button
          aria-label="New project"
          title="New project"
          onClick={() => onSwitch('__library__')}
        >
          <Plus size={15} />
        </button>
      </div>
      <ToolPicker
        name="Current project"
        className="studio-project-picker"
        placeholder="Loading project…"
        value={current}
        onChange={(v) => {
          if (v && v !== current) onSwitch(v);
        }}
        disabled={busy || !data}
        options={
          data?.projects.map((p) => ({
            value: p.id,
            label: p.name,
            hint: p.id === data.defaultId ? 'Default' : undefined,
          })) ?? []
        }
      />
      <button
        className="studio-default-project"
        disabled={busy || !project}
        onClick={() => setRenaming(true)}
      >
        <Pencil size={13} /> Rename project
      </button>
      <button
        className="studio-default-project"
        disabled={busy || !data || data.defaultId === current}
        onClick={() => void change()}
      >
        {data?.defaultId === current ? (
          <Check size={13} />
        ) : (
          <Globe size={13} />
        )}
        {data?.defaultId === current
          ? 'Displayed at main URL'
          : 'Display at main URL'}
      </button>
      {error && (
        <p role="alert" className="studio-css-error">
          {error}
        </p>
      )}
    </div>
  );
}
