import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { exported } from './test-website-builder.mjs';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'node:http';
const dir = await mkdtemp(path.resolve('work/site-review-'));
console.log('Fixture', dir);

const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
const tab = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  serviceWorkers: 'block',
});
const origin = 'http://127.0.0.1',
  base = '/portfolio/';
let staticServer,
  folder,
  errors = [];
await tab.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
tab.on('pageerror', (e) => errors.push(e.message.slice(0, 90)));
tab.on('response', (r) => {
  if (r.status() >= 400) errors.push(new URL(r.url()).pathname);
});
try {
  staticServer = createServer(async (req, res) => {
    const url = new URL(req.url, origin);
    const fp = path.resolve(
      folder,
      url.pathname.slice(base.length) +
        (url.pathname.endsWith('/') ? 'index.html' : ''),
    );
    if (!url.pathname.startsWith(base) || !fp.startsWith(folder + path.sep)) {
      res.writeHead(404);
      return res.end();
    }
    try {
      const data = await readFile(fp);
      res.writeHead(200, {
        'content-type':
          {
            '.html': 'text/html',
            '.js': 'application/javascript',
            '.css': 'text/css',
            '.json': 'application/json',
            '.woff2': 'font/woff2',
            '.svg': 'image/svg+xml',
          }[path.extname(fp)] || 'application/octet-stream',
      });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((ok) => staticServer.listen(0, '127.0.0.1', ok));
  const loc = 'http://127.0.0.1:' + staticServer.address().port + base;

  const results = [];
  for (const theme of [
    'blank',
    'regelerate',
    'swiss',
    'notebook-purple',
    'notebook-white',
    'luca',
  ]) {
    folder = path.resolve(exported, theme);
    for (const page of ['', 'our-services/']) {
      for (const width of [1440, 390]) {
        errors = [];
        await tab.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await tab.goto(loc + page, {
          waitUntil: 'domcontentloaded',
          timeout: 15000,
        });
        await tab.waitForTimeout(600);
        const status = await tab.evaluate(() => ({
          header: !!document.querySelector('header'),
          footer: !!document.querySelector('footer'),
          urlCount: document.querySelectorAll('a[href$="/our-services/"]')
            .length,
          homeCount: document.querySelectorAll('a[href="/portfolio/"]').length,
          main: document.querySelectorAll('h1').length,
          placeholder: document.body.innerText.includes('Write this page'),
          overflow: document.documentElement.scrollWidth - innerWidth,
          text: document.body.innerText.trim().slice(0, 110),
        }));
        if (
          errors.length ||
          status.overflow ||
          status.placeholder ||
          !status.main ||
          !status.urlCount ||
          !status.homeCount
        ) {
          console.log(
            'Unexpected page state',
            theme,
            page,
            width,
            status,
            errors,
          );
          process.exitCode = 1;
        }
        const obj = {
          theme,
          page: page || 'home',
          width,
          ...status,
          errors: [...errors],
        };
        results.push(obj);
        if (width === 1440 || status.overflow || errors.length)
          console.log(
            theme,
            page || 'home',
            width,
            JSON.stringify(status).slice(0, 205),
            errors.slice(0, 3),
          );
        if (width === 1440 || ['luca', 'blank'].includes(theme))
          await tab.screenshot({
            path: path.join(
              dir,
              theme + '-' + (page ? 'services' : 'home') + '-' + width + '.png',
            ),
          });
        if (!page) {
          try {
            tab.setDefaultTimeout(3500);
            const menu = tab.locator('button.menu-toggle').first();
            if (await menu.isVisible()) await menu.click();
            const link = tab
              .locator('a[href="/portfolio/our-services/"]')
              .first();
            const group = link.locator('xpath=ancestor::details[1]/summary');
            if (await group.isVisible()) await group.click();
            await link.click();
            await tab.waitForURL(loc + 'our-services/');
            await tab.locator('a[href="/portfolio/"]:visible').first().click();
            await tab.waitForURL(loc);
            console.log('Click pass', theme, width);
          } catch (e) {
            console.log('Click failure', theme, width, e.message.slice(0, 360));
            process.exitCode = 1;
            await tab.screenshot({
              path: path.join(dir, theme + '-error-' + width + '.png'),
            });
          }
        }
      }
    }
  }
  await writeFile(
    path.join(dir, 'report.json'),
    JSON.stringify(results, null, 2),
  );
} finally {
  await browser.close();
  staticServer?.close();
  staticServer?.closeAllConnections();
}
