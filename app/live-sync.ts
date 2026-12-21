'use client';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createLiveCanvas } from './live-canvas';
import { projectFetch } from './project-api';

export type LiveSelection = {
  layerId: string;
  selector: string;
  label?: string;
} | null;
export type LivePeer = {
  id: string;
  userId: string;
  name: string;
  color: string;
  page: string;
  selection: LiveSelection;
};

/** Live editor channel: teammates' pages and selections, plus instant save notifications. */
export function useLiveChannel({
  enabled,
  projectId,
  page,
  onRevision,
}: {
  enabled: boolean;
  projectId?: string;
  page: string;
  onRevision: () => void;
}) {
  const [clientId] = useState(() =>
    typeof crypto === 'undefined' ? '' : crypto.randomUUID(),
  );
  const [canvas] = useState(() => createLiveCanvas(clientId));
  const [reconnect, restart] = useState(0);
  const [discussionVersion, refreshThreads] = useState(0);
  const [peers, setPeers] = useState<LivePeer[]>([]);
  const [connected, setConnected] = useState(false);
  const state = useRef<{ page: string; selection: LiveSelection }>({
    page,
    selection: null,
  });
  const revision = useRef(onRevision);
  useLayoutEffect(() => {
    revision.current = onRevision;
  }, [onRevision]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const publish = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      projectFetch('/api/live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          ...state.current,
          ...(document.hidden ? { selection: null } : {}),
        }),
      }).catch(() => {});
    }, 120);
  }, [clientId]);
  useEffect(() => {
    if (!enabled || !clientId || typeof EventSource === 'undefined') return;
    const params = new URLSearchParams({ clientId, page: state.current.page });
    if (projectId) {
      params.set('project', projectId);
      params.set('canvas', '1');
    }
    document.addEventListener('visibilitychange', publish);
    const source = new EventSource('/api/live?' + params);
    let retry: ReturnType<typeof setTimeout> | undefined;
    source.addEventListener('prose', (e) =>
      canvas.prose.receive(JSON.parse((e as MessageEvent).data)),
    );
    source.addEventListener('motion', (e) =>
      canvas.motion.receive(JSON.parse((e as MessageEvent).data)),
    );
    source.addEventListener('canvas', (event) =>
      canvas.receive(JSON.parse((event as MessageEvent).data)),
    );
    source.addEventListener('hello', () => {
      canvas.open(() => revision.current());
      setConnected(true);
      publish();
      // Catch up on anything saved while the stream was reconnecting.
      revision.current();
    });
    source.addEventListener('fonts', () =>
      window.dispatchEvent(new Event('studio-refresh-fonts')),
    );
    source.addEventListener('discussion', () => refreshThreads((v) => v + 1));
    source.addEventListener('presence', (event) => {
      const { peers } = JSON.parse((event as MessageEvent).data) as {
        peers: LivePeer[];
      };
      canvas.retain(new Set(peers.map((peer) => peer.id)));
      setPeers(peers.filter((peer) => peer.id !== clientId));
    });
    source.addEventListener('revision', (event) => {
      const { by } = JSON.parse((event as MessageEvent).data) as { by: string };
      if (by !== clientId) revision.current();
    });
    source.onerror = () => {
      canvas.disconnect();
      // EventSource stops retrying entirely after some proxy and HTTP errors.
      if (source.readyState === EventSource.CLOSED)
        retry = setTimeout(() => restart((n) => n + 1), 4000);
      setConnected(false);
      setPeers([]);
    };
    return () => {
      document.removeEventListener('visibilitychange', publish);
      clearTimeout(retry);
      source.close();
      canvas.disconnect();
      clearTimeout(timer.current);
      setConnected(false);
      setPeers([]);
    };
  }, [enabled, projectId, clientId, publish, canvas, reconnect]);
  const setSelection = useCallback(
    (page: string, selection: LiveSelection) => {
      const previous = state.current;
      if (
        previous.page === page &&
        previous.selection?.selector === selection?.selector &&
        previous.selection?.label === selection?.label
      )
        return;
      state.current = { page, selection };
      publish();
    },
    [publish],
  );
  return {
    clientId,
    canvas,
    peers,
    connected,
    setSelection,
    discussionVersion,
  };
}
