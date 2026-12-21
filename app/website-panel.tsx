import { useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Globe2,
  ChevronDown,
  Copy,
  Check as CheckIcon,
  FileText,
  Images,
  Search,
  PanelsTopLeft,
  LayoutGrid,
  Mail,
  Library,
  Users,
  Send,
  ChartColumn,
  X,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  ExternalLink,
  Plug,
} from 'lucide-react';
import { projectFetch } from './project-api';
import { ToolPicker } from './editor/pickers';
import { LibraryButton } from './media-library';
import type { Website, PageOptions, Collection, Entry } from './website';
import './website-panel.css';

const tabs = {
  Site: Globe2,
  Pages: PanelsTopLeft,
  Sections: LayoutGrid,
  Contact: Mail,
  Collections: Library,
  Team: Users,
  Hosting: Send,
  Activity: ChartColumn,
};
type Tab = keyof typeof tabs;
type Meta = {
  title: string;
  brand: string;
  description: string;
  version: number;
};
type Access = {
  members: { email: string; role: string }[];
  restricted: boolean;
  version: number;
  owner: string;
};
type Build = {
  id: string;
  live: number;
  released: number;
  created: number;
  author: string;
  preview: string;
};
type Publication = {
  domains: string[];
  url: string;
  publicHost: boolean;
  domain: string;
  active: string;
  changes: boolean;
  history: Build[];
};
type State = {
  settings: Website;
  metadata: Meta;
  version: number;
  pages: { slug: string; title: string; version: number }[];
  sections: string[];
  publication: Publication;
  role: string;
  access?: Access;
};
type Check = {
  id?: string;
  preview?: string;
  pages: {
    page: string;
    path: string;
    title?: string;
    relativePath?: string;
    reachable: boolean;
  }[];
  redirects?: { from: string; to: string }[];
  entries?: {
    page: string;
    title: string;
    relativePath: string;
    reachable: boolean;
  }[];
  warnings: { page: string; message: string }[];
  bytes: number;
  heavy: {
    file: string;
    bytes: number;
    kind?: string;
    source?: string;
    name?: string;
  }[];
};
const countLabel = (n: number, label: string) =>
  n + ' ' + label + (n === 1 ? '' : 's');
