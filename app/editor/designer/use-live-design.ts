import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  canvasPatch,
  expandCanvasPatch,
  type CanvasPatch,
} from '../../document/live-design';
import { mergeDesign } from '../../document/template-outline';
import { validateDesign, type Design } from '../../document/template-design';
import type { CanvasContextValue } from '../../page-canvas';

const none = new Map<string, CanvasPatch>();
const empty = () => none;
const noop = () => () => {};

export type CanvasSharing = ReturnType<typeof useLiveDesign>;

// The canvas and the inspector share this composite. History, backups and
// outgoing edits stay local so unrelated live changes are never committed.
export function useLiveDesign({
  ctx,
  state,
  local,
  typing,
  active,
  reviewing,
}: {
  ctx: CanvasContextValue;
  state?: { version: number; design: Design };
  local?: Design;
  typing?: Design;
  active: boolean;
  reviewing: boolean;
}) {
  const channel = ctx.liveCanvas;
  const [showCursors, setShowCursors] = useState(true);
  const peers = ctx.peers || [];
  const hasAudience = peers.some((peer) => !peer.id.startsWith('ai-'));
  useEffect(() => {
    channel?.motion.setEnabled(hasAudience && active);
    return () => channel?.motion.setEnabled(false);
  }, [channel, hasAudience, active]);
  const incoming = useSyncExternalStore(
    channel?.subscribe ?? noop,
    channel?.snapshot ?? empty,
    empty,
  );
  // A repaint in the middle of contenteditable input would destroy the caret.
  const prior = useRef(incoming);
  useLayoutEffect(() => {
    if (!typing) prior.current = incoming;
  }, [incoming, typing]);
  const frames = typing ? prior.current : incoming;
  const outgoing = typing ?? local;
  const patch = useMemo(() => {
    if (!state || !outgoing || !active || !hasAudience) return null;
    try {
      return canvasPatch(state.design, outgoing, state.version);
    } catch {
      return null;
    }
  }, [state, outgoing, active, hasAudience]);
  useEffect(() => {
    channel?.send(patch);
  }, [channel, patch]);
  useEffect(() => () => channel?.send(null), [channel]);
  const result = useMemo(() => {
    const authors = new Set<string>();
    let design = local;
    if (active && !reviewing && state) {
      for (const [id, parts] of frames) {
        if (parts.version !== state.version) continue;
        try {
          const next = expandCanvasPatch(state.design, parts);
          // The local value always wins a disputed range. The normal revision
          // merge handles the real conflict when either user applies an edit.
          design = design
            ? validateDesign(
                mergeDesign(state.design, next, design, [], () => ctx.data),
              )
            : next;
          authors.add(id);
        } catch {
          // Skip an incompatible combination without losing other previews.
        }
      }
    }
    return { design, authors };
  }, [frames, active, reviewing, state, local, ctx.data]);
  return {
    ...result,
    showCursors,
    setShowCursors,
    sending: !!patch && !!ctx.live,
  };
}
