import { createContext, useContext, useMemo } from 'react';
import { draftKinds, validDraft, type Records } from './draft-schema';
import { openDraft, type DraftSlot } from './draft-backup';
import { practiceId } from '../project-api';

type Kind = keyof Records;
type Value = Records[Kind] | null;
type Remote = { version: number; mutation: string; value: Value };
type Cached = {
  schema: 2;
  version: number;
  value: Value;
  pending: boolean;
  sent?: string;
};
type Status = 'ready' | 'saving' | 'local' | 'unsafe' | 'conflict' | 'offline';
const empty = (): Cached => ({
  schema: 2,
  version: 0,
  value: null,
  pending: false,
});
const same = (a: Value, b: Value) => JSON.stringify(a) === JSON.stringify(b);
function readCache(kind: Kind, raw: string | null): Cached {
  if (raw) {
    try {
      const data = JSON.parse(raw);
      // Upgrade the original browser-only format on the first successful sync.
      if (
        data.schema === 2 &&
        Number.isSafeInteger(data.version) &&
        (data.value === null || validDraft(kind, data.value))
      )
        return data;
      if (validDraft(kind, data))
        return { ...empty(), value: data, pending: true };
    } catch {
      /* A corrupt browser entry must not prevent server recovery. */
    }
  }
  return empty();
}

