import { mergeField } from '../snapshot-merge.mjs';
import { tool, version } from './editing.mjs';
import { transaction } from '../document-store.mjs';

const fields = {
  title: 'site:meta-title',
  description: 'site:meta-description',
  brand: 'brand',
};
const limits = { title: 200, description: 500, brand: 200 };

// Keep the published title independent of the visible brand. Each row's
// revision is monotonic, including brand changes from Studio's own editor.
export function metadataTools({ project, db, link, fail, author, live }) {
  function read() {
    const defaults = project.defaults();
    const result = { version: 0 };
    for (const [key, id] of Object.entries(fields)) {
      const row = project.select.get(id);
      result[key] = row?.value ?? defaults[id] ?? '';
      result.version += row?.version || 0;
    }
    return {
      ...result,
      effectiveTitle: result.title || result.brand || 'Website',
    };
  }

  const tools = {
    get_site_metadata: tool(
      'Read the site title, description, visible brand and combined version. An empty title inherits the brand. Use the returned version as ifVersion.',
      {},
      [],
      read,
      true,
    ),
  };
  if (link.page || link.mode === 'readonly') return tools;
  tools.update_site_metadata = tool(
    'Update published website metadata on all pages. Provide ifVersion from get_site_metadata and any of title, description or brand. Only brand changes the visible brand field. Empty title restores the brand fallback, empty description clears the default. Existing page summaries take precedence.',
    {
      ifVersion: version,
      ...Object.fromEntries(
        Object.entries(limits).map(([k, maxLength]) => [
          k,
          { type: 'string', maxLength },
        ]),
      ),
    },
    ['ifVersion'],
    (args) => {
      const keys = Object.keys(args).filter((k) => k !== 'ifVersion');
      if (
        !keys.length ||
        keys.some(
          (k) =>
            !Object.hasOwn(fields, k) ||
            typeof args[k] !== 'string' ||
            args[k].length > limits[k] ||
            (k === 'brand' && !args[k].trim()) ||
            Array.from(args[k]).some(
              (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127,
            ),
        )
      )
        throw fail(
          400,
          'Supply single-line title, description or non-empty brand within the stated limits.',
        );
      const changed = [];
      const result = transaction(db, () => {
        const current = read();
        if (args.ifVersion !== current.version) {
          const base = JSON.parse(
            project.settingRevision(
              'metadata',
              args.ifVersion,
              current.version,
            ),
          );
          const defaults = project.defaults();
          const offer = () => ({
            kind: 'metadata',
            base: Object.fromEntries(
              keys.map((k) => [
                k,
                base[fields[k]] ?? defaults[fields[k]] ?? '',
              ]),
            ),
            desired: Object.fromEntries(
              keys.map((k) => [k, requested[k].trim()]),
            ),
          });
          const requested = args;
          args = { ...args };
          for (const k of keys) {
            args[k] = mergeField(
              base[fields[k]] ?? defaults[fields[k]] ?? '',
              current[k],
              args[k].trim(),
              'Website metadata/' + k,
              fail,
              offer,
            );
            if (
              args[k].length > limits[k] ||
              (k === 'brand' && !args[k].trim())
            )
              throw fail(
                400,
                'The merged metadata exceeds the field limits or has an empty brand.',
              );
          }
        }
        for (const key of keys) {
          const id = fields[key],
            value = args[key].trim();
          if (current[key] === value) continue;
          const row = project.select.get(id);
          const write = row
            ? project.update.run(value, author, id, row.version)
            : project.insert.run(id, value, author);
          if (!write.changes)
            throw fail(409, 'Metadata changed. Read get_site_metadata again.');
          changed.push(id);
        }
        return read();
      });
      if (changed.length) live.changed(project.id, changed, '');
      return { ok: true, ...result };
    },
  );
  return tools;
}
