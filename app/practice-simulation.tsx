import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, CloudUpload, Copy, Plug, X } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import {
  McpAccessPicker,
  McpDetails,
  type McpExpiry,
  type McpMode,
} from './mcp-access';
import { WikiDestination } from './igem-publish';
import { currentYear, destination } from '../scripts/competition.mjs';
import { lessonKey, readProgress, type Lesson } from './practice-progress';
import './export-panel.css';

type Action = (lesson: Lesson) => void;
type Example = 'mcp' | 'publish';

// Only the field components are shared with production. The two rehearsals
// deliberately have no token service, API client or publishing job.
export function SimulationButton({
  kind,
  account,
  record,
}: {
  kind: Example;
  account: string;
  record: Action;
}) {
  const [open, show] = useState(false);
  const publish = kind === 'publish';
  const label = publish ? 'Publish wiki' : 'Connect AI via MCP';
  return (
    <>
      <button
        className={publish ? 'nb-move wiki-trigger' : 'nb-private'}
        type="button"
        aria-label={label}
        title={label + ' · Practice only'}
        onClick={() => show(true)}
      >
        {publish ? <CloudUpload /> : <Plug />}
        <span>{label}</span>
      </button>
      {open &&
        createPortal(
          <PracticeDialog
            kind={kind}
            account={account}
            record={record}
            close={() => show(false)}
          />,
          document.body,
        )}
    </>
  );
}

function PracticeDialog({
  kind,
  account,
  record,
  close,
}: {
  kind: Example;
  account: string;
  record: Action;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [done, finish] = useState(false);
  const publish = kind === 'publish';
  // Recreate the example from checklist progress. Never store pasted URLs
  // or any values entered into the simulated connection and publish forms.
  const [resume] = useState(() => {
    const { done } = readProgress(lessonKey(account));
    return publish
      ? done.includes('destination') && !done.includes('review')
      : done.includes('link') && !done.includes('connect');
  });
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  function complete(id: Lesson) {
    record(id);
    if (id === 'connect' || id === 'review') finish(true);
  }
  return (
    <dialog
      ref={ref}
      className="studio-tutorial practice-simulation"
      aria-labelledby="simulation-title"
      onCancel={close}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button
        className="simulation-close"
        aria-label="Close simulation"
        onClick={close}
      >
        <X size={18} />
      </button>
      <small>Practice only · Simulation</small>
      <h2 id="simulation-title">
        {publish ? 'Publish to iGEM' : 'Connect AI via MCP'}
      </h2>
      {done ? (
        <div aria-live="polite">
          <strong>
            <Check size={18} />
            {publish
              ? 'Merge request simulated'
              : 'Read-only connection simulated'}
          </strong>
          <p>
            {publish
              ? 'A real publish uploads media and opens a GitLab merge request for review. Nothing was uploaded or published here.'
              : 'The sample assistant can read the site but cannot edit it. In a real project, paste your private URL into your AI client’s MCP settings. You can revoke it in Studio.'}
          </p>
          <button className="simulation-primary" onClick={close}>
            Done
          </button>
        </div>
      ) : publish ? (
        <PublishExample record={complete} resume={resume} />
      ) : (
        <ConnectionExample record={complete} resume={resume} />
      )}
    </dialog>
  );
}
function CopySample({ text }: { text: string }) {
  const [status, set] = useState('');
  return (
    <div className="simulation-example">
      <code>{text}</code>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            set('Copied');
          } catch {
            set('Select text to copy');
          }
        }}
      >
        <Copy size={14} />
        {status || 'Copy'}
      </button>
    </div>
  );
}
type ExampleProps = { record: Action; resume: boolean };
function ConnectionExample({ record, resume }: ExampleProps) {
  const [mode, setMode] = useState<McpMode>('standard');
  const [name, setName] = useState('');
  const [days, setDays] = useState<McpExpiry>(7);
  const [created, create] = useState(resume);
  const [url, setUrl] = useState('');
  const sample = 'https://studio.invalid/mcp?key=practice';
  if (created)
    return (
      <>
        <p>
          Copy the sample link and paste it into the demo client below. Only the
          example URL works here.
        </p>
        <CopySample text={sample} />
        <label>
          Sample AI client · MCP server URL
          <input
            autoComplete="off"
            value={url}
            placeholder="Paste the practice link"
            onChange={(e) => setUrl(e.target.value.trim())}
          />
        </label>
        {url && url !== sample && <small>Use the example link above.</small>}
        <button
          className="simulation-primary"
          disabled={url !== sample}
          onClick={() => record('connect')}
        >
          Test practice connection
        </button>
      </>
    );
  return (
    <>
      <p>
        Choose <b>Read only</b> for a review, name your assistant and check the
        expiry. No real key will be created.
      </p>
      <McpAccessPicker disabled={false} mode={mode} onChange={setMode} />
      <McpDetails
        name={name}
        onName={setName}
        days={days}
        onDays={setDays}
        disabled={false}
      />
      <button
        className="simulation-primary"
        disabled={mode !== 'readonly' || !name.trim()}
        onClick={() => {
          record('link');
          create(true);
        }}
      >
        Create practice link
      </button>
    </>
  );
}
function PublishExample({ record, resume }: ExampleProps) {
  const [team, setTeam] = useState(resume ? 'studio-demo' : '');
  const [year, setYear] = useState(currentYear());
  const [teamId, setTeamId] = useState(resume ? '1234' : '');
  const [review, choose] = useState(false);
  const example = destination('studio-demo', currentYear());
  const valid =
    team === 'studio-demo' && year === currentYear() && teamId === '1234';
  useLayoutEffect(() => {
    if (valid) record('destination');
  }, [valid, record]);
  return (
    <>
      <p>
        {valid ? (
          'Check the example destination and choose how to publish.'
        ) : (
          <>
            Paste the example wiki URL. Confirm the team and year, then enter
            the sample Team ID <b>1234</b>.
          </>
        )}
      </p>
      <CopySample text={example.wiki} />
      <WikiDestination
        team={team}
        year={year}
        teamId={teamId}
        setTeam={setTeam}
        setYear={setYear}
        setTeamId={setTeamId}
      />
      {valid ? (
        <>
          <label className="wiki-review" htmlFor="practice-mr">
            Create a merge request only
            <Switch
              id="practice-mr"
              checked={review}
              onCheckedChange={choose}
            />
          </label>
          <p>
            Turn this on to stop for team review before merging. The simulation
            never contacts iGEM or GitLab.
          </p>
        </>
      ) : null}
      <button
        className="simulation-primary"
        disabled={!valid || !review}
        onClick={() => record('review')}
      >
        Simulate publish
      </button>
    </>
  );
}
