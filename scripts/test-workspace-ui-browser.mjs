import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';

const dir = await mkdtemp(path.resolve('work/library-ui-'));
console.log('Fixture:', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
const p = await browser.newPage({ viewport: { width: 1340, height: 900 } });
p.setDefaultTimeout(10000);
await p.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
const errors = [];
p.on('pageerror', (e) => {
  console.warn(e.message.slice(0, 140));
  errors.push(e.message);
});
const role = (type, name) => p.getByRole(type, { name, exact: true });
const btn = (name) => role('button', name);
const menu = (name) => role('menuitem', name);
const field = (name) => role('combobox', name);
const more = (name) => btn('More actions for ' + name).click();
const dialog = p.getByRole('dialog');
const title = role('textbox', 'Project name');
const shot = async (name, target = p) => {
  await p.mouse.move(3, 3);
  await p.waitForTimeout(230);
  if (target === p) {
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
      name + ' overflow',
    );
  } else {
    assert.ok(
      await target.evaluate((n) => n.scrollWidth <= n.clientWidth + 1),
      name + ' overflow',
    );
  }
  await target.screenshot({
    path: path.join(dir, name + '.png'),
    ...(target === p ? { fullPage: true } : {}),
  });
};
const check = async (el) => {
  const style = await el.evaluate((n) => {
    const s = getComputedStyle(n);
    return [s.height, s.borderRadius, s.fontSize];
  });
  assert.deepEqual(style, ['36px', '8px', '13px']);
};
const reg = async () => (await p.request.get(origin + '/api/projects')).json();
const close = async () => {
  await btn('Close').click();
  await dialog.waitFor({ state: 'hidden' });
};
try {
  await p.goto(origin + '/workspace');
  const templates = (await reg()).templates;
  const notebook = templates.find((t) => t.id === 'regelerate').name;
  const swiss = templates.find((t) => t.id === 'swiss').name;
  await btn(notebook).waitFor();
  console.log('Original projects:', (await reg()).projects.length);
  await shot('initial');
  await btn(notebook).click();
  if (await p.locator('.library-new-copy').count())
    await p.locator('.library-new-copy summary').click();
  await title.waitFor();
  await title.fill('Team notebook');
  await shot('create', dialog);
  await check(title);
  await btn('Create & open editor').click();
  await p.waitForURL(/studio=1&project=/);
  const frame = p.frameLocator('iframe[title="Website canvas"]');
  await frame.locator('main').first().waitFor();
  await btn('Edit').click();
  await btn('Footer').waitFor();
  await p.locator('.nb-pages').click();
  await role('option', 'Judging').click();
  const heading = frame.locator('.page-heading h1[data-template-key]').first();
  await heading.click();
  const bar = role('toolbar', 'Canvas formatting');
  await btn('Order').waitFor();
  for (const name of [
    'Select parent',
    'Select top parent',
    'Detach from parent',
  ])
    await btn(name).waitFor();
  await shot('toolbar', bar);
  assert.ok(
    !(await bar.innerText()).includes((await heading.innerText()).trim()),
  );
  await p.goto(origin + '/workspace');
  await role('link', 'Team notebook').waitFor();
  await shot('projects');
  await more('Team notebook');
  await menu('Save as team template').click();
  await role('textbox', 'Template name').fill('Team layout');
  await btn('Save template').click();
  await btn('Manage Team layout').click();
  await role('textbox', 'Template name').fill('Lab layout');
  await btn('Rename').click();
  await btn('Manage Lab layout').click();
  await field('Source project').click();
  await role('option', 'Team notebook').click();
  await btn('Save version 2').click();
  await btn('Manage Lab layout').click();
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
  await btn('Manage Lab layout').click();
  await btn('Archive').click();
  await p.locator('summary').filter({ hasText: 'Archived templates' }).click();
  await btn('Lab layout').click();
  await btn('Unarchive').click();
  await btn('Manage Lab layout').waitFor();
  assert.equal((await reg()).teamTemplates[0].revision, 3);
  console.log(
    'Passed template creation, rename, version restore and archiving.',
  );
  await btn('More actions for Team notebook').focus();
  await p.keyboard.press('Enter');
  await p.getByRole('menu').waitFor();
  await p.keyboard.press('Escape');
  await p.getByRole('menu').waitFor({ state: 'hidden' });
  await check(p.locator('.library-project-more').first());
  await check(p.locator('.library-project-actions .studio-primary').first());
  await btn(notebook).click();
  await shot('continue', dialog);
  await p.locator('.library-new-copy summary').click();
  await title.fill('Team notebook');
  assert.ok(await btn('Create & open editor').isDisabled());
  await title.fill('Notebook draft');
  await shot('copy', dialog);
  await btn('Create & open editor').click();
  await p.waitForURL(/studio=1&project=/);
  await p.goto(origin + '/workspace');
  await more('Notebook draft');
  await shot('menu', p.getByRole('menu'));
  await menu('Rename project').click();
  await title.fill('Design notebook');
  await shot('rename', dialog);
  await check(title);
  await btn('Save name').click();
  await role('link', 'Design notebook').waitFor();
  await more('Design notebook');
  await menu('Change template').click();
  await field('Template').waitFor();
  await shot('change', dialog);
  await check(field('Template'));
  await field('Template').click();
  await shot(
    'options',
    p.locator('.studio-picker-popup, .studio-picker-field').last(),
  );
  await role('option', swiss).click();
  await btn('Preview template').click();
  await field('Viewport').click();
  await role('option', 'Mobile').click();
  await field('Page').click();
  await role('option', 'Judging').click();
  await p.locator('.template-change-footer button:enabled').waitFor();
  await shot('preview', dialog);
  await btn('Apply previewed template').click();
  await dialog.waitFor({ state: 'hidden' });
  const row = p.locator('article').filter({ hasText: 'Design notebook' });
  await row.getByText(swiss).waitFor();
  await more('Design notebook');
  await menu('Change template').click();
  await btn('Roll back to ' + notebook).waitFor();
  await shot('rollback', dialog);
  await btn('Roll back to ' + notebook).click();
  await row.getByText(notebook).waitFor();
  console.log(
    'Passed toolbar, creation, duplicate validation, rename, preview, apply and rollback.',
  );
  await p.setViewportSize({ width: 390, height: 820 });
  await shot('phone');
  await more('Design notebook');
  await menu('Set as main website').click();
  await row.getByText('Main website').waitFor();
  await more('Design notebook');
  await menu('Delete project…').click();
  if ((await reg()).projects.length > 1) {
    assert.ok(await btn('Delete project').isDisabled());
    await field('Choose the new main website').click();
    await p.getByRole('option').nth(1).click();
  }
  await shot('delete', dialog);
  await btn('Delete project').click();
  await p.locator('.library-trash summary').click();
  await btn('Restore project Design notebook').waitFor();
  await shot('trash', p.locator('.library-trash'));
  await btn('Restore project Design notebook').click();
  await role('link', 'Design notebook').waitFor();
  await more('Design notebook');
  await menu('Change template').click();
  await shot('mobile-change', dialog);
  await field('Template').click();
  await role('option', swiss).click();
  await btn('Preview template').click();
  await field('Viewport').waitFor();
  const checkPreview = async (width) => {
    const f = p.locator('.template-change-preview iframe');
    await p.waitForFunction((expected) => {
      const frame = document.querySelector('.template-change-preview iframe');
      if (!frame?.contentWindow || frame.contentWindow.innerWidth !== expected)
        return false;
      const r = frame.getBoundingClientRect(),
        parent = frame.parentElement.getBoundingClientRect();
      return (
        r.width > 0 && r.left >= parent.left - 1 && r.right <= parent.right + 1
      );
    }, width);
    assert.equal(await f.evaluate((el) => el.contentWindow.innerWidth), width);
  };
  await checkPreview(390);
  await p.locator('.template-change-footer button:enabled').waitFor();
  await shot('phone-preview', dialog);
  await field('Viewport').click();
  await role('option', 'Desktop').click();
  await checkPreview(1200);
  await shot('phone-desktop', dialog);
  await close();
  await p.setViewportSize({ width: 320, height: 600 });
  await shot('narrow');
  await btn(notebook).click();
  await p.locator('.library-new-copy summary').click();
  await shot('narrow-copy', dialog);
  await close();
  assert.deepEqual(errors, []);
  console.log(
    'Passed main website, delete, restore and responsive workspace checks.',
  );
} catch (e) {
  console.error(e);
  await p.screenshot({ path: path.join(dir, 'failure.png') });
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
