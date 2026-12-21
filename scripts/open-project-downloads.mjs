// Browser tests select the exact project row, including when it isn't the default.
export async function openProjectDownloads(page, origin, projectId, onMenu) {
  await page.goto(origin + '/workspace');
  const row = page.locator('article').filter({
    has: page.locator('a[href="/?studio=1&project=' + projectId + '"]'),
  });
  await row.getByRole('button', { name: /^More actions for / }).click();
  const item = page.getByRole('menuitem', { name: 'Download website files', exact: true });
  await item.waitFor();
  if (onMenu) await onMenu(item);
  await item.click();
  await page.getByRole('dialog', { name: 'Download website files', exact: true }).waitFor();
}
