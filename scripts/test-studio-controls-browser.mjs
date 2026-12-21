import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor, openLegacyArtboard } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/control-test-'));
console.log('Fixture:', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const p = await browser.newPage({ viewport: { width: 1320, height: 900 } });
p.setDefaultTimeout(11000);
p.on('dialog', (d) => d.accept());
const errors = [];
p.on('pageerror', (e) => {
  console.log(e.message.slice(0, 144));
  errors.push(e.message);
});
await p.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
const btn = (name, root = p) => root.getByRole('button', { name, exact: true });
const shot = (name) => p.screenshot({ path: path.join(dir, name + '.png') });
const frame = p.frameLocator('iframe[title="Website canvas"]');
let projectNumber = 0;
const start = async (templateId) => {
  const { id } = await (
    await p.request.post(origin + '/api/projects', {
      headers: { origin },
      data: {
        action: 'create',
        templateId,
        name: 'Research notebook ' + ++projectNumber,
      },
    })
  ).json();
  assert.ok(id);
  await p.goto(origin + '/?studio=1&project=' + id);
  await frame.locator('main').first().waitFor();
  await btn('Edit').click();
  await btn('Footer').waitFor();
};

const field = (name) => p.getByRole('combobox', { name, exact: true });

const area = p.locator('.nb-properties');
const wait = () => p.waitForTimeout(240);
const textField = (name) => p.getByRole('textbox', { name, exact: true });
const panel = async (name) => {
  await p.mouse.move(80, 80);
  await wait();
  await area.screenshot({ path: path.join(dir, name + '.png') });
  const overflow = await area.evaluate((el) =>
    Array.from(
      el.querySelectorAll(
        '.ds-scroll,.index-editor,.studio-properties,.studio-pages,.studio-layers',
      ),
    )
      .filter((n) => n.clientWidth && n.scrollWidth > n.clientWidth + 2)
      .map((n) => [n.className, n.clientWidth, n.scrollWidth]),
  );
  assert.deepEqual(overflow, [], name + ' must fit the panel');
  assert.equal(await area.locator('select').count(), 0);
};
const appearances = [];
const actionStyle = (name) =>
  btn(name).evaluate((el) => {
    const s = getComputedStyle(el);
    return [
      s.height,
      s.borderRadius,
      s.backgroundColor,
      s.borderColor,
      s.color,
      s.fontSize,
    ];
  });
async function check(target, name) {
  await target.waitFor();
  await target.blur();
  const style = await target.evaluate((el) => {
    const s = getComputedStyle(el);
    return [
      s.backgroundColor,
      s.borderRadius,
      s.fontSize,
      s.borderTopWidth,
      s.borderTopColor,
      s.height,
      s.color,
      s.padding,
    ];
  });
  appearances.push({ name, style });
  console.log(name, style.join(' '));
}
async function menu(name, image) {
  const c = field(name);
  await c.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await c.click();
  const list = p.getByRole('listbox', { name, exact: true });
  await list.waitFor();
  await panel(image);
  const bounds = await list.boundingBox();
  assert.ok(
    bounds.x >= 0 &&
      bounds.y >= 0 &&
      bounds.x + bounds.width <= p.viewportSize().width + 1 &&
      bounds.y + bounds.height <= p.viewportSize().height + 1,
  );
  await p.keyboard.press('Escape');
  await wait();
  assert.equal(await c.getAttribute('aria-expanded'), 'false');
}
try {
  await start('regelerate');
  await panel('theme');
  const strip = area.getByRole('navigation', { name: 'Edit tools' });
  assert.deepEqual(await strip.getByRole('button').allTextContents(), [
    'Properties',
    'Pages',
    'Layers',
    'Sidebar',
  ]);
  assert.equal(
    await area.locator('textarea[aria-label="Page CSS code"]').count(),
    0,
  );
  await btn('History').scrollIntoViewIfNeeded();
  await panel('more-tools');
  await btn('Reusable blocks').scrollIntoViewIfNeeded();
  await p.setViewportSize({ width: 390, height: 810 });
  await panel('phone-theme');
  await p.setViewportSize({ width: 320, height: 770 });
  await panel('phone-small');
  for (const label of ['Properties', 'Pages', 'Layers', 'Sidebar']) {
    const text = btn(label, strip).locator('span');
    assert.ok(
      await text.evaluate(
        (n) => n.scrollWidth <= n.parentElement.clientWidth + 1,
      ),
      label,
    );
  }
  await p.setViewportSize({ width: 1320, height: 900 });
  await wait();
  assert.equal(await btn('Find element').count(), 0);
  await btn('Animate').click();
  assert.equal(await btn('Find').count(), 0);
  await p.getByLabel('Filter template elements').waitFor();
  await panel('elements');
  await btn('Back to properties').click();
  await btn('Edit SVG').click();
  await p.getByPlaceholder('Search SVGs').waitFor();
  assert.ok(await p.locator('.ds-list .ds-row').count());
  await btn('Back to properties').click();
  await btn('Header & logo').click();
  await btn('Back to properties').click();
  await btn('Footer').click();
  await btn('Back to properties').click();
  await p.getByText('Page layout', { exact: true }).click();
  await check(field('Content width'), 'page width');
  await check(p.getByLabel('Section gap (px)'), 'section gap');
  await menu('Content width', 'width');
  await p.getByText('Page layout', { exact: true }).click();
  await btn('Header & logo').click();
  await panel('header');
  await check(textField('Site name'), 'name');
  await check(field('Logo and name link'), 'logo link');
  await textField('Site name').scrollIntoViewIfNeeded();
  await panel('branding');
  await menu('Logo and name link', 'logo-link');
  const buttonStyle = await actionStyle('Add link');
  await btn('Add link').click();
  await check(textField('Link label'), 'label');
  await textField('Link label').fill('Our story');
  await menu('Move link to menu', 'menu');
  await p.keyboard.press('Control+z');
  await start('regelerate');
  await btn('Footer').click();
  await btn('Edit Link 1').waitFor();
  if ((await btn('Edit Link 1').getAttribute('aria-expanded')) !== 'true')
    await btn('Edit Link 1').click();
  await panel('footer');
  assert.deepEqual(await actionStyle('Add image link'), buttonStyle);
  await check(textField('Link 1 text'), 'footer text');
  await check(field('Link 1 destination'), 'footer link');
  await menu('Link 1 destination', 'footer-link');
  await btn('Sidebar').click();
  await btn('Card').click();
  await p.getByText('Customize style', { exact: true }).click();
  await check(field('Start with'), 'sidebar start');
  await check(field('Position'), 'sidebar side');
  await check(p.getByLabel('Panel heading'), 'sidebar heading');
  await check(
    p.getByRole('button', { name: /Sidebar active link:/i }),
    'sidebar color',
  );
  await panel('sidebar');
  await menu('Start with', 'start');
  await menu('Compact preview', 'preview');
  await p.setViewportSize({ width: 390, height: 825 });
  await wait();
  await menu('Position', 'narrow');
  await p.setViewportSize({ width: 1320, height: 900 });
  await start('regelerate');
  await btn('Pages').click();
  await panel('pages');
  assert.deepEqual(await actionStyle('New page'), buttonStyle);
  await check(field('Current project'), 'project');
  await menu('Current project', 'projects');
  await btn('Loading animation').click();
  await check(field('Show animation'), 'frequency');
  await check(textField('Welcome message'), 'message');
  await panel('loading');
  await btn('Layers').click();
  await panel('layers');
  assert.equal(await btn('Page CSS').count(), 0);
  await btn('Properties').click();
  await btn('Reusable blocks').waitFor();
  await start('regelerate');
  await openLegacyArtboard(p);
  await p.locator('.studio-topbar').waitFor();
  await wait();
  await shot('move');
  await start('regelerate');
  await btn('Reusable blocks').click();
  await panel('blocks');
  await btn('Overview').click();
  await p.getByText('Page layout', { exact: true }).click();
  const gap = p.getByLabel('Section gap (px)');
  const next = (await gap.inputValue()) === '53' ? '54' : '53';
  await gap.fill(next);
  await gap.blur();
  await btn('History').click();
  await p.getByText('Changes this session', { exact: true }).click();
  assert.match(
    await p.getByLabel('Changes this session diff').innerText(),
    new RegExp('"gap": ' + next),
  );
  await btn('Download diff').waitFor();
  await panel('history');
  assert.deepEqual(errors, []);
  const uniform = appearances.map(({ style }) => style.slice(0, 6));
  assert.deepEqual(
    [...new Set(uniform.map((v) => JSON.stringify(v)))],
    [JSON.stringify(uniform[0])],
  );
  console.log(
    'Passed field consistency, menu positioning, layout and narrow width checks.',
  );
} catch (e) {
  await shot('failure');
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
