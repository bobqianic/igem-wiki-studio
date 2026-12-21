import { templateDefaults } from './templates';
import type { Blocks } from './content';
import { emptyDesign, type Design } from './document/template-design';
import type { Notebook } from './editor/brief/api';
import { draftKinds } from './editor/draft-schema';
import { practiceId, currentPracticeUrl } from './project-api';
import { applyChrome, extractChrome } from './chrome-sync';
import {
  customDefaults,
  customWikiPage,
  parseCustomPages,
  validCustomPage,
  pageCatalog,
} from './custom-pages';
import { movePage, parseMenu, validMenu } from './site-menu';
import type { LibraryFile } from './media-library';
import { studioStorage } from './studio-storage';

import { lessonKey, practiceKey } from './practice-progress';

export function restartPractice(account: string) {
  const scope = JSON.stringify([account, practiceId, 'luca']);
  for (const kind of draftKinds) {
    studioStorage.setItem('studio:draft:v1:' + kind + ':' + scope, '');
  }
  studioStorage.setItem(practiceKey(account), '');
  studioStorage.setItem(lessonKey(account), '');
  location.replace(currentPracticeUrl());
}

type Sample = { changed: Blocks; book: Notebook; media?: LibraryFile[] };
const mediaSamples = (): LibraryFile[] =>
  [
    { name: 'Protein model', url: '/prion-hero.png', bytes: 1915712 },
    {
      name: 'Project logo',
      url: '/templates/notebook-purple/logo-transparent.png',
      bytes: 408254,
    },
  ].map((item) => ({
    ...item,
    alt: '',
    kind: 'image',
    type: 'image/png',
    folder: '',
    archived: false,
    fields: [],
    created: 0,
    version: 1,
    published: false,
  }));
export function practiceImages(account: string) {
  return loadSample(practiceKey(account)).media ?? mediaSamples();
}
function loadSample(key: string): Sample {
  try {
    const saved = JSON.parse(studioStorage.getItem(key) || 'null');
    if (saved?.changed && Array.isArray(saved.book?.notes)) return saved;
  } catch {
    // An interrupted browser write should not stop a new lesson.
  }
  return { changed: {}, book: { version: 0, notes: [] } };
}

// Use the same content and design contracts as the editor. Only changed
// rows and private pins are stored, never a copy of the team project list.
export function createPractice(account: string) {
  const key = practiceKey(account);
  const sample = loadSample(key);
  const data: Blocks = Object.fromEntries(
    Object.entries(templateDefaults('luca')).map(([id, value]) => [
      id,
      { value, version: 0, author: 'Studio' },
    ]),
  );
  const read = (id: string) => sample.changed[id] ?? data[id];
  const persist = () => studioStorage.setItem(key, JSON.stringify(sample));
  const reply = (body: unknown, status = 200) =>
    Response.json(body, { status });
  const changed = () =>
    reply(
      { error: 'Reopen the lesson to load the latest practice edits.' },
      409,
    );
  function save(id: string, value: string, version: number) {
    const row = { version: version + 1, value, author: 'You' };
    sample.changed[id] = row;
    persist();
    return row;
  }
  async function request(url: string, options: RequestInit) {
    const path = url.split('?')[0];
    const writing = options.method === 'POST';
    const body =
      typeof options.body === 'string' ? JSON.parse(options.body) : {};
    if (path === '/api/template-design') {
      const row = read('site:design');
      if (!writing) {
        const design: Design = row.value
          ? JSON.parse(row.value)
          : emptyDesign();
        return reply({ design, version: row.version, history: [] });
      }
      if (body.action === 'save') {
        if (row.version !== body.version) return changed();
        const next = save(
          'site:design',
          JSON.stringify(body.design),
          row.version,
        );
        return reply({
          design: body.design,
          version: next.version,
          history: [],
        });
      }
    }
    if (path === '/api/content') {
      if (!writing)
        return reply({
          rows: Object.entries({ ...data, ...sample.changed }).map(
            ([id, row]) => ({ ...row, id }),
          ),
          people: [],
        });
      if (body.presence) return reply({});
      if (
        (Object.hasOwn(data, body.id) ||
          Object.hasOwn(sample.changed, body.id)) &&
        typeof body.value === 'string'
      ) {
        if (read(body.id).version !== body.version) return changed();
        return reply(save(body.id, body.value, body.version));
      }
    }
    if (path === '/api/pages' && writing) {
      if (body.action === 'trash') return reply({ pages: [], canPurge: false });
      const page = { title: body.title, slug: body.slug };
      if (!body.action && validCustomPage(page)) {
        const rows = { ...data, ...sample.changed };
        if (pageCatalog(rows).some((p) => p.slug === page.slug))
          return reply({ error: 'Choose a different page address.' }, 409);
        const custom = [...parseCustomPages(read('pages:custom').value), page];
        const fields = customDefaults(JSON.stringify([page]));
        const layout = 'layout:' + page.slug;
        fields[layout] =
          body.source && Object.hasOwn(rows, 'layout:' + body.source)
            ? read('layout:' + body.source).value
            : JSON.stringify(
                applyChrome(
                  JSON.parse(fields[layout]),
                  extractChrome(JSON.parse(read('layout:home').value)),
                ),
              );
        fields['pages:custom'] = JSON.stringify(custom);
        const menu = movePage(parseMenu(rows).menu, page.slug, body.menuTarget);
        if (!validMenu(menu))
          return reply({ error: 'Choose a different menu group.' }, 400);
        fields['site:menu'] = JSON.stringify(menu);
        const changes = Object.entries(fields).map(([id, value]) => ({
          id,
          ...save(id, value, read(id)?.version ?? 0),
        }));
        return reply({ page: customWikiPage(page), rows: changes });
      }
    }
    if (path === '/api/media-library') {
      const items = sample.media ?? mediaSamples();
      if (writing) {
        const file = items.find((item) => item.url === body.url);
        if (!file || file.version !== body.version) return changed();
        Object.assign(file, {
          name: body.name,
          alt: body.alt,
          folder: body.folder,
          archived: body.archived,
          version: file.version + 1,
        });
        sample.media = items;
        persist();
        window.dispatchEvent(new Event('studio-practice-media'));
      }
      return reply({
        items: items.map((file) => ({
          ...file,
          fields: Object.keys(sample.changed).filter(
            (k) => k.startsWith('layout:') && read(k).value.includes(file.url),
          ),
        })),
      });
    }
    if (path === '/api/brief') {
      if (!writing) return reply(sample.book);
      if (body.action === 'threads') return reply({ threads: [], revision: 0 });
      if (body.action === 'save') {
        if (body.version !== sample.book.version) return changed();
        sample.book = {
          version: sample.book.version + 1,
          notes: body.notes.map((n: Notebook['notes'][number]) => ({
            ...n,
            team: false,
          })),
        };
        persist();
        return reply(sample.book);
      }
    }
    if (path === '/api/live') return reply({});
    if (!writing) {
      if (path === '/api/mcp-links') return reply({ links: [], proposals: [] });
      if (path === '/api/projects')
        return reply({
          projects: [
            { id: practiceId, name: 'Practice site', templateId: 'luca' },
          ],
          defaultId: practiceId,
        });
      if (path === '/api/pages') return reply({ pages: [], canPurge: false });
    }
    return reply(
      {
        error:
          'This action is available in a real project. Your practice site stays in this browser.',
      },
      403,
    );
  }
  return { data: { ...data, ...sample.changed }, request };
}
