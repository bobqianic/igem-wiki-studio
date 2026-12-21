import type { McpMode } from '../../mcp-access';
import { projectFetch } from '../../project-api';
import type { Design } from '../../document/template-design';

export type Note = {
  team?: boolean;
  id: string;
  body: string;
  done: boolean;
  page: string;
  element: string;
  instance: string;
  block: string;
  label: string;
  tag: string;
  excerpt: string;
  section: string;
  style: string;
  viewport: number[];
  box: number[];
  point: number[];
  revision: number;
};
export type Notebook = { version: number; notes: Note[] };
export type TeamReview = {
  id: string;
  state: 'pending' | 'ready' | 'conflicts';
  conflicts: { pins: number[]; reason: string; source: 'studio' | 'agent' }[];
  decisions: { pins: number[]; direction: string }[];
};
export type WebsiteDraft = {
  id: string;
  revision: number;
  name: string;
  kind: 'edit' | 'project' | 'template';
  templateName?: string;
  updatedAt: number;
  uploads: number;
  pages: string[];
};
export type Link = {
  workspaceTools?: boolean;
  website?: WebsiteDraft;
  disconnected?: boolean;
  designProposal?: { id: string; updatedAt: number };
  id: string;
  name: string;
  mine: boolean;
  mode: McpMode;
  accessVersion: number;
  canChangeAccess?: boolean;
  pausedProposal?: boolean;
  page?: string;
  expiresAt: number | null;
  detailsVersion: number;
  lastUsedAt: number | null;
  pending?: number;
  brief?: {
    version: number;
    stamp: number;
    stale?: boolean;
    blocked?: number[];
    scope?: 'team';
    review?: TeamReview;
    discussionChanged?: boolean;
  } | null;
};
export type Review = {
  conflicts?: string[];
  overlaps?: import('../../document/merge-review').Conflict[];
  comparison?: string;
  design: Design;
  version: number;
  token: string;
  expires: number;
  affected: string[];
};
export async function api<T>(path: string, body?: object): Promise<T> {
  const res = await projectFetch(
    '/api/' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : { cache: 'no-store' },
  );
  const result = (await res.json()) as T & { error?: string };
  if (!res.ok) throw Error(result.error || 'Unable to complete the request.');
  return result as T;
}
export async function copy(
  text: string,
  show: (s: string) => void,
  manual: (s: string) => void,
) {
  try {
    await navigator.clipboard.writeText(text);
    show('Copied to clipboard');
  } catch {
    manual(text);
  }
}
