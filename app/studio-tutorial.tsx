'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CircleHelp,
  List,
  MousePointer2,
  PanelsTopLeft,
  Images,
  Files,
  Plug,
  CloudUpload,
  Clapperboard,
  ChevronRight,
  X,
} from 'lucide-react';
import { practiceUrl } from './project-api';
import {
  lessons,
  lessonKey,
  readProgress,
  courses,
  advancedCourses,
  practiceAccount,
} from './practice-progress';
import { studioStorage } from './studio-storage';
import './studio-tutorial.css';

type Step = {
  id: string;
  title: string;
  target: string;
  body: string;
  tip?: string;
  editPanel?: boolean;
};

const workspace: Step[] = [
  {
    id: 'start',
    title: 'Start your first website',
    target: '.library-start-actions',
    body: 'Choose Start from scratch for a blank canvas, or Build with AI to connect an assistant through MCP.',
    tip: 'This is a walkthrough. Press × to pause and try a step. Choose Tutorial to pick up where you left off.',
  },
  {
    id: 'template',
    title: 'Start with a design',
    target: '.library-team-card',
    body: 'Select Use template, name your site and choose Create & open editor. You’ll get a copy of the design.',
    tip: 'You can change the copy without affecting other sites.',
  },
  {
    id: 'reuse',
    title: 'Save a reusable template',
    target: '.library-team-heading button',
    body: 'Choose Create template, enter a name and add any pages you need. Starting design lets you copy a project or another template.',
    tip: 'You can create a template before you have a website.',
  },
  {
    id: 'fonts',
    title: 'Add your team’s fonts',
    target: '.library-project-title .manage-fonts',
    body: 'Open Font library to browse Google Fonts or upload a font file. Added fonts appear in the text controls across your projects.',
  },
  {
    id: 'open',
    title: 'Continue in the editor',
    target: '.library-project-actions .studio-primary',
    body: 'Choose Continue, then open a project or create one. The next part of the tutorial starts inside that site.',
    tip: 'You can also open the tutorial anytime using the question mark in Studio.',
  },
];

const editor: Step[] = [
  {
    id: 'edit',
    title: 'Get to know the canvas',
    target: '.nb-switch [aria-label="Edit"]',
    body: 'Choose Edit to work on the page. Click an object to see its properties. Double-click text to type directly on the canvas.',
    tip: 'Pause with × to try a step. The question mark brings you back here.',
  },
  {
    id: 'insert',
    title: 'Add a headline',
    target: '.unified-rail .studio-insert-button',
    editPanel: true,
    body: 'Open Insert element and drag Text onto the canvas. Drop it inside the highlighted section, then double-click to replace the text.',
    tip: 'Try entering your project name, then select a word to change its size or color.',
  },
  {
    id: 'media',
    title: 'Place an image',
    target: '.unified-rail .library-open',
    editPanel: true,
    body: 'Choose Media to upload a file or reuse an existing one. Drag an image onto the canvas, then drag a corner to resize it.',
    tip: 'To replace an image while keeping its frame, drop a new image on top of it.',
  },
  {
    id: 'objects',
    title: 'Arrange objects',
    target: '.studio-tool-tabs [aria-label="Layers"]',
    editPanel: true,
    body: 'Drag an object to move it. Shift-click several objects to align or group them. Open Layers to select an object hidden behind another.',
    tip: 'Undo your last edit with Ctrl+Z on Windows or ⌘Z on Mac.',
  },
  {
    id: 'pages',
    title: 'Organize pages and menus',
    target: '.studio-tool-tabs [aria-label="Pages"]',
    editPanel: true,
    body: 'Use Pages to add a page and arrange the navigation menu. Use the page picker in the top bar to switch pages.',
    tip: 'Sidebar controls the section links within a page.',
  },
  {
    id: 'history',
    title: 'Check your changes',
    target: '.studio-tool-tabs [aria-label="Properties"]',
    editPanel: true,
    body: 'Studio saves as you work. Look for Saved at the bottom of the panel before closing the editor.',
    tip: 'To recover a previous design, go back to the Properties overview and open History. Compare versions before restoring anything.',
  },
  {
    id: 'site',
    title: 'Set the site identity',
    target: '.nb-bar .nb-move',
    body: 'Open Site to set your website title and description. Select the header or footer on the canvas to edit the logo, links and layout.',
  },
  {
    id: 'annotate',
    title: 'Ask for a change',
    target:
      '.nb-switch [aria-label="Annotate"], .nb-switch [aria-label="Review"]',
    body: 'Select Annotate, click the object you mean and write a specific request. Choose Add annotation to share it with the team.',
    tip: 'Try “Make this heading fit on one line on mobile.” Teammates can reply on the same pin.',
  },
  {
    id: 'ai',
    title: 'Connect AI through MCP',
    target: '.nb-heading .nb-private',
    body: 'In Annotate, open the MCP connection settings. Choose the access level, then paste the private connection URL into your AI client.',
    tip: 'Ask your assistant to read team annotations and flag conflicts first. Keep the link private.',
  },
  {
    id: 'preview',
    title: 'Test the site on a phone',
    target: '.nb-bar .nb-size',
    body: 'Select Preview, then use the screen menu to choose Phone. Check that your heading fits and your links work. Try Desktop again before publishing.',
    tip: 'Choose Edit to return to the canvas.',
  },
  {
    id: 'publish',
    title: 'Publish when you’re ready',
    target: '.nb-bar .wiki-trigger',
    body: 'Wait for your edits to save. Publish wiki opens the iGEM publishing steps. Paste the full wiki URL, verify the team and year, and enter the team ID.',
    tip: 'For a file copy, return to All projects and choose Download website files from the project’s ⋯ menu.',
  },
];

