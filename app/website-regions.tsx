import { Fragment } from 'react';
import type { Blocks } from './content';
import { resolveMenu } from './site-menu';
import { website } from './website';
import { safeLink } from './link-url';

const css =
  '.ws-region{font:inherit;box-sizing:border-box;width:min(100%,1160px);margin:0 auto;padding:24px clamp(18px,4vw,52px);overflow-wrap:anywhere}.ws-region a{color:inherit}.ws-region :is(a,button):focus-visible{outline:3px solid currentColor}.ws-region nav,.ws-bar{display:flex;align-items:center;flex-wrap:wrap;gap:14px 24px}.ws-bar{justify-content:space-between;border-block-end:1px solid #8883}.ws-brand{font-size:1.2em;font-weight:700;display:flex;align-items:center;gap:12px;text-decoration:none}.ws-region nav a{text-decoration:none}.ws-region nav a:hover,.ws-region nav a[aria-current]{text-decoration:underline;text-underline-offset:5px}.ws-region details{position:relative}.ws-region summary{cursor:pointer}.ws-region details[open] div{display:grid;gap:10px;padding:12px}.ws-foot{border-top:1px solid #8883;border-bottom:0;margin-top:2rem;font-size:.95em}.ws-region form{display:grid;gap:16px;width:min(100%,620px)}.ws-region label{display:grid;gap:5px}.ws-region form :is(input,textarea,button){box-sizing:border-box;background:white;color:#191927;border:1px solid #aaa8bf;border-radius:9px;padding:11px;font:inherit;max-width:100%;width:100%}.ws-region form button{cursor:pointer;color:white;width:fit-content;padding-inline:22px}.ws-region h2,.ws-region h3{font-weight:650;margin:0 0 14px;font-size:1.3em}.ws-region article{padding:20px 0;border-bottom:1px solid #8884}.ws-region article img{max-width:100%;max-height:340px}.ws-region article p{white-space:pre-wrap}.ws-region h1{font-size:clamp(30px,5vw,54px);margin:0;line-height:1.18}.ws-sr{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}.page-css-root[data-ws-no-header] [data-site-header],.page-css-root[data-ws-no-footer] [data-region="footer"]{display:none!important}';
export function websiteRegions(
  data: Blocks,
  page: string,
  native: boolean,
  editing: boolean,
  hasHeading: boolean,
  nativeFooter = false,
) {
  const prefs = website(data['site:website']?.value),
    opt = prefs.pages?.[page] || {};
  const basic = ['blank', 'luca'].includes(data['site:template']?.value);
  const brand = data.brand?.value || 'Home',
    title = data[page + ':title']?.value || '';
  const menu = resolveMenu(data);
  const groups = menu.groups.filter((g) => g.pages.length);
  const showHeader = opt.header ?? prefs.header ?? true,
    showFooter = opt.footer ?? prefs.footer ?? true;
  const link = (p: { slug: string; title: string }) => (
    <a
      key={p.slug}
      href={'/' + p.slug}
      aria-current={p.slug === page ? 'page' : undefined}
    >
      {p.title}
    </a>
  );
  const form = prefs.form,
    accent = prefs.accent || '#4439bd';
  const logo = prefs.logo;
  const picture = (v?: string) =>
    v && /^(?:https:\/\/|\/templates\/|\/api\/media\/)/.test(v);
  const customFooter = opt.footerText ?? prefs.footerText;
  const collection = prefs.collections?.filter((c) => c.page === page);
  return {
    noHeader: !showHeader,
    noFooter: !showFooter,
    before: (
      <Fragment key="before">
        {basic ||
        !showHeader ||
        !showFooter ||
        customFooter ||
        prefs.footerLinks?.length ||
        form?.page === page ||
        !!collection?.length ? (
          <style>{css}</style>
        ) : null}
        {basic && showHeader && !native && (
          <header className="ws-region ws-bar" data-website-tool="Header">
            {!native && (
              <a href="/" className="ws-brand" style={{ color: accent }}>
                {picture(logo) && (
                  <img src={logo} alt="" width="40" height="40" />
                )}
                {brand}
              </a>
            )}
            <nav aria-label="Main navigation">
              {groups.map((g) =>
                prefs.navigation === 'groups' ||
                (!prefs.navigation &&
                  groups.flatMap((x) => x.pages).length > 5) ? (
                  <details key={g.id}>
                    <summary>{g.label}</summary>
                    <div>{g.pages.map(link)}</div>
                  </details>
                ) : (
                  g.pages.map(link)
                ),
              )}
            </nav>
          </header>
        )}
        {basic && !hasHeading && (
          <div className={page === 'home' || native ? 'ws-sr' : 'ws-region'}>
            <h1>
              {page === 'home'
                ? data['site:meta-title']?.value || brand
                : title}
            </h1>
          </div>
        )}
      </Fragment>
    ),
    after: (
      <Fragment key="after">
        {collection?.map((c) => (
          <section
            key={c.name}
            className="ws-region"
            data-website-tool="Collections"
          >
            <h2>{c.name}</h2>
            {c.entries.map((e) => (
              <article key={e.slug} id={'entry-' + e.slug}>
                {picture(e.image) && <img src={e.image} alt={e.title} />}
                <h3>
                  <a href={'#entry-' + e.slug}>{e.title}</a>
                </h3>
                <p>{e.body}</p>
              </article>
            ))}
          </section>
        ))}
        {form?.page === page && (
          <section className="ws-region" data-website-tool="Contact">
            <h2>{form.heading}</h2>
            <form
              method="post"
              action={
                form.endpoint?.startsWith('https://')
                  ? form.endpoint
                  : './_contact'
              }
              data-website-contact=""
              onSubmit={(e) => e.preventDefault()}
            >
              <label>
                Your name
                <input
                  name="name"
                  autoComplete="name"
                  required
                  maxLength={100}
                />
              </label>
              <label>
                Email
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                />
              </label>
              <label>
                Message
                <textarea name="message" rows={5} required maxLength={4000} />
              </label>
              <label className="ws-sr" aria-hidden="true">
                Leave empty
                <input tabIndex={-1} name="website" autoComplete="off" />
              </label>
              <button disabled={editing} style={{ backgroundColor: accent }}>
                {form.button}
              </button>
            </form>
          </section>
        )}
        {showFooter && !nativeFooter && (basic || customFooter || prefs.footerLinks?.length) && (
          <footer
            className="ws-region ws-bar ws-foot"
            data-website-tool="Footer"
          >
            <span>{customFooter ?? brand}</span>
            <nav aria-label="Footer">
              <a href="/">Home</a>
              {prefs.footerLinks
                ?.filter((l) => safeLink(l.href))
                .map((l, i) => (
                  <a key={i} href={l.href}>
                    {l.label}
                  </a>
                ))}
            </nav>
          </footer>
        )}
      </Fragment>
    ),
  };
}
