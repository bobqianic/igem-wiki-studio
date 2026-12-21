import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ListChecks,
  RotateCcw,
  X,
} from 'lucide-react';
import type { Design, Look, BoxGeometry } from './document/template-design';
import type { CanvasLayout } from './document/schema';
import { templates } from './templates';
import {
  lessonKey,
  courses,
  readProgress,
  type Course,
  type Lesson,
} from './practice-progress';
import { restartPractice, practiceImages } from './practice-store';
import { parseMenu } from './site-menu';
import type { Blocks } from './content';
import { studioStorage } from './studio-storage';
import './practice-guide.css';

const originals = templates.luca.layouts!;
const headline = originals.home.nodes.find(
  (n) => n.kind === 'text' && n.title,
)!;
const outlined =
  '[data-layer-id="' + headline.id + '"] [data-node-text="title"]';
const styled = (s?: Look) =>
  !!s &&
  [s.font, s.size, s.color, s.weight, s.italic, s.underline, s.align].some(
    (v) => v !== undefined,
  );
const moved = (s?: BoxGeometry) =>
  Boolean(s?.offsetX || s?.offsetY || s?.boxWidth || s?.boxHeight);
type PracticeProps = {
  course: Course;
  data: Blocks;
  completed: Partial<Record<Lesson, boolean>>;
  account: string;
  page: string;
  home: string;
  layout: string;
  design?: Design;
  preview: boolean;
  editing: boolean;
  panel: boolean;
  width: number;
  note: boolean;
  writing: boolean;
  hasText: boolean;
};