type Surface = 'workspace' | 'editor';
type Options = {
  surface: Surface;
  account?: string;
  onContinue?: () => void;
  showEdit?: () => void;
  ready?: boolean;
};

const progressKey = (surface: Surface) => 'studio-tutorial-' + surface;

export function StudioTutorial({
  surface,
  account,
  onContinue,
  showEdit,
  ready = true,
}: Options) {
  const inEditor = surface === 'editor';
  const [welcome, setWelcome] = useState(false);
  const [steps, setSteps] = useState<Step[] | null>(() =>
    inEditor &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('tutorial') === '1'
      ? editor
      : null,
  );
  const [progress, setProgress] = useState(
    () => studioStorage.getItem(progressKey(surface)) || '',
  );
  const trigger = useRef<HTMLButtonElement>(null);
  function start() {
    setWelcome(false);
    const items = inEditor
      ? editor
      : workspace.filter(
          (item) =>
            item.id !== 'template' ||
            document.querySelector('.library-team-card'),
        );
    setSteps(items);
  }
  useEffect(() => {
    if (!inEditor || !ready) return;
    const location = new URL(window.location.href);
    if (location.searchParams.get('tutorial') !== '1') return;
    location.searchParams.delete('tutorial');
    try {
      window.history.replaceState(window.history.state, '', location);
    } catch {
      /* Sandboxed source previews may not change the address. */
    }
  }, [inEditor, ready]);
  const label = progress ? 'Resume tutorial' : 'Tutorial';
  const Icon = inEditor ? CircleHelp : BookOpen;
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={
          inEditor
            ? 'nb-icon tutorial-launch'
            : 'tutorial-launch library-tutorial'
        }
        aria-haspopup="dialog"
        aria-label={label}
        title={label}
        data-paused={!!progress}
        onClick={() => setWelcome(true)}
      >
        <Icon size={16} />
        {!inEditor && <span>Tutorial</span>}
      </button>
      {welcome &&
        ready &&
        createPortal(
          <TutorialWelcome
            inEditor={inEditor}
            account={account}
            resume={!!progress}
            tour={start}
            close={() => setWelcome(false)}
          />,
          document.body,
        )}
      {steps &&
        ready &&
        createPortal(
          <TourDialog
            surface={surface}
            steps={steps}
            initial={progress}
            showEdit={showEdit}
            onClose={(id, follow) => {
              setProgress(id);
              studioStorage.setItem(progressKey(surface), id);
              setSteps(null);
              trigger.current?.focus({ preventScroll: true });
              if (follow) onContinue?.();
            }}
          />,
          document.body,
        )}
    </>
  );
}

