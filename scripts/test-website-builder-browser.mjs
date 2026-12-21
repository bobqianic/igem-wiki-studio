import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { temporaryWorkspace } from './test-scratch.mjs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
const dir = await temporaryWorkspace('builder-ui');
console.log('Fixture', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const { api, project } = studioFixture(origin);
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
const tab = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  serviceWorkers: 'block',
});
tab.setDefaultTimeout(15000);
tab.on('response', (r) => {
  if (r.status() >= 400)
    console.log('HTTP', r.status(), new URL(r.url()).pathname);
});
tab.on('pageerror', (e) => console.log('PAGE ERROR', e.message.slice(0, 150)));
await tab.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
const wait = (ms) => tab.waitForTimeout(ms);
const save = async (name, data) =>
  writeFile(path.join(dir, name + '.json'), JSON.stringify(data, null, 2));
const btn = (name, base = tab) =>
  base.getByRole('button', { name, exact: true });
const shot = async (name) => {
  await wait(450);
  await tab.screenshot({ path: path.join(dir, name + '.png') });
};
const frame = tab.frameLocator('iframe[title="Website canvas"]');
const grab = async (name) => {
  await shot(name);
  const controls = await tab
    .locator(
      'button:visible, a:visible, input:visible, textarea:visible, [role=button]:visible',
    )
    .evaluateAll((els) =>
      els.map((el) => [
        el.tagName,
        el.getAttribute('aria-label'),
        el.getAttribute('title'),
        el.innerText?.slice(0, 85),
        el.placeholder,
        el.disabled,
      ]),
    );
  await save(name + '-controls', controls);
  console.log(
    name,
    (await tab.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 590),
  );
};
try {
  await tab.goto(origin + '/workspace');
  const luca = tab.getByRole('button', { name: 'Use Luca', exact: true });
  await luca.waitFor();
  await shot('library');
  await luca.click();
  await tab.locator('#library-project-name').fill('Luca wiki');
  await tab.getByRole('button', { name: /Create & open editor/ }).click();
  await tab.waitForURL(/\?studio=1&project=/);
  const wikiId = new URL(tab.url()).searchParams.get('project');
  if (!(await api('projects')).projects.some(p => p.id === wikiId && p.templateId === 'luca'))
    throw Error('Luca project creation failed');
  await frame.locator('.page-canvas').first().waitFor({ state: 'attached' });
  // Keep exercising the publishing and contact tools on a legacy business site.
  const {id} = await api('projects', {action:'starter',starter:'business',name:'Northlight'});
  await tab.goto(origin + '/?studio=1&project=' + id + '&design=1');
  await frame.locator('.page-canvas').first().waitFor({ state: 'attached' });
  await shot('new-site');
  const panel = tab.locator('.wp-panel');
  const go = async (name) => btn(name, panel).first().click();
  const status = async () => {
    await panel.locator('footer').filter({ hasNotText: 'Working' }).waitFor();
    const err = panel.locator('[role=alert]');
    if (await err.count()) throw Error(await err.innerText());
  };
  for (const part of ['Header', 'Footer']) {
    await frame.locator('[data-website-tool="' + part + '"]').click();
    await panel.locator('[data-layout-part="' + part + '"]').waitFor();
    await go('Done');
  }
  await btn('Site settings').click();
  await panel.getByLabel('Website title').fill('Northlight Services');
  await panel.getByLabel('Search description').fill('Photography and design.');
  await shot('settings');
  await go('Save settings');
  await status();
  await go('Sections');
  await panel.getByRole('button', { name: /Two columns/ }).click();
  await status();
  await go('Contact');
  await panel.getByLabel('Form heading').fill('Start a project');
  await go('Save settings');
  await status();
  await go('Collections');
  await go('New collection');
  await go('Add item');
  await panel.locator('details summary').click();
  await panel.getByLabel('Title', { exact: true }).fill('New launch');
  await panel.getByLabel('Body', { exact: true }).fill('Sample release');
  await go('Save settings');
  await status();
  await go('Hosting');
  await go('Run checks only');
  await status();
  await panel.getByRole('button', { name: 'Edit page' }).first().click();
  await panel.waitFor({ state: 'detached' });
  await btn('Site settings').click();
  await go('Hosting');
  await go('Create preview link');
  await status();
  await shot('publish');
  tab.on('dialog', (d) => d.accept());
  await go('Publish version');
  await status();
  const website = await api('website', null, id);
  if (!website.publication.active) throw Error('Did not publish');
  const url = website.publication.url;
  await tab.goto(url);
  await shot('live');
  console.log(
    'home',
    await tab.title(),
    (await tab.locator('body').innerText()).slice(0, 320),
  );
  if ((await tab.title()) !== 'Northlight Services')
    throw Error('Wrong site title');
  await tab.getByRole('link', { name: 'New launch' }).click();
  await tab.getByText('Sample release').waitFor();
  await tab.goto(url);
  await tab.setViewportSize({ width: 390, height: 844 });
  await shot('mobile');
  await tab.getByRole('link', { name: 'Contact', exact: true }).first().click();
  await shot('form');
  await tab.getByLabel('Your name').fill('Studio test');
  await tab.getByLabel('Email').fill('hello@example.com');
  await tab.getByLabel('Message').fill('An inquiry');
  await btn('Send message').click();
  await tab.getByText(/Thank you/).waitFor();
  await tab.getByRole('link', { name: 'Return home' }).click();
  await tab.waitForURL(url);
  const inbox = await api('website', { name: 'website_inbox' }, id);
  if (inbox.messages[0]?.message !== 'An inquiry')
    throw Error('Message missing');
  await tab.setViewportSize({ width: 1440, height: 900 });
  const blank = await project('blank');
  await tab.goto(origin + '/?studio=1&project=' + blank + '&design=1');
  await frame.getByRole('button', { name: 'Add a section' }).click();
  await panel.getByRole('button', { name: /Two columns/ }).waitFor();
  await go('Done');
  const wiki = await project('regelerate');
  await tab.goto(origin + '/?studio=1&project=' + wiki + '&design=1');
  await btn('Site settings').click();
  await go('Hosting');
  await go('Run checks only');
  await status();
  const summary = panel
    .locator('summary')
    .filter({ hasText: 'Page addresses' });
  await summary.click();
  const rows = panel.locator('.wp-address');
  if (
    (await rows.count()) !== 20 ||
    (await panel.locator('.wp-details').innerText()).includes('/_sites/')
  )
    throw Error('Check the 20-page report.');
  if (await panel.getByText('Large media', { exact: true }).count())
    throw Error('Unrelated media reported.');
  await summary.scrollIntoViewIfNeeded();
  await panel
    .locator('.wp-addresses')
    .evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot('report');
  await panel.getByLabel('Filter page addresses').fill('engineering');
  if (
    (await rows.count()) !== 1 ||
    (await rows.locator('code').innerText()) !== '/engineering/'
  )
    throw Error('Page filter failed.');
  await tab.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value) => {
          window.copiedAddress = value;
        },
      },
    }),
  );
  await rows.locator('button').click();
  await panel.getByText('Page address copied.').waitFor();
  if (
    !(await tab.evaluate(() => window.copiedAddress)).endsWith(
      '/_sites/' + wiki + '/engineering/',
    )
  )
    throw Error('Wrong URL copied.');
  await tab.setViewportSize({ width: 390, height: 844 });
  await panel.getByLabel('Filter page addresses').fill('');
  await panel
    .locator('.wp-addresses')
    .evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot('report-phone');
  if (
    await panel
      .locator('.wp-main')
      .evaluate((el) => el.scrollWidth > el.clientWidth + 1)
  )
    throw Error('Report overflow at phone width.');
  console.log(
    'PASS searchable addresses, copy full URL, 20-page and mobile report.',
  );
  console.log(
    'PASS clickable header, footer, check report and blank canvas insert action.',
  );
  console.log(
    'PASS UI setup, settings, insert, contact, collection, check, release, phone navigation and submission.',
  );
} catch (e) {
  console.log('Review step', e.message.slice(0, 400));
  await grab('stopped').catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
