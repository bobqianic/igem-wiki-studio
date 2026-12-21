'use client';
import { ReviewConflicts } from './conflict-review';
import { MergeReview, type Choices } from '../document/merge-review';
import { mergeLayouts } from '../document/history';
import { useMemo } from 'react';
import { PageImpact } from '../studio-pages';
import {
  ArrowLeft,
  Layers,
  PanelLeft,
  PanelRight,
  Undo2,
  Redo2,
  Bot,
  Eye,
  Save,
} from 'lucide-react';
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverTitle,
} from '@/components/ui/popover';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { AiLinkDialog } from '../ai-link-dialog';
import { LayoutTemplate, Focus, Files } from 'lucide-react';
import { StudioPreview } from '../studio-preview';
import { type StudioController } from './use-studio-controller';

export function StudioHeader({
  controller,
  embedded,
  draft,
  redoDesign,
  undoDesign,
  saveDesign,
  savingDesign,
}: {
  controller: StudioController;
  embedded?: boolean;
  draft?: boolean;
  redoDesign?: () => void;
  undoDesign?: () => void;
  saveDesign?: () => void;
  savingDesign?: boolean;
}) {
  const {
    page,
    ctx,
    history,
    dispatch,
    setBase,
    changed,
    dirty,
    save,
    syncState,
    conflict,
    setConflict,
    disabled,
    error,
    notice,
    setNotice,
  } = controller.document;
  const comparison = useMemo(() => {
    const source = conflict?.comparison;
    if (!conflict || !source) return;
    const compare = (choices?: Choices) => {
      const review = new MergeReview(choices);
      const result = mergeLayouts(
        source.original,
        source.local,
        conflict.remote,
        false,
        review,
      );
      return { ...result, review };
    };
    return { items: compare().review.items, compare };
  }, [conflict]);
  const { layersPanel, inspectorPanel, layersHidden, inspectorHidden } =
    controller.workspace;
  const {
    studioPages,
    pageIsCustom,
    pageName,
    deletePageOpen,
    setDeletePageOpen,
    deletingPage,
    deleteCurrentPage,
  } = controller.navigation;
  const {
    preview,
    setPreview,
    previewOpened,
    previewData,
    previewAnchor,
    openPreview,
  } = controller.preview;
  const { pagePeers, projectPeers, goToPeer, peerLabel } =
    controller.collaboration;
  const { textDirty, elementText, inlineText } = controller.inspector;
  const { aiLinkOpen, setAiLinkOpen } = controller.connections;
  return (
    <>
      <div
        className="studio-topbar"
        data-draft-only={!!draft && !dirty && !ctx.busy && !conflict}
        inert={preview || Boolean(elementText && inlineText)}
      >
        {!embedded && (
          <>
            <button
              className="studio-icon"
              onClick={ctx.exit}
              disabled={dirty || ctx.locked || ctx.busy}
              title="Close studio (save or discard drafts first)"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="studio-brand">
              <Layers size={20} />
              <div>
                <strong>Website Studio</strong>
                <small>
                  {page === 'home' ? 'Home' : page.replaceAll('-', ' ')}{' '}
                  <span>
                    {' / '}
                    {syncState === 'invalid' && changed
                      ? 'Not synced — fix the highlighted values'
                      : syncState === 'retry' && changed
                        ? 'Offline — retrying'
                        : changed
                          ? 'Syncing…'
                          : ctx.live
                            ? 'Live · all changes saved'
                            : 'Saved layout'}
                  </span>
                </small>
              </div>
            </div>
            {ctx.projectId && ctx.data['site:template']?.value && (
              <button
                className="studio-template-entry"
                title="Edit the template, site theme and linked components"
                disabled={disabled || dirty}
                onClick={() => controller.workspace.setDesignTarget('')}
              >
                <LayoutTemplate size={16} />
                Template
              </button>
            )}
            <button
              className="studio-pages-shortcut"
              data-visible={layersHidden}
              title="Pages and navigation"
              onClick={() => {
                if (window.innerWidth < 930) inspectorPanel.current?.collapse();
                layersPanel.current?.expand();
                controller.workspace.setSidebarTab('pages');
              }}
            >
              <Files size={16} />
              Pages
            </button>
            <div className="studio-panel-toggles">
              <button
                aria-label="Focus canvas"
                aria-pressed={layersHidden && inspectorHidden}
                title="Focus canvas or restore both panels"
                onClick={() => {
                  if (layersHidden && inspectorHidden) {
                    layersPanel.current?.expand();
                    if (window.innerWidth >= 930)
                      inspectorPanel.current?.expand();
                  } else {
                    layersPanel.current?.collapse();
                    inspectorPanel.current?.collapse();
                  }
                }}
              >
                <Focus size={16} />
                <span className="studio-tool-label">
                  {layersHidden && inspectorHidden ? 'Restore' : 'Focus'}
                </span>
              </button>
              <button
                title={layersHidden ? 'Show Layers panel' : 'Hide Layers panel'}
                aria-label={
                  layersHidden ? 'Show Layers panel' : 'Hide Layers panel'
                }
                aria-pressed={!layersHidden}
                onClick={() =>
                  layersHidden
                    ? (window.innerWidth < 930 &&
                        inspectorPanel.current?.collapse(),
                      layersPanel.current?.expand())
                    : layersPanel.current?.collapse()
                }
              >
                <PanelLeft size={17} />
                <span className="studio-tool-label">Layers</span>
              </button>
              <button
                title={
                  inspectorHidden
                    ? 'Show properties panel'
                    : 'Hide properties panel'
                }
                aria-label={
                  inspectorHidden
                    ? 'Show properties panel'
                    : 'Hide properties panel'
                }
                aria-pressed={!inspectorHidden}
                onClick={() =>
                  inspectorHidden
                    ? (window.innerWidth < 930 &&
                        layersPanel.current?.collapse(),
                      inspectorPanel.current?.expand())
                    : inspectorPanel.current?.collapse()
                }
              >
                <PanelRight size={17} />
                <span className="studio-tool-label">Design</span>
              </button>
            </div>
          </>
        )}
        <div className="studio-history">
          <button
            title="Undo (Ctrl/⌘ Z)"
            disabled={disabled || (!undoDesign && !history.past.length)}
            onClick={undoDesign ?? (() => dispatch({ type: 'undo' }))}
          >
            <Undo2 size={17} />
          </button>
          <button
            title="Redo (Ctrl/⌘ Shift Z)"
            disabled={disabled || (!redoDesign && !history.future.length)}
            onClick={redoDesign ?? (() => dispatch({ type: 'redo' }))}
          >
            <Redo2 size={17} />
          </button>
        </div>
        {(!embedded || projectPeers.length > 0 || !!ctx.people?.length) && (
          <div className="studio-presence">
            {ctx.live ? (
              <>
                {projectPeers.slice(0, 5).map((peer) => (
                  <button
                    key={peer.id}
                    className={
                      'studio-peer-chip' +
                      (peer.page === page ? '' : ' is-away')
                    }
                    style={{ background: peer.color }}
                    title={peerLabel(peer) + ' — click to go there'}
                    aria-label={'Go to ' + peerLabel(peer)}
                    onClick={() => goToPeer(peer)}
                  >
                    {peer.name.slice(0, 1).toUpperCase()}
                  </button>
                ))}
                <Popover>
                  <PopoverTrigger
                    className="studio-presence-count"
                    title="Open editor and AI sessions; a person may have several pages open"
                    disabled={!projectPeers.length}
                  >
                    {projectPeers.length
                      ? embedded
                        ? 'Sessions'
                        : `${projectPeers.length} editing session${projectPeers.length === 1 ? '' : 's'}` +
                          (pagePeers.length
                            ? ` · ${pagePeers.length} here`
                            : '')
                      : 'Only you editing'}
                  </PopoverTrigger>
                  <PopoverContent
                    className="studio-presence-list"
                    align="end"
                    sideOffset={8}
                  >
                    <PopoverTitle>Editing now</PopoverTitle>
                    <ul>
                      {projectPeers.map((peer) => (
                        <li key={peer.id}>
                          <button
                            type="button"
                            title={peerLabel(peer)}
                            onClick={() => goToPeer(peer)}
                          >
                            <i style={{ background: peer.color }}>
                              {peer.name.slice(0, 1).toUpperCase()}
                            </i>
                            <span>
                              <strong>{peer.name}</strong>
                              <small>
                                {peer.page === page
                                  ? 'On this page'
                                  : 'On ' + pageName(peer.page)}
                                {peer.selection?.label
                                  ? ' · ' + peer.selection.label
                                  : ''}
                              </small>
                            </span>
                            <em>{peer.page === page ? 'Show' : 'Go'}</em>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </PopoverContent>
                </Popover>
              </>
            ) : (
              <>
                {(ctx.people || []).slice(0, 4).map((p) => (
                  <span key={p.id} title={p.name}>
                    {p.name.slice(0, 1).toUpperCase()}
                  </span>
                ))}
                {(ctx.people?.length || 0) > 0 && (
                  <small>{ctx.people!.length} editing</small>
                )}
              </>
            )}
          </div>
        )}
        {!embedded && (
          <button
            onClick={() => setAiLinkOpen(true)}
            title="Create a link that lets an AI assistant edit this wiki"
          >
            <Bot size={16} />
            Connect AI
          </button>
        )}
        <Dialog open={deletePageOpen} onOpenChange={setDeletePageOpen}>
          <DialogContent className="studio-confirm-dialog">
            <DialogTitle>Delete this page?</DialogTitle>
            <DialogDescription>
              <PageImpact slug={page} />
            </DialogDescription>
            <div className="studio-dialog-actions">
              <button
                className="studio-danger"
                disabled={deletingPage}
                onClick={() => void deleteCurrentPage()}
              >
                {deletingPage ? 'Deleting…' : 'Delete page'}
              </button>
              <button
                disabled={deletingPage}
                onClick={() => setDeletePageOpen(false)}
              >
                Cancel
              </button>
            </div>
          </DialogContent>
        </Dialog>
        <AiLinkDialog
          open={aiLinkOpen}
          onTemplate={
            ctx.data['site:template']?.value && !dirty && !disabled
              ? () => controller.workspace.setDesignTarget('!ai')
              : undefined
          }
          onOpenChange={setAiLinkOpen}
          page={page}
          pageTitle={
            studioPages.find((p) => p.slug === page)?.title || 'this page'
          }
        />
        {!embedded && (
          <button
            onClick={() => {
              openPreview();
            }}
            disabled={ctx.locked}
          >
            <Eye size={16} />
            {preview ? 'Design' : 'Preview'}
          </button>
        )}
        <button
          className="studio-primary"
          onClick={changed ? () => void save() : saveDesign}
          disabled={disabled || (!changed && !saveDesign)}
        >
          <Save size={15} />
          {ctx.busy || savingDesign
            ? 'Saving…'
            : saveDesign && !changed
              ? 'Save now'
              : changed
                ? draft
                  ? 'Save page'
                  : 'Save now'
                : 'Saved'}
        </button>
      </div>
      {(ctx.error || error || notice || ctx.locked) && (
        <div
          className={
            'studio-notice' + (error || ctx.error ? ' studio-warning' : '')
          }
          role={error || ctx.error ? 'alert' : 'status'}
        >
          {ctx.error ||
            error ||
            (ctx.locked
              ? 'Save or cancel the open text field before changing the layout.'
              : notice)}
        </div>
      )}
      {conflict && (
        <div className="studio-conflict" role="alert">
          <strong>A teammate changed the same properties.</strong>
          {comparison?.items.length ? (
            <ReviewConflicts
              items={comparison.items}
              revision={conflict.version}
              disabled={ctx.busy || ctx.locked}
              onResolve={(choices) => {
                const result = comparison.compare(choices);
                if (!result.review.complete || result.conflicts.length)
                  throw Error(
                    'These choices do not produce a valid layout. Check the edits and try again.',
                  );
                dispatch({
                  type: 'reset',
                  value: result.layout,
                  previous: conflict.remote,
                });
                setBase({ layout: conflict.remote, version: conflict.version });
                setConflict(null);
                setNotice(
                  'Conflicts resolved. Review your draft before saving.',
                );
              }}
            />
          ) : (
            <span>{conflict.fields.join(', ')}</span>
          )}
          <button
            onClick={() => {
              dispatch({
                type: 'reset',
                value: conflict.theirs ?? conflict.remote,
              });
              setBase({ layout: conflict.remote, version: conflict.version });
              setConflict(null);
            }}
          >
            {conflict.theirs
              ? 'Use their conflicting values'
              : 'Discard my layout draft'}
          </button>
          <button
            onClick={() => {
              dispatch({
                type: 'reset',
                value: conflict.merged,
                previous: conflict.remote,
              });
              setBase({ layout: conflict.remote, version: conflict.version });
              setConflict(null);
              setNotice(
                'Your conflicting values are kept in the draft. Review, then save.',
              );
            }}
          >
            Keep my conflicting values
          </button>
        </div>
      )}
      {previewOpened && (
        <StudioPreview
          projectId={ctx.projectId}
          active={preview}
          page={page}
          onClose={() => setPreview(false)}
          data={previewData}
          dirty={changed || textDirty}
          anchor={previewAnchor}
        />
      )}
    </>
  );
}