// Each slot has a separate compare-and-swap revision. Typing a note can never
// replace a design or clear a layout that is still being saved.
export function createDraftSync(scope: string | undefined) {
  const [account, project, template] = scope ? JSON.parse(scope) : [];
  const headers = {
    'X-Prion-Project': project,
    'Content-Type': 'application/json',
  };
  const listeners = new Set<() => void>();
  let active = false;
  let loaded = !scope;
  let status: Status = 'ready';
  let retry: ReturnType<typeof setTimeout> | undefined;
  let checking = false;
  function publish() {
    const states = [...slots.values()].map((s) => s.status());
    status = states.includes('conflict')
      ? 'conflict'
      : states.includes('unsafe')
        ? 'unsafe'
        : states.includes('local')
          ? 'local'
          : states.includes('saving')
            ? 'saving'
            : loaded
              ? 'ready'
              : 'offline';
    if (active && status === 'offline' && !retry && !checking)
      retry = setTimeout(reconnect, 10000);
    for (const notify of listeners) notify();
  }
  function createSlot(kind: Kind, remote?: Remote) {
    const key = 'studio:draft:v1:' + kind + ':' + scope;
    let last: string | null = null;
    try {
      last = localStorage.getItem(key);
    } catch {
      /* server only */
    }
    let current = readCache(kind, last);
    let conflict = false,
      failed = false,
      writing = false,
      local = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function persist() {
      try {
        const raw = JSON.stringify(current);
        const found = localStorage.getItem(key);
        if (found !== last && found !== raw) {
          conflict = true;
          return false;
        }
        if (raw !== found) localStorage.setItem(key, raw);
        last = raw;
        return true;
      } catch {
        return false;
      }
    }
    if (loaded) {
      const version = remote?.version ?? 0;
      const value = remote?.value ?? null;
      if (!current.pending || same(current.value, value)) {
        current = { ...empty(), version, value };
      } else if (current.sent && current.sent === remote?.mutation) {
        // A response was lost on close, but more edits followed that request.
        current.version = version;
        delete current.sent;
      } else if (current.version !== version) conflict = true;
      if (!conflict && (last || remote)) local = persist();
    }
    function schedule(ms: number) {
      if (!active || !current.pending || conflict || writing || timer) return;
      timer = setTimeout(() => flush(), ms);
    }
    async function flush() {
      clearTimeout(timer);
      timer = undefined;
      if (!current.pending || conflict || writing) return;
      writing = true;
      const sent =
        current.sent ||
        Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
          n.toString(16).padStart(2, '0'),
        ).join('');
      current.sent = sent;
      local = persist();
      if (conflict) {
        writing = false;
        publish();
        return;
      }
      const { value, version } = current;
      const body = JSON.stringify({
        account,
        template,
        kind,
        version,
        value,
        mutation: sent,
      });
      try {
        const res = await fetch('/api/drafts', {
          method: 'POST',
          headers,
          body,
          keepalive: new Blob([body]).size < 60000,
          signal: AbortSignal.timeout(12000),
        });
        if (res.status === 409) {
          // A lost acknowledgement can also be followed by an edit while offline.
          const latest = await readServer();
          const row = latest[kind];
          if (
            row &&
            (row.mutation === sent || same(row.value, current.value))
          ) {
            current.version = row.version;
            current.pending = !same(row.value, current.value);
          } else {
            conflict = true;
            return;
          }
        } else {
          if (!res.ok) throw Error();
          const ack = (await res.json()) as Pick<
            Remote,
            'mutation' | 'version'
          >;
          if (ack.mutation !== sent || !Number.isSafeInteger(ack.version))
            throw Error();
          current.version = ack.version;
          current.pending = !same(current.value, value);
        }
        delete current.sent;
        failed = false;
        local = persist();
      } catch {
        failed = true;
      } finally {
        writing = false;
        schedule(failed ? 10000 : 100);
        publish();
      }
    }
    // When the initial read failed, do not replace an open canvas in the
    // background. Offer the same explicit recovery choice as a racing write.
    function recheck(row?: Remote) {
      if (current.pending || conflict) return;
      const value = row?.value ?? null;
      if (!same(value, current.value)) {
        conflict = true;
        return;
      }
      current.version = row?.version ?? 0;
      if (last || row) local = persist();
    }
    function open<K extends Kind>(): DraftSlot<K> {
      const initial = current.value as Records[K] | null;
      let owned = !!initial;
      return {
        key,
        initial: initial ?? undefined,
        store(next) {
          if (!owned && !next) return;
          if (next && (kind === 'request' || kind === 'fields')) {
            try {
              if (!validDraft(kind, next)) return 'unavailable';
            } catch {
              return 'unavailable';
            }
          }
          const value = next ?? null;
          if (!same(value, current.value)) {
            current.value = value;
            current.pending = true;
            local = persist();
            owned = !!next;
            if (value === null) void flush();
            else schedule(180);
            publish();
          }
          // The workspace separately reports device conflicts and protects
          // unloads when the browser copy is unavailable.
          if (conflict && !local) return 'conflict';
          return next ? 'saved' : undefined;
        },
      };
    }
    return {
      open,
      flush,
      recheck,
      atRisk: () => current.pending && !local,
      stop() {
        clearTimeout(timer);
        timer = undefined;
      },
      status: (): Status =>
        conflict
          ? 'conflict'
          : !current.pending
            ? 'ready'
            : failed
              ? local
                ? 'local'
                : 'unsafe'
              : 'saving',
      conflictCopy() {
        return conflict ? { [kind]: current.value } : {};
      },
      forgetConflict() {
        if (!conflict) return;
        try {
          if (last && localStorage.getItem(key) === last)
            localStorage.removeItem(key);
        } catch {
          /* Server can still be read without browser storage. */
        }
      },
    };
  }
  const slots = new Map<Kind, ReturnType<typeof createSlot>>();
  async function readServer(): Promise<Partial<Record<Kind, Remote>>> {
    const res = await fetch('/api/drafts', {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw Error();
    const data = (await res.json()) as {
      account: string;
      template: string;
      drafts: Partial<Record<Kind, Remote>>;
    };
    if (data.account !== account || data.template !== template || !data.drafts)
      throw Error();
    for (const kind of draftKinds) {
      const slot = data.drafts[kind];
      if (
        slot &&
        (!Number.isSafeInteger(slot.version) ||
          (slot.value !== null && !validDraft(kind, slot.value)))
      )
        throw Error();
    }
    return data.drafts;
  }
  function flush() {
    for (const slot of slots.values()) void slot.flush();
  }
  async function reconnect() {
    clearTimeout(retry);
    retry = undefined;
    flush();
    if (!active || checking || status !== 'offline') return;
    checking = true;
    try {
      const drafts = await readServer();
      if (active && status === 'offline') {
        for (const [kind, slot] of slots) slot.recheck(drafts[kind]);
        loaded = true;
      }
    } catch {
      /* Continue using the local copy and retry later. */
    } finally {
      checking = false;
      publish();
    }
  }
  function visibility() {
    if (document.hidden) flush();
  }
  function warn(e: BeforeUnloadEvent) {
    if (
      status === 'conflict' ||
      [...slots.values()].some((slot) => slot.atRisk())
    )
      e.preventDefault();
  }
  return {
    async start(cancelled: () => boolean) {
      if (!scope || project === practiceId) return;
      let drafts: Partial<Record<Kind, Remote>> = {};
      try {
        drafts = await readServer();
        loaded = true;
      } catch {
        loaded = false;
      }
      if (cancelled()) return;
      active = true;
      for (const kind of draftKinds)
        slots.set(kind, createSlot(kind, drafts[kind]));
      publish();
      flush();
      window.addEventListener('online', reconnect);
      window.addEventListener('pagehide', flush);
      window.addEventListener('beforeunload', warn);
      document.addEventListener('visibilitychange', visibility);
    },
    stop() {
      active = false;
      clearTimeout(retry);
      flush();
      for (const slot of slots.values()) slot.stop();
      window.removeEventListener('online', reconnect);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('visibilitychange', visibility);
    },
    open<K extends Kind>(kind: K) {
      return slots.get(kind)?.open<K>() ?? openDraft(scope, kind);
    },
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    snapshot: () => status,
    conflicted: (kind: Kind) => slots.get(kind)?.status() === 'conflict',
    download: () => {
      const copies = Object.assign(
        {},
        ...[...slots.values()].map((slot) => slot.conflictCopy()),
      );
      const a = document.createElement('a');
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify(copies, null, 2)], {
          type: 'application/json',
        }),
      );
      a.download = 'studio-draft-conflict.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    },
    reload: () => {
      if (
        !window.confirm(
          'Replace the conflicting edits on this device with the latest server draft?',
        )
      )
        return;
      for (const slot of slots.values()) slot.forgetConflict();
      window.removeEventListener('beforeunload', warn);
      location.reload();
    },
  };
}
export type DraftSync = ReturnType<typeof createDraftSync>;
export const DraftContext = createContext<DraftSync | undefined>(undefined);
export function useDraftSlot<K extends Kind>(
  scope: string | undefined,
  kind: K,
) {
  const sync = useContext(DraftContext);
  return useMemo(
    () => (scope && sync ? sync.open(kind) : openDraft(scope, kind)),
    [scope, kind, sync],
  );
}