function TutorialWelcome({
  inEditor,
  account,
  resume,
  tour,
  close,
}: {
  inEditor: boolean;
  account?: string;
  resume: boolean;
  tour: () => void;
  close: () => void;
}) {
  const [practice] = useState(() =>
    account ? readProgress(lessonKey(account)) : undefined,
  );
  const remaining = lessons.find(
    (item) =>
      !practice?.done.includes(item[0]) && !practice?.skipped.includes(item[0]),
  );
  const started =
    practice && (practice.done.length > 0 || practice.skipped.length > 0);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      className="studio-tutorial tutorial-welcome"
      ref={dialog}
      aria-labelledby="welcome-title"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={close}
    >
      <div className="tutorial-cover" aria-hidden="true">
        <div className="tutorial-mini-site">
          <div>
            <i />
            <i />
            <i />
          </div>
          <strong>
            My project
            <MousePointer2 size={29} fill="currentColor" />
          </strong>
          <span />
          <span />
        </div>
      </div>
      <button
        className="tutorial-dismiss"
        type="button"
        aria-label="Close tutorial"
        onClick={close}
      >
        <X size={17} />
      </button>
      <div className="tutorial-welcome-copy">
        <h2 id="welcome-title">
          {started
            ? remaining
              ? 'Continue practicing'
              : 'Your practice site'
            : 'Learn by editing'}
        </h2>
        <p>
          {started
            ? remaining
              ? `${practice.done.length} of ${lessons.length} tasks complete. Pick up where you left off with “${remaining[1]}”.`
              : 'Explore your edited sample, or open the practice checklist to start again.'
            : 'Try seven tasks on a sample website. Each step updates as you work, and your practice edits stay in this browser.'}
        </p>
        <a
          className="tutorial-try"
          href={practiceUrl}
          target={inEditor ? '_blank' : undefined}
          rel="noopener"
          onClick={inEditor ? close : undefined}
        >
          {started && remaining ? 'Resume practice' : 'Open practice site'}{' '}
          <ArrowRight size={17} />
        </a>
        <button className="tutorial-tour" type="button" onClick={tour}>
          <PanelsTopLeft size={16} />
          {resume ? 'Resume' : 'Take'} the {inEditor ? 'editor' : 'workspace'}{' '}
          tour
        </button>
        <section className="tutorial-more">
          <h3>More lessons</h3>
          {advancedCourses.map((course) => {
            const Icon = {
              pages: Files,
              media: Images,
              animation: Clapperboard,
              mcp: Plug,
              publish: CloudUpload,
            }[course];
            const { title, steps } = courses[course];
            const count = account
              ? readProgress(lessonKey(practiceAccount(account, course))).done
                  .length
              : 0;
            return (
              <a
                key={course}
                href={practiceUrl + '&lesson=' + course}
                aria-label={title}
                target={inEditor ? '_blank' : undefined}
                rel="noopener"
                onClick={inEditor ? close : undefined}
              >
                <Icon size={17} />
                {title}
                <small>
                  {count === steps.length
                    ? 'Complete'
                    : count
                      ? count + '/' + steps.length
                      : course === 'mcp' || course === 'publish'
                        ? 'Simulation'
                        : ''}
                </small>
                <ChevronRight size={15} />
              </a>
            );
          })}
        </section>
      </div>
    </dialog>
  );
}

