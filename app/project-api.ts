import { LAYOUT_WRITE_PROTOCOL } from './layout-protocol';
export type Project = {
  id: string;
  name: string;
  templateId?: string;
  appearanceId?: string;
  trashToken?: string;
  canPurge?: boolean;
};
export type TeamTemplate = {
  id: string;
  name: string;
  templateId?: string;
  pageCount: number;
  revision: number;
  created: number;
};
export type Projects = {
  projects: Project[];
  defaultId: string;
  teamTemplates?: TeamTemplate[];
  archivedTemplates?: TeamTemplate[];
  templates?: { id: string; name: string; pageCount: number }[];
  archivedProjects?: Project[];
  deletedProjects?: Project[];
};
let projectId: string | undefined;
export const practiceId = 'studio-practice';
export const practiceUrl = '/workspace?practice=1&studio=1&design=1';
export function currentPracticeUrl() {
  const course = new URLSearchParams(location.search).get('lesson');
  return practiceUrl + (course ? '&lesson=' + encodeURIComponent(course) : '');
}
type ProjectTransport = (url: string, options: RequestInit) => Promise<Response>;
let localTransport: ProjectTransport | undefined;
export const apiProjectId = () => projectId;
export function setApiProject(id: string, transport?: ProjectTransport) {
  projectId = id;
  localTransport = transport;
}
// Explicit per-tab context: a teammate changing the published default must not
// redirect a running editor's saves, AI proposals, or export to another project.
// The project library can act on a specific row without changing the editor's context.
export function projectFetch(
  url: string,
  options: RequestInit = {},
  target = projectId,
) {
  // Practice runs in its own document. No project request may fall through
  // to the team's default site, including requests with an explicit target.
  if (localTransport) return localTransport(url, options);
  const headers = new Headers(options.headers);
  headers.set('X-Prion-Layout-Protocol', LAYOUT_WRITE_PROTOCOL);
  if (target) headers.set('X-Prion-Project', target);
  return fetch(url, { ...options, headers });
}
export function projectURL(path: string, editing = true, target = projectId) {
  if (localTransport) return currentPracticeUrl() + '&page=' +
    encodeURIComponent(path.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '') || 'home');
  const [address, fragment] = path.split('#', 2);
  const [pathname, query] = address.split('?', 2);
  const params = new URLSearchParams(query);
  if (editing) params.set('studio', '1');
  else params.delete('studio');
  if (editing && typeof window !== 'undefined' && !params.has('design') && !params.has('manual')) {
    const current = new URLSearchParams(window.location.search);
    if (current.get('manual') === '1') params.set('manual', '1');
    else if (current.get('design') === '1') params.set('design', '1');
  }
  if (target) params.set('project', target);
  return (
    pathname +
    (params.size ? '?' + params : '') +
    (fragment !== undefined ? '#' + fragment : '')
  );
}