function ReleaseDetails({
  report,
  publication,
  pages,
  onMessage,
  onError,
}: {
  report: Check;
  publication: Publication;
  pages: State['pages'];
  onMessage: (s: string) => void;
  onError: (s: string) => void;
}) {
  const [query, search] = useState('');
  const [copied, mark] = useState('');
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => mark(''), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = async (value: string, message: string) => {
    try {
      await navigator.clipboard.writeText(value);
      mark(value);
      onError('');
      onMessage(message);
    } catch {
      onError('');
      onMessage(value);
    }
  };
  const routes = [...report.pages, ...(report.entries || [])].map((r) => {
    const path =
      r.relativePath ||
      ('path' in r ? r.path.replace(/^\/_sites\/[^/]+\//, '/') : '/');
    const title =
      r.title || pages.find((p) => p.slug === r.page)?.title || r.page;
    return {
      title,
      path,
      url: new URL(path.slice(1), publication.url).href,
      reachable: r.reachable,
    };
  });
  const shown = routes.filter((r) =>
    (r.title + ' ' + r.path).toLowerCase().includes(query.toLowerCase().trim()),
  );
  const media = report.heavy.filter(
    (f) =>
      f.kind === 'media' ||
      (!f.kind && /^(assets\/media|templates)\//.test(f.file)),
  );
  const system = report.heavy.filter((f) => !media.includes(f));
  return (
    <div className="wp-details">
      <details className="wp-disclosure">
        <summary>
          <FileText />
          Page addresses<span>{routes.length}</span>
          <ChevronDown />
        </summary>
        {routes.length > 7 && (
          <label className="wp-filter">
            <Search />
            <input
              aria-label="Filter page addresses"
              type="search"
              placeholder="Filter by page or address"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
        )}
        <div
          className="wp-addresses"
          role="list"
          aria-label="Website pages"
          tabIndex={0}
        >
          {shown.map((r) => (
            <div className="wp-address" key={r.path} role="listitem">
              <span>
                {r.title}
                {!r.reachable && <small>Unlinked</small>}
              </span>
              <code title={r.url}>{r.path}</code>
              <button
                type="button"
                title={'Copy ' + r.url}
                aria-label={'Copy address for ' + r.title}
                onClick={() => void copy(r.url, 'Page address copied.')}
              >
                {copied === r.url ? <CheckIcon /> : <Copy />}
              </button>
            </div>
          ))}
          {!shown.length && <p>No pages match this search.</p>}
        </div>
      </details>
      {!!report.redirects?.length && (
        <details className="wp-disclosure">
          <summary>
            <Globe2 />
            Redirects<span>{report.redirects.length}</span>
            <ChevronDown />
          </summary>
          <div className="wp-files">
            {report.redirects.map((r) => (
              <div key={r.from}>
                <code>{r.from}</code>→<code>{r.to}</code>
              </div>
            ))}
          </div>
        </details>
      )}
      {media.length > 0 && (
        <details className="wp-disclosure">
          <summary>
            <Images />
            Large media<span>{media.length}</span>
            <ChevronDown />
          </summary>
          <div className="wp-files">
            {media.map((f) => (
              <div key={f.file}>
                <span title={f.file}>{f.name || f.file.split('/').pop()}</span>
                <small>{(f.bytes / 1048576).toFixed(2)} MiB</small>
                {f.source && (
                  <LibraryButton
                    label="Review"
                    initialUrl={f.source}
                    action="Copy URL"
                    onUse={(x) => void copy(x.url, 'Media URL copied.')}
                  />
                )}
              </div>
            ))}
          </div>
        </details>
      )}
      {system.length > 0 && (
        <details className="wp-disclosure">
          <summary>
            <LayoutGrid />
            Website resources<span>{system.length}</span>
            <ChevronDown />
          </summary>
          <div className="wp-files">
            {system.map((f) => (
              <div key={f.file}>
                <span title={f.file}>{f.name || f.file}</span>
                <small>{(f.bytes / 1048576).toFixed(2)} MiB</small>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
type Inbox = {
  traffic: { route: string; views: number }[];
  messages: {
    name: string;
    id: string;
    created: number;
    email: string;
    message: string;
  }[];
};
async function request<T>(
  name = 'get_website_settings',
  args: unknown = {},
): Promise<T> {
  const result = await projectFetch('/api/website', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, args }),
  });
  const json = (await result.json()) as T & { error?: string };
  if (!result.ok) throw Error(json.error || 'Could not complete this action.');
  return json;
}
function input(
  label: string,
  value: string | undefined,
  change: (v: string) => void,
  placeholder = '',
  multiline = false,
) {
  const props = {
    value: value || '',
    placeholder,
    onChange: (e: { target: { value: string } }) => change(e.target.value),
  };
  return (
    <label className="wp-field">
      {label}
      {multiline ? <textarea {...props} rows={4} /> : <input {...props} />}
    </label>
  );
}
function toggle(label: string, enabled: boolean, change: (b: boolean) => void) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      className="wp-switch"
      onClick={() => change(!enabled)}
    >
      {label}
      <i />
    </button>
  );
}
function reorder<T>(list: T[], index: number, apply: (next: T[]) => void) {
  function move(offset: number) {
    const next = list.slice();
    next.splice(index + offset, 0, ...next.splice(index, 1));
    apply(next);
  }
  return (
    <div className="wp-tools">
      <button aria-label="Move up" disabled={!index} onClick={() => move(-1)}>
        <ArrowUp />
      </button>
      <button
        aria-label="Move down"
        disabled={index === list.length - 1}
        onClick={() => move(1)}
      >
        <ArrowDown />
      </button>
      <button
        aria-label="Remove"
        onClick={() => apply(list.filter((_, i) => i !== index))}
      >
        <Trash2 />
      </button>
    </div>
  );
}
const recipes: Record<string, string> = {
  Hero: 'Large headline and introduction',
  Services: 'Three responsive cards',
  Gallery: 'Three image slots',
  Testimonials: 'Two client stories',
  FAQ: 'Question and answer pair',
  Contact: 'Contact callout',
  'Two columns': 'Two side-by-side text blocks',
};
export default function WebsitePanel({
  initial,
  editPage,
  page,
  close,
  connect,
}: {
  initial: Tab | 'Header' | 'Footer';
  editPage: (slug: string) => void;
  page: string;
  close: () => void;
  connect: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, select] = useState<Tab>(
      initial === 'Header' || initial === 'Footer' ? 'Site' : initial,
    ),
    [snapshot, load] = useState<State>(),
    [site, setSite] = useState<State>(),
    [current, choose] = useState(page);
  const [busy, working] = useState(false),
    [error, fail] = useState(''),
    [notice, notify] = useState(''),
    [report, checked] = useState<Check>(),
    [activity, show] = useState<Inbox>();
  async function run(action: () => Promise<void>) {
    working(true);
    fail('');
    notify('');
    try {
      await action();
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      working(false);
    }
  }
  async function refresh() {
    const next = await request<State>();
    setSite(next);
    load(next);
  }
  useEffect(() => {
    void run(refresh);
  }, []);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const anchored = useRef(false);
  useEffect(() => {
    if (
      anchored.current ||
      !site ||
      busy ||
      (initial !== 'Header' && initial !== 'Footer')
    )
      return;
    dialog.current
      ?.querySelector('[data-layout-part="' + initial + '"]')
      ?.scrollIntoView({ block: 'start' });
    anchored.current = true;
  }, [site, initial, busy]);
  const dirty = JSON.stringify(snapshot) !== JSON.stringify(site);
  function done() {
    if (!busy && (!dirty || confirm('Discard unsaved website settings?')))
      close();
  }
  function navigate(k: Tab) {
    fail('');
    notify('');
    select(k);
    if (k === 'Activity')
      void run(async () => show(await request<Inbox>('website_inbox')));
  }
  async function save() {
    if (!site || !snapshot) return;
    if (JSON.stringify(site.settings) !== JSON.stringify(snapshot.settings)) {
      const updated = await request<State>('update_website_settings', {
        settings: site.settings,
        ifVersion: site.version,
      });
      load(
        (s) =>
          s && { ...s, version: updated.version, settings: updated.settings },
      );
      setSite(
        (s) =>
          s && { ...s, version: updated.version, settings: updated.settings },
      );
    }
    if (JSON.stringify(site.metadata) !== JSON.stringify(snapshot.metadata)) {
      const { title, brand, description, version } = site.metadata;
      const meta = await request<Meta>('update_site_metadata', {
        title,
        description,
        brand,
        ifVersion: version,
      });
      load((s) => s && { ...s, metadata: meta });
      setSite((s) => s && { ...s, metadata: meta });
    }
    if (
      site.access &&
      JSON.stringify(site.access) !== JSON.stringify(snapshot.access)
    ) {
      const { members, restricted, version } = site.access;
      await request('set_project_access', {
        members,
        restricted,
        ifVersion: version,
      });
    }
    checked(undefined);
    await refresh();
    notify('Website settings saved.');
  }
  const picker = (
    name: string,
    value: string,
    change: (key: string) => void,
    options: string[][],
  ) => (
    <div className="wp-field">
      {name}
      <ToolPicker
        name={name}
        value={value}
        onChange={change}
        options={options.map(([value, label]) => ({ value, label }))}
      />
    </div>
  );
  function imageInput(
    label: string,
    value: string | undefined,
    change: (url: string) => void,
    hint = 'https://…',
  ) {
    return (
      <div className="wp-image">
        {input(label, value, change, hint)}
        <LibraryButton
          kind="image"
          label="Browse"
          action={'Use for ' + label.replace(' URL', '').toLowerCase()}
          onUse={(file) => change(file.url)}
        />
      </div>
    );
  }
  function contents(state: State) {
    const { metadata: m, settings: s, access, publication: pub } = state;
    const update = (patch: Partial<Website>) =>
      setSite({ ...state, settings: { ...s, ...patch } });
    const meta = (patch: Partial<Meta>) =>
      setSite({ ...state, metadata: { ...m, ...patch } });
    const pagePicker = (
      label: string,
      value: string,
      change: (key: string) => void,
    ) =>
      picker(
        label,
        value,
        change,
        state.pages.map((p) => [p.slug, p.title]),
      );
    const selected =
      state.pages.find((p) => p.slug === current) || state.pages[0];
    const key = selected.slug,
      opt = s.pages?.[key] || {};
    const options = (patch: Partial<PageOptions>) =>
      update({ pages: { ...s.pages, [key]: { ...opt, ...patch } } });
    const form = s.form,
      links = s.footerLinks || [],
      collections = s.collections || [];
    const collection = (i: number, patch: Partial<Collection>) =>
      update({
        collections: collections.map((c, j) =>
          j === i ? { ...c, ...patch } : c,
        ),
      });
    const members = (patch: Partial<Access>) =>
      access && setSite({ ...state, access: { ...access, ...patch } });
    const address = opt.path || key;
    const suggested =
      address
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^[^a-z]+/, '')
        .slice(0, 60)
        .replace(/-+$/, '') || 'new-page';
    const publish = ['owner', 'team', 'publisher'].includes(state.role);
    const release = (operation: string, id: string) =>
      void run(async () => {
        if (
          !confirm(
            (
              {
                publish: 'Publish this version to the live URL?',
                rollback: 'Restore this version to the live URL?',
                unpublish: 'Take this website offline?',
                remove: 'Permanently remove this build?',
              } as Record<string, string>
            )[operation],
          )
        )
          return;
        await request('manage_website_release', {
          operation,
          id,
          ifLive: pub.active,
        });
        await refresh();
        notify('Release updated.');
      });
    const check = (build: boolean) =>
      void run(async () => {
        checked(undefined);
        const result = await request<Check>(
          build ? 'prepare_website_release' : 'check_website',
        );
        checked(result);
        if (build) await refresh();
      });
    switch (tab) {
      case 'Site':
        return (
          <>
            <h3>Website identity</h3>
            {input(
              'Website title',
              m.title,
              (title) => meta({ title }),
              m.brand,
            )}
            {input(
              'Search description',
              m.description,
              (description) => meta({ description }),
              'What will visitors find here?',
            )}
            <div className="wp-preview">
              <b>{m.title || m.brand}</b>
              <small>{s.url || pub.url}</small>
              <p>
                {m.description || 'Add a short summary for search results.'}
              </p>
            </div>
            <div className="wp-grid">
              {input('Brand name', m.brand, (brand) => meta({ brand }))}
              {input(
                'Language',
                s.language,
                (language) => update({ language }),
                'en',
              )}
            </div>
            {input(
              'External hosting URL',
              s.url,
              (url) => update({ url }),
              'https://example.com',
            )}
            <div className="wp-grid">
              {imageInput(
                'Favicon URL',
                s.icon,
                (icon) => update({ icon }),
                '/api/media/…',
              )}
              {imageInput(
                'Social image URL',
                s.socialImage,
                (socialImage) => update({ socialImage }),
                'https://…',
              )}
            </div>
            <h3 data-layout-part="Header">Header &amp; navigation</h3>
            {toggle('Show header', s.header !== false, (header) =>
              update({ header }),
            )}
            {s.header !== false && (
              <>
                <div className="wp-grid">
                  {imageInput(
                    'Logo URL',
                    s.logo,
                    (logo) => update({ logo }),
                    '/api/media/…',
                  )}
                  {picker(
                    'Navigation',
                    s.navigation || 'inline',
                    (v) => update({ navigation: v as 'inline' | 'groups' }),
                    [
                      ['inline', 'Inline links'],
                      ['groups', 'Dropdown menus'],
                    ],
                  )}
                </div>
                <label className="wp-accent">
                  Brand accent
                  <input
                    type="color"
                    value={s.accent || '#4935ba'}
                    onChange={(e) => update({ accent: e.target.value })}
                  />
                </label>
              </>
            )}
            <h3 data-layout-part="Footer">Footer</h3>
            {toggle('Show footer', s.footer !== false, (footer) =>
              update({ footer }),
            )}
            {s.footer !== false && (
              <>
                {input(
                  'Footer text',
                  s.footerText,
                  (footerText) => update({ footerText }),
                  m.brand,
                )}
                {links.map((l, i) => (
                  <div className="wp-card" key={i}>
                    <div className="wp-grid">
                      {input('Label', l.label, (label) =>
                        update({
                          footerLinks: links.map((v, j) =>
                            i === j ? { ...v, label } : v,
                          ),
                        }),
                      )}
                      {input('Destination', l.href, (href) =>
                        update({
                          footerLinks: links.map((v, j) =>
                            i === j ? { ...v, href } : v,
                          ),
                        }),
                      )}
                    </div>
                    {reorder(links, i, (footerLinks) =>
                      update({ footerLinks }),
                    )}
                  </div>
                ))}
                <button
                  onClick={() =>
                    update({
                      footerLinks: [...links, { label: 'Home', href: '/' }],
                    })
                  }
                >
                  <Plus />
                  Add footer link
                </button>
              </>
            )}
            <p>
              Manage menu groups in Pages. On templates with a built-in header
              or footer, click that region to edit its original design.
            </p>
            <button disabled={dirty} onClick={connect}>
              <Plug />
              Connect AI via MCP
            </button>
          </>
        );
      case 'Pages':
        return (
          <>
            {pagePicker('Page', key, choose)}
            {key !== 'home' && (
              <>
                {toggle('Include in published site', !opt.draft, (v) =>
                  options({ draft: !v }),
                )}
                {input(
                  'Website address',
                  opt.path,
                  (path) => options({ path }),
                  key,
                )}
                <p>
                  /{address}/ · Earlier addresses redirect here in portable and
                  hosted websites.
                </p>
                {suggested !== address && (
                  <button onClick={() => options({ path: suggested })}>
                    Use /{suggested}/
                  </button>
                )}
              </>
            )}
            {input(
              'Search title',
              opt.title,
              (title) => options({ title }),
              selected.title,
            )}
            {input(
              'Search description',
              opt.description,
              (description) => options({ description }),
              m.description,
            )}
            {(['header', 'footer'] as const).map((k) => (
              <div key={k}>
                {picker(
                  k === 'header' ? 'Header' : 'Footer',
                  opt[k] === undefined ? 'auto' : String(opt[k]),
                  (v) =>
                    options({ [k]: v === 'auto' ? undefined : v === 'true' }),
                  [
                    ['auto', 'Use site setting'],
                    ['true', 'Show on this page'],
                    ['false', 'Hide on this page'],
                  ],
                )}
              </div>
            ))}
            {input(
              'Footer text on this page',
              opt.footerText,
              (footerText) => options({ footerText: footerText || undefined }),
              s.footerText || m.brand,
            )}
          </>
        );
      case 'Sections':
        return (
          <>
            {pagePicker('Add to page', key, choose)}
            <p>
              Choose a layout to insert editable blocks at the end of the page.
              Columns stack on phones.
            </p>
            <div className="wp-grid">
              {state.sections.map((pattern, i) => (
                <button
                  key={pattern}
                  className="wp-recipe"
                  disabled={dirty}
                  onClick={() =>
                    void run(async () => {
                      await request('insert_website_section', {
                        pattern,
                        page: key,
                        ifVersion: selected.version,
                      });
                      await refresh();
                      checked(undefined);
                      notify(pattern + ' added to ' + selected.title + '.');
                    })
                  }
                >
                  <span
                    className="wp-mini"
                    data-kind={
                      i % 3 === 0
                        ? 'business'
                        : i % 3 === 1
                          ? 'portfolio'
                          : 'research'
                    }
                  >
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  <strong>{pattern}</strong>
                  <small>{recipes[pattern]}</small>
                </button>
              ))}
            </div>
          </>
        );
      case 'Contact':
        return (
          <>
            {toggle('Contact form', !!form, (b) =>
              update({
                form: b
                  ? {
                      page: key,
                      heading: 'Contact us',
                      button: 'Send message',
                      thanks: 'Thanks for your message.',
                    }
                  : undefined,
              }),
            )}
            {form && (
              <>
                {pagePicker('Form location', form.page, (page) =>
                  update({ form: { ...form, page } }),
                )}
                {input('Form heading', form.heading, (heading) =>
                  update({ form: { ...form, heading } }),
                )}
                {input('Button', form.button, (button) =>
                  update({ form: { ...form, button } }),
                )}
                {input('Confirmation', form.thanks, (thanks) =>
                  update({ form: { ...form, thanks } }),
                )}
                {input(
                  'External form endpoint (optional)',
                  form.endpoint,
                  (endpoint) => update({ form: { ...form, endpoint } }),
                  'https://…',
                )}
                <p>
                  Studio-hosted sites receive name, email and message in
                  Activity. An external endpoint sends submissions directly to
                  that service. Set one for standalone hosting.
                </p>
              </>
            )}
          </>
        );

      case 'Collections':
        return (
          <>
            <p>
              Show a list on a page. Published sites also get a separate address
              for each item.
            </p>
            {collections.map((c, i) => (
              <section key={i} className="wp-card">
                {input('Collection name', c.name, (name) =>
                  collection(i, { name }),
                )}
                {pagePicker('Show on', c.page, (page) =>
                  collection(i, { page }),
                )}
                {c.entries.map((item, j) => {
                  const entry = (patch: Partial<Entry>) =>
                    collection(i, {
                      entries: c.entries.map((v, k) =>
                        j === k ? { ...v, ...patch } : v,
                      ),
                    });
                  return (
                    <details key={j}>
                      <summary>{item.title || 'New item'}</summary>
                      {input('Title', item.title, (title) => entry({ title }))}
                      {input('Item address', item.slug, (slug) =>
                        entry({ slug }),
                      )}
                      {input(
                        'Body',
                        item.body,
                        (body) => entry({ body }),
                        '',
                        true,
                      )}
                      {imageInput('Image URL', item.image, (image) =>
                        entry({ image }),
                      )}
                      {reorder(c.entries, j, (entries) =>
                        collection(i, { entries }),
                      )}
                    </details>
                  );
                })}
                <div className="wp-row">
                  <button
                    onClick={() =>
                      collection(i, {
                        entries: [
                          ...c.entries,
                          {
                            title: '',
                            slug: 'item-' + (c.entries.length + 1),
                            body: '',
                          },
                        ],
                      })
                    }
                  >
                    <Plus />
                    Add item
                  </button>
                  <button
                    onClick={() =>
                      update({
                        collections: collections.filter((_, j) => j !== i),
                      })
                    }
                  >
                    Remove collection
                  </button>
                </div>
              </section>
            ))}
            <button
              onClick={() =>
                update({
                  collections: [
                    ...collections,
                    { page: key, name: 'News', entries: [] },
                  ],
                })
              }
            >
              <Plus />
              New collection
            </button>
          </>
        );
      case 'Team':
        return (
          <>
            <h3>Your role · {state.role}</h3>
            {access ? (
              <>
                {toggle(
                  'Only listed people and the owner',
                  access.restricted,
                  (restricted) => members({ restricted }),
                )}
                <p>
                  {access.restricted
                    ? 'Other workspace accounts lose access to this project.'
                    : 'Workspace members can edit unless assigned a different role.'}{' '}
                  Use the email people sign in with. Workspace fonts, media
                  storage and team templates are shared.
                </p>
                {access.members.map((member, i) => {
                  const change = (patch: Partial<typeof member>) =>
                    members({
                      members: access.members.map((v, j) =>
                        i === j ? { ...v, ...patch } : v,
                      ),
                    });
                  return (
                    <div key={i} className="wp-card">
                      <div className="wp-grid">
                        {input(
                          'Email',
                          member.email,
                          (email) => change({ email }),
                          'name@example.com',
                        )}
                        {picker(
                          'Role',
                          member.role,
                          (role) => change({ role }),
                          [
                            ['viewer', 'Viewer'],
                            ['editor', 'Editor'],
                            ['publisher', 'Publisher'],
                          ],
                        )}
                      </div>
                      <button
                        onClick={() =>
                          members({
                            members: access.members.filter((_, j) => j !== i),
                          })
                        }
                      >
                        Remove
                      </button>
                    </div>
                  );
                })}
                <button
                  onClick={() =>
                    members({
                      members: [
                        ...access.members,
                        { email: '', role: 'editor' },
                      ],
                    })
                  }
                >
                  <Plus />
                  Add teammate
                </button>
                <p>
                  Publishers can release websites and read messages. MCP needs
                  Workspace tools enabled for release actions and inbox access.
                </p>
                {!access.owner && (
                  <p>
                    Saving access settings on this older site makes you the
                    project owner.
                  </p>
                )}
              </>
            ) : (
              <p>Only the owner can change project roles.</p>
            )}
          </>
        );
      case 'Activity':
        return (
          <>
            <h3>Page views · last 30 days</h3>
            {toggle(
              'Count page views on hosted sites',
              !!s.analytics,
              (analytics) => update({ analytics }),
            )}
            <p>
              Publishing a new version applies this setting. Counts include
              repeated page visits.
            </p>
            {activity?.traffic.map((stat) => (
              <div key={stat.route} className="wp-row">
                <span>{stat.route}</span>
                <strong>{stat.views}</strong>
              </div>
            ))}
            <h3>Contact inbox</h3>
            {!activity?.messages.length && <p>No recent messages.</p>}
            {activity?.messages.map((msg) => (
              <article key={msg.id} className="wp-card">
                <b>{msg.name}</b> · {msg.email}
                <small>{new Date(msg.created).toLocaleString()}</small>
                <p>{msg.message}</p>
                <button
                  onClick={() => {
                    if (confirm('Permanently delete this message?'))
                      void run(async () =>
                        show(
                          await request<Inbox>('website_inbox', {
                            deleteId: msg.id,
                          }),
                        ),
                      );
                  }}
                >
                  Delete message
                </button>
              </article>
            ))}
          </>
        );
      case 'Hosting':
        return (
          <>
            <div className="wp-preview">
              <strong>
                {!pub.active
                  ? 'No live version'
                  : pub.changes
                    ? 'Unpublished changes'
                    : 'Published'}
              </strong>
              {pub.active ? (
                <a href={pub.url} target="_blank" rel="noreferrer">
                  {pub.url} ↗
                </a>
              ) : (
                <small>Publish a separate copy on this Studio server.</small>
              )}
              <p>
                {pub.domain
                  ? 'Custom domain connected'
                  : pub.publicHost
                    ? 'Studio hosting'
                    : 'Local address. Only available on this server.'}
              </p>
            </div>
            {access && (
              <details>
                <summary>Custom domain</summary>
                {pub.domains.length ? (
                  picker(
                    'Domain',
                    pub.domain,
                    (domain) => {
                      if (
                        !dirty &&
                        confirm(
                          'Change the domain for this project? Rebuild to refresh search links.',
                        )
                      )
                        void run(async () => {
                          await request('set_website_domain', {
                            domain,
                            ifDomain: pub.domain,
                          });
                          await refresh();
                        });
                    },
                    [
                      ['', 'Default hosting address'],
                      ...pub.domains.map((d) => [d, d]),
                    ],
                  )
                ) : (
                  <p>
                    Ask your host to point a domain at Studio, configure HTTPS
                    and assign the hostname to this project in STUDIO_DOMAINS.
                    It will appear here.
                  </p>
                )}
              </details>
            )}
            <div className="wp-row">
              <button disabled={dirty} onClick={() => check(false)}>
                Run checks only
              </button>
              {publish && (
                <button
                  className="wp-primary"
                  disabled={dirty}
                  onClick={() => check(true)}
                >
                  Create preview link
                </button>
              )}
            </div>
            {publish && (
              <p>
                Creating a preview checks your pages. Anyone with the link can
                view it.
              </p>
            )}
            {report && (
              <section className="wp-card">
                <strong>
                  {countLabel(
                    report.pages.length + (report.entries?.length || 0),
                    'page',
                  )}{' '}
                  · {(report.bytes / 1048576).toFixed(2)} MiB ·{' '}
                  {countLabel(report.warnings.length, 'warning')}
                </strong>
                {report.warnings.map((w, i) => (
                  <div className="wp-warning" key={i}>
                    <p>
                      <b>
                        {state.pages.find((p) => p.slug === w.page)?.title ||
                          w.page}
                      </b>{' '}
                      · {w.message}
                    </p>
                    {state.role !== 'viewer' &&
                      (/search description|website title/i.test(w.message) ? (
                        <button onClick={() => navigate('Site')}>
                          Site settings
                        </button>
                      ) : (
                        <button
                          disabled={dirty}
                          onClick={() => editPage(w.page)}
                        >
                          Edit page
                        </button>
                      ))}
                  </div>
                ))}
                <ReleaseDetails
                  report={report}
                  publication={pub}
                  pages={state.pages}
                  onMessage={notify}
                  onError={fail}
                />
              </section>
            )}
            {publish && pub.history.length > 0 && (
              <>
                <h3>Releases</h3>
                {pub.history.map((v) => (
                  <article key={v.id} className="wp-card">
                    <b>
                      {v.live
                        ? 'Live'
                        : v.released
                          ? 'Previous release'
                          : 'Preview'}
                    </b>
                    <small>
                      {new Date(v.created).toLocaleString()} · {v.author}
                    </small>
                    <div className="wp-tools">
                      <a target="_blank" rel="noreferrer" href={v.preview}>
                        Preview <ExternalLink />
                      </a>
                      {v.live ? (
                        <button
                          disabled={dirty}
                          onClick={() => release('unpublish', v.id)}
                        >
                          Unpublish
                        </button>
                      ) : (
                        <>
                          <button
                            disabled={dirty}
                            className="wp-primary"
                            onClick={() =>
                              release(v.released ? 'rollback' : 'publish', v.id)
                            }
                          >
                            {v.released ? 'Roll back' : 'Publish version'}
                          </button>
                          <button
                            aria-label="Delete build"
                            onClick={() => release('remove', v.id)}
                          >
                            <Trash2 />
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </>
            )}
          </>
        );
    }
  }
  return createPortal(
    <dialog
      className="wp-panel"
      ref={dialog}
      aria-label="Website settings"
      onCancel={(e) => {
        e.preventDefault();
        done();
      }}
    >
      <header>
        <strong>Website</strong>
        <button
          aria-label="Close website settings"
          disabled={busy}
          onClick={done}
        >
          <X />
        </button>
      </header>
      <div className="wp-body">
        <nav aria-label="Website tools">
          {(Object.keys(tabs) as Tab[]).map((t) => {
            const Icon = tabs[t];
            if (
              t === 'Activity' &&
              site &&
              !['owner', 'team', 'publisher'].includes(site.role)
            )
              return null;
            return (
              <button
                key={t}
                disabled={busy}
                aria-pressed={tab === t}
                onClick={() => navigate(t)}
              >
                <Icon />
                {t}
              </button>
            );
          })}
        </nav>
        <div className="wp-main" key={tab}>
          <h2>
            {tab === 'Site'
              ? 'Site settings'
              : tab === 'Hosting'
                ? 'Studio hosting'
                : tab}
          </h2>
          <fieldset
            disabled={busy || (site?.role === 'viewer' && tab !== 'Hosting')}
          >
            {site && contents(site)}
          </fieldset>
        </div>
      </div>
      <footer>
        <span role={error ? 'alert' : 'status'}>
          {busy
            ? 'Working…'
            : error || notice || (dirty ? 'Unsaved changes' : '')}
        </span>
        {error && (
          <button
            disabled={busy}
            onClick={() => {
              if (!dirty || confirm('Discard unsaved settings and reload?'))
                void run(refresh);
            }}
          >
            Reload
          </button>
        )}
        {dirty ? (
          <button
            className="wp-primary"
            disabled={busy}
            onClick={() => void run(save)}
          >
            Save settings
          </button>
        ) : (
          <button disabled={busy} onClick={done}>
            Done
          </button>
        )}
      </footer>
    </dialog>,
    document.body,
  );
}