function TourDialog({
  surface,
  steps,
  initial,
  showEdit,
  onClose,
}: {
  surface: Surface;
  steps: Step[];
  initial: string;
  showEdit?: () => void;
  onClose: (id: string, follow?: boolean) => void;
}) {
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      steps.findIndex((s) => s.id === initial),
    ),
  );
  const [contents, setContents] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLElement>(null);
  const spot = useRef<HTMLDivElement>(null);
  const [missingPanel, setMissingPanel] = useState(false);
  const step = steps[index];
  const last = index === steps.length - 1;
  const handoff = last && surface === 'workspace';
  const section = surface === 'workspace' ? 'Workspace' : 'Editor';
  function move(next: number) {
    setContents(false);
    setIndex(next);
  }
  useLayoutEffect(() => {
    const root = dialog.current!;
    const original = window.scrollY;
    root.showModal();
    return () => {
      root.close();
      if (surface === 'workspace')
        window.scrollTo({ top: original, behavior: 'instant' });
    };
  }, [surface]);
  useEffect(() => {
    studioStorage.setItem(progressKey(surface), step.id);
  }, [surface, step.id]);

  // Measure only while the guide is open. The canvas and panel may mount
  // asynchronously, and the same tools move into a bottom sheet on phones.
  useLayoutEffect(() => {
    const box = card.current!;
    const ring = spot.current!;
    const root = dialog.current!;
    let frame = 0;
    let watched: Element | null = null;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(position);
    };
    const resize = new ResizeObserver(schedule);
    function position() {
      const w = root.clientWidth,
        h = root.clientHeight;
      const pad = 12,
        gap = 18;
      const width = box.offsetWidth;
      const clamp = (n: number, max: number) =>
        Math.max(pad, Math.min(n, max - pad));
      const resolve = (selector: string) =>
        [...document.querySelectorAll<HTMLElement>(selector)].find(
          (el) => el.offsetWidth && el.offsetHeight,
        );
      let target = !contents ? resolve(step.target) : undefined;
      setMissingPanel(Boolean(!target && step.editPanel && !contents));
      if (!target && !contents) {
        if (step.id === 'open') target = resolve('.library-start-actions');
        if (step.editPanel) target = resolve('.nb-switch [aria-label="Edit"]');
        if (step.id === 'ai')
          target = resolve('.nb-switch [aria-label="Annotate"]');
      }
      if (target !== watched) {
        if (watched) resize.unobserve(watched);
        watched = target ?? null;
        if (watched) resize.observe(watched);
      }
      const r = target?.getBoundingClientRect();
      const x = Math.max(4, (r?.left ?? 0) - 5),
        y = Math.max(4, (r?.top ?? 0) - 5);
      const right = Math.min(w - 4, (r?.right ?? 0) + 5),
        bottom = Math.min(h - 4, (r?.bottom ?? 0) + 5);
      ring.hidden = !r || right <= x || bottom <= y;
      // On small screens let the instructions scroll in the free space
      // above or below the control instead of covering it.
      const canSitBeside =
        right + gap + width <= w - pad || x - gap - width >= pad;
      const room = Math.floor(Math.max(y, h - bottom) - gap - pad);
      box.style.maxHeight =
        !ring.hidden && !canSitBeside && room > 110 ? room + 'px' : '';
      const height = box.offsetHeight;
      let left = (w - width) / 2,
        top = (h - height) / 2;
      if (!ring.hidden) {
        Object.assign(ring.style, {
          left: x + 'px',
          top: y + 'px',
          width: right - x + 'px',
          height: bottom - y + 'px',
        });
        left = (x + right - width) / 2;
        top = (y + bottom - height) / 2;
        if (bottom + gap + height <= h - pad) top = bottom + gap;
        else if (y - gap - height >= pad) top = y - gap - height;
        else if (right + gap + width <= w - pad) left = right + gap;
        else if (x - gap - width >= pad) left = x - gap - width;
        else top = y + bottom > h ? pad : h - height - pad;
      }
      box.style.left = clamp(left, w - width) + 'px';
      box.style.top = clamp(top, h - height) + 'px';
    }
    if (!contents && surface === 'workspace') {
      const el =
        document.querySelector(step.target) ??
        document.querySelector('.library-start-actions');
      if (el) {
        const bounds = el.getBoundingClientRect();
        if (bounds.top < 12 || bounds.bottom > innerHeight - 12)
          el.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
    }
    box.scrollTop = 0;
    box.focus({ preventScroll: true });
    position();
    resize.observe(box);
    resize.observe(root);
    const changes = new MutationObserver(schedule);
    const studio = document.querySelector('.nb-studio');
    if (studio && !contents)
      changes.observe(studio, { childList: true, subtree: true });
    window.addEventListener('scroll', schedule, true);
    return () => {
      resize.disconnect();
      changes.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule, true);
    };
  }, [step, contents, surface]);

  return (
    <dialog
      ref={dialog}
      className="studio-tutorial"
      aria-labelledby="tutorial-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose(step.id);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (contents || e.altKey || e.metaKey || e.ctrlKey) return;
        if (e.key === 'ArrowLeft' && index) move(index - 1);
        if (e.key === 'ArrowRight' && !last) move(index + 1);
      }}
    >
      <div ref={spot} className="tutorial-spot" hidden aria-hidden="true" />
      <section ref={card} className="tutorial-card" tabIndex={-1}>
        <div className="tutorial-top">
          <button
            type="button"
            onClick={() => setContents(!contents)}
            aria-expanded={contents}
          >
            {contents ? <ArrowLeft size={16} /> : <List size={16} />}
            {contents ? 'Back to tutorial' : 'All steps'}
          </button>
          <span>
            {section} · {index + 1} of {steps.length}
          </span>
          <button
            type="button"
            aria-label="Pause tutorial"
            title="Pause tutorial (Esc)"
            onClick={() => onClose(step.id)}
          >
            <X size={17} />
          </button>
        </div>
        <div className="tutorial-track" aria-hidden="true">
          <i style={{ width: ((index + 1) / steps.length) * 100 + '%' }} />
        </div>
        {contents ? (
          <>
            <h2 id="tutorial-title">{section} tutorial</h2>
            <nav aria-label="Tutorial steps">
              {steps.map((item, i) => (
                <button
                  type="button"
                  key={item.id}
                  aria-current={i === index ? 'step' : undefined}
                  onClick={() => move(i)}
                >
                  <span>{i + 1}</span>
                  {item.title}
                </button>
              ))}
            </nav>
            <div className="tutorial-actions">
              <button type="button" onClick={() => onClose('')}>
                End tutorial
              </button>
              <button type="button" onClick={() => move(0)}>
                Start over
              </button>
            </div>
          </>
        ) : (
          <>
            <div aria-live="polite" aria-atomic="true">
              <h2 id="tutorial-title">{step.title}</h2>
              <p>{step.body}</p>
              {step.tip && <p className="tutorial-tip">{step.tip}</p>}
              {missingPanel &&
                (showEdit ? (
                  <button
                    type="button"
                    className="tutorial-show"
                    onClick={showEdit}
                  >
                    Show edit tools
                  </button>
                ) : (
                  <p>Open Edit and show the side panel to find this tool.</p>
                ))}
            </div>
            <div className="tutorial-actions">
              {index ? (
                <button type="button" onClick={() => move(index - 1)}>
                  <ArrowLeft size={15} />
                  Back
                </button>
              ) : (
                <button type="button" onClick={() => onClose('')}>
                  Skip tutorial
                </button>
              )}
              <button
                type="button"
                className="tutorial-next"
                onClick={() => (last ? onClose('', handoff) : move(index + 1))}
              >
                {handoff ? 'Continue' : last ? 'Finish' : 'Next'}
                {last && !handoff ? (
                  <Check size={16} />
                ) : (
                  <ArrowRight size={16} />
                )}
              </button>
            </div>
          </>
        )}
      </section>
    </dialog>
  );
}