export function PracticeGuide(props: PracticeProps) {
  const { course, data, completed } = props;
  const { steps: lessons, title: courseName } = courses[course];
  const {
    account,
    page,
    home,
    layout,
    design,
    preview,
    editing,
    panel,
    width,
    note,
    writing,
    hasText,
  } = props;
  const key = lessonKey(account);
  const [progress, setProgress] = useState(() => readProgress(key));
  const [files, setFiles] = useState(() =>
    course === 'media' ? practiceImages(account) : [],
  );
  useEffect(() => {
    if (course !== 'media') return;
    const refresh = () => setFiles(practiceImages(account));
    window.addEventListener('studio-practice-media', refresh);
    return () => window.removeEventListener('studio-practice-media', refresh);
  }, [account, course]);
  const [menu, showMenu] = useState(false);
  const [reset, confirmReset] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const index = lessons.findIndex(
    ([id]) => !progress.done.includes(id) && !progress.skipped.includes(id),
  );
  const task = lessons[index];
  const id = task?.[0];
  const sample = useMemo(() => JSON.parse(home) as CanvasLayout, [home]);
  const current = useMemo(() => JSON.parse(layout) as CanvasLayout, [layout]);
  const rules = design?.rules || [];
  const hero = sample.nodes.find((n) => n.id === headline.id);
  const title =
    rules.find((r) => r.target === headline.id && r.textHeading !== undefined)
      ?.textHeading ?? hero?.title;
  // Check the result of an action, never a click on a tool. A cancelled
  // insertion or an empty comment should not complete its task.
  const customPages = useMemo(
    () => JSON.parse(data['pages:custom']?.value || '[]') as { slug: string }[],
    [data],
  );
  const originalGroups = parseMenu({
    'site:menu': { value: templates.luca.fields['site:menu'] },
  }).menu.groups;
  const groups = parseMenu(data).menu.groups;
  const addedImage = current.nodes.find(
    (n) =>
      n.kind === 'image' &&
      !n.deleted &&
      files.some((f) => f.url === n.src && f.alt.trim()),
  );
  const animated = current.nodes.filter((n) => !!n.track);
  const loads = animated.filter((n) => n.playback?.trigger === 'load');
  const achieved: Partial<Record<Lesson, boolean>> = {
    ...completed,
    create: customPages.length > 0,
    rename: groups.some((group) =>
      originalGroups.some((g) => g.id === group.id && g.label !== group.label),
    ),
    navigate:
      preview && customPages.length > 0 && page !== customPages.at(-1)?.slug,
    describe: files.some((f) => !!f.alt.trim()),
    place: !!addedImage,
    imageSize: rules.some(
      (r) =>
        r.target === addedImage?.id &&
        !!(
          r.boxWidth ||
          r.boxHeight ||
          r.compactBox?.boxWidth ||
          r.compactBox?.boxHeight
        ),
    ),
    effect: animated.length > 0,
    trigger: loads.length > 0,
    timing: loads.some((n) => (n.playback?.duration ?? 3) !== 3),
    play: preview && loads.length > 0,
    annotate: !editing && !preview,
    inspect: preview && width === 390,
    title: !!title?.trim() && title.trim() !== headline.title,
    style: rules.some(
      (r) =>
        styled(r.style) ||
        styled(r.headingStyle) ||
        r.textRuns?.some((t) => styled(t.style)) ||
        r.headingRuns?.some((t) => styled(t.style)),
    ),
    move:
      rules.some((r) => moved(r) || moved(r.compactBox)) ||
      !!design?.mounts?.length,
    insert: current.nodes.some(
      (n) =>
        !n.deleted && !originals[page]?.nodes.some((old) => old.id === n.id),
    ),
    note,
    preview,
    phone: preview && width === 390,
  };
  const complete = id && achieved[id];
  useEffect(() => {
    if (!complete) return;
    const timer = window.setTimeout(() => {
      setProgress((p) => ({ ...p, done: [...p.done, id] }));
    }, 240);
    return () => clearTimeout(timer);
  }, [complete, id]);
  useLayoutEffect(() => {
    studioStorage.setItem(key, JSON.stringify(progress));
  }, [key, progress]);

  const needsEdit =
    !!task &&
    [
      'title',
      'style',
      'move',
      'insert',
      'create',
      'rename',
      'describe',
      'place',
      'imageSize',
      'effect',
      'trigger',
      'timing',
    ].includes(id) &&
    !editing;
  const needsAnnotate =
    (id === 'link' || id === 'connect') && (editing || preview);
  const needsPanel =
    !needsAnnotate &&
    [
      'insert',
      'describe',
      'place',
      'create',
      'rename',
      'trigger',
      'timing',
      'link',
      'connect',
    ].includes(id) &&
    !panel;
  const guide = needsEdit
    ? 'edit'
    : needsPanel
      ? 'panel'
      : id === 'note' && !editing && !preview
        ? writing
          ? 'compose'
          : 'pin'
        : id === 'phone' && !preview
          ? 'preview'
          : id === 'inspect'
            ? preview
              ? 'phone'
              : 'preview'
            : id === 'play' || (id === 'navigate' && !preview)
              ? 'preview'
              : id === 'annotate' || needsAnnotate
                ? 'note'
                : id;
  let instruction: string = task?.[2] || '';
  if (needsEdit)
    instruction = 'Choose Edit at the top to continue working on the canvas.';
  else if (id === 'title' && page !== 'home')
    instruction = 'Open the page picker in the top bar and return to Home.';
  else if (needsPanel)
    instruction = 'Use the panel icon in the top bar to show the side panel.';
  else if (guide === 'note' && course === 'mcp')
    instruction =
      'Choose Annotate to find Connect AI via MCP in the side panel.';
  else if (guide === 'pin')
    instruction = 'Click an element on the canvas to attach a comment to it.';
  else if (guide === 'compose')
    instruction =
      'Type a request, then choose Add annotation. Only you can see it in practice.';
  else if (guide === 'preview' && writing)
    instruction =
      'Finish your comment or choose Cancel before opening Preview.';
  else if (guide === 'preview' && id === 'phone')
    instruction = 'Return to Preview to check the phone layout.';
  const finished = !task;
  const count = progress.done.length;
  const label = finished
    ? count === lessons.length
      ? 'Practice complete'
      : 'End of practice'
    : task[1];
  useLayoutEffect(() => {
    const node = bar.current!;
    const studio = node.parentElement!;
    const update = () =>
      studio.style.setProperty('--lesson-height', node.offsetHeight + 'px');
    const observer = new ResizeObserver(update);
    update();
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if ((guide !== 'title' && guide !== 'effect') || page !== 'home') return;
    const frame = document.querySelector<HTMLIFrameElement>(
      '.nb-frame iframe[title="Website canvas"]',
    );
    if (!frame) return;
    const mark = document.createElement('style');
    mark.textContent =
      outlined +
      ':not([contenteditable]){outline:2px dashed var(--studio-selection, #0871f6);outline-offset:4px;border-radius:4px}';
    const add = () => frame.contentDocument?.head?.appendChild(mark);
    frame.addEventListener('load', add);
    add();
    return () => {
      frame.removeEventListener('load', add);
      mark.remove();
    };
  }, [guide, page]);
  useLayoutEffect(() => {
    if (!menu) return;
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, [menu]);
  function close() {
    showMenu(false);
    confirmReset(false);
  }
  return (
    <div
      className="practice-strip"
      ref={bar}
      data-guide={guide || 'finished'}
      data-task={id || 'finished'}
      data-filled={hasText}
    >
      <button
        className="practice-index"
        type="button"
        aria-label="Practice checklist"
        aria-haspopup="dialog"
        onClick={() => showMenu(true)}
      >
        <span>
          <ListChecks size={17} />
          Practice{' '}
          <b>
            {finished ? count : index + 1}/{lessons.length}
          </b>
          <ChevronDown size={14} />
        </span>
        <span className="practice-progress" aria-hidden="true">
          {lessons.map(([key]) => (
            <i
              key={key}
              data-state={
                progress.done.includes(key)
                  ? 'done'
                  : id === key
                    ? 'active'
                    : ''
              }
            />
          ))}
        </span>
      </button>
      <div className="practice-copy" aria-live="polite" aria-atomic="true">
        <strong key={label}>
          {finished && <Check />}
          {label}
        </strong>
        <p>
          {finished
            ? 'Your sample stays here in this browser. Open the checklist to retry a task or restart.'
            : instruction}
        </p>
      </div>
      {/* oxlint-disable-next-line next/no-html-link-for-pages -- Full navigation discards the practice transport. */}
      <a
        className="practice-exit"
        href="/workspace"
        aria-label={finished ? 'Back to projects' : 'Exit practice'}
        title={finished ? 'Back to projects' : 'Exit practice'}
      >
        <span>{finished ? 'Back to projects' : 'Exit practice'}</span>
        {finished ? <ArrowRight /> : <X />}
      </a>
      {menu && (
        <dialog
          className="studio-tutorial practice-menu"
          ref={dialog}
          aria-labelledby="practice-dialog-heading"
          onKeyDown={(e) => e.stopPropagation()}
          onCancel={close}
        >
          <div className="practice-menu-title">
            <h2 id="practice-dialog-heading">
              {reset
                ? 'Restart practice?'
                : course === 'basics'
                  ? 'Your practice site'
                  : courseName}
            </h2>
            <button type="button" onClick={close} aria-label="Close checklist">
              <X />
            </button>
          </div>
          {reset ? (
            <>
              <p>
                Restarting clears this lesson’s sample edits and progress in
                this browser. Your other lessons and real projects stay
                unchanged.
              </p>
              <div className="practice-menu-actions">
                <button type="button" onClick={() => confirmReset(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="practice-action"
                  onClick={() => restartPractice(account)}
                >
                  Restart practice
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                {count} of {lessons.length} tasks complete. Edits and notes stay
                in this browser. You can leave and come back anytime.
              </p>
              <ol>
                {lessons.map(([item, name], i) => (
                  <li
                    key={item}
                    aria-current={item === id ? 'step' : undefined}
                  >
                    <span>
                      {progress.done.includes(item) ? <Check /> : i + 1}
                    </span>
                    {name}
                    {progress.skipped.includes(item) && (
                      <button
                        type="button"
                        onClick={() => {
                          setProgress((p) => ({
                            ...p,
                            skipped: p.skipped.filter((x) => x !== item),
                          }));
                          close();
                        }}
                      >
                        Retry
                      </button>
                    )}
                  </li>
                ))}
              </ol>
              <div className="practice-menu-actions">
                <button type="button" onClick={() => confirmReset(true)}>
                  <RotateCcw />
                  Restart
                </button>
                {!finished && (
                  <button
                    type="button"
                    onClick={() => {
                      setProgress((p) => ({
                        ...p,
                        skipped: [...p.skipped, id],
                      }));
                      close();
                    }}
                  >
                    Skip this task
                  </button>
                )}
              </div>
            </>
          )}
        </dialog>
      )}
    </div>
  );
}
