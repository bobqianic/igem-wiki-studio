// For integration scenarios that intentionally edit the latest state, read
// the relevant revision first. Tests of missing or stale writes call the
// raw transport directly. Never retry or substitute explicit revisions.
export async function editArguments(call, name, args) {
  if (!args) return args;
  if (name === 'delete_page' && !args.inspectOnly && !('ifVersion' in args)) {
    const preview = await call(name, { slug: args.slug, inspectOnly: true });
    return { ifVersion: preview.version, ...args };
  }
  if (
    ['move_page_in_menu', 'set_menu'].includes(name) &&
    !('ifVersion' in args)
  ) {
    const site = await call('get_site_overview', {});
    return { ifVersion: site.menu.version, ...args };
  }
  if (
    ![
      'update_text',
      'update_section',
      'move_section',
      'style_element',
      'delete_section',
      'set_page_css',
    ].includes(name)
  )
    return args;
  const page = await call('get_page', { page: args.page });
  const text = name === 'update_text';
  const field =
    text &&
    [...page.pageFields, ...page.sections.flatMap((s) => s.texts ?? [])].find(
      (item) => item.fieldId === args.fieldId,
    );
  return {
    ifVersion: text ? field?.version : page.version,
    ...(text || name === 'update_section'
      ? { designVersion: page.designVersion }
      : {}),
    ...args,
  };
}
