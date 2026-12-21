import { allowedPageField } from '../page-fields.mjs';
import { mergeField } from '../snapshot-merge.mjs';
import { nodeLocked } from '../shared.mjs';

export function textTools({
  page,
  project,
  fail,
  templateLayers,
  fieldIds,
  readLayout,
  author,
  live,
  seen,
}) {
  return {
    update_text: {
      description:
        "Replace one text field of a template section (fieldId from get_page's texts). Plain text with optional Markdown links: [label](/page#section-id). Use linkTargets from get_page on the destination page; never invent section IDs.",
      inputSchema: {
        type: 'object',
        properties: {
          page: { type: 'string' },
          fieldId: { type: 'string' },
          value: { type: 'string' },
          ifVersion: {
            type: 'integer',
            description:
              "The text's version from get_page. Separate edits merge. Overlapping replacements require review.",
          },
        },
        required: ['page', 'fieldId', 'value'],
      },
      run({ page: slug, fieldId, value, ifVersion }) {
        slug = page(slug);
        if (
          typeof fieldId !== 'string' ||
          !allowedPageField(slug, fieldId) ||
          !Object.hasOwn(project.defaults(), fieldId)
        )
          throw fail(400, 'That text field does not belong to this page.');
        if (typeof value !== 'string' || value.length > 2000)
          throw fail(400, 'Text must be at most 2000 characters.');
        const layer = templateLayers(project, slug).find((l) =>
          fieldIds(l.ast).includes(fieldId),
        );
        const { layout } = readLayout(project, slug);
        if (layer && nodeLocked(layout, layer.id))
          throw fail(423, 'That section is locked in Studio.');
        for (let attempt = 0; attempt < 4; attempt++) {
          const row = project.select.get(fieldId);
          const merged =
            (row?.version ?? 0) === ifVersion
              ? value
              : mergeField(
                  project.textRevision(fieldId, ifVersion),
                  row?.value,
                  value,
                  fieldId,
                  fail,
                  (base,desired)=>({kind:'text',page:slug,field:fieldId,base,desired,layer:layer?.id}),
                );
          if (merged.length > 2000)
            throw fail(400, 'The merged text exceeds 2000 characters.');
          if (row?.value === merged)
            return { ok: true, fieldId, value: merged };
          const result = row
            ? project.update.run(merged, author, fieldId, row.version)
            : project.insert.run(fieldId, merged, author);
          if (result.changes) {
            live.changed(project.id, [fieldId], '');
            seen(slug, layer?.id, layer?.label);
            return { ok: true, fieldId, value: merged };
          }
        }
        throw fail(409, 'The text kept changing. Retry.');
      },
    },
  };
}
