import { sectionCodeBytes, codeUploadReview } from '../mcp-section-code.mjs';

export function codeTools({
  codeProperties,
  readLayout,
  project,
  page,
  sectionCode,
  codeWriteProperties,
  codeUploads,
  link,
  publicOrigin,
  fail,
  saveSectionCode,
}) {
  return {
    get_section_code: {
      description:
        'Read one custom HTML component field with its byte size, SHA-256 and page version. Set includeContent=false to inspect metadata without returning a large encoded payload. Source files require confirmed Developer access.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          ...codeProperties,
          includeContent: { type: 'boolean', default: true },
        },
        required: ['page', 'id', 'field'],
      },
      run(args) {
        const { layout, version } = readLayout(project, page(args.page));
        const result = sectionCode(args, layout, version);
        if (args.includeContent === false) delete result.content;
        return result;
      },
    },
    get_section_code_upload_url: {
      description:
        'Replace one existing custom component HTML/CSS/JavaScript field by uploading an actual local UTF-8 file, at most 128 KiB (131072 bytes). First get_section_code; review the generated artifact for unnecessary tests/debug/demo content. Returns a 10-minute URL: POST raw file bytes, not JSON/multipart/base64. Checks size, checksum, scope and locks. Independent edits merge before saving. The receipt describes the final saved bytes. Does not require Developer mode or change source files.',
      inputSchema: {
        type: 'object',
        properties: {
          ...codeWriteProperties,
          size: { type: 'integer', minimum: 0, maximum: sectionCodeBytes },
          sha256: {
            type: 'string',
            description: 'SHA-256 computed from the actual local file bytes.',
          },
        },
        required: [
          'page',
          'id',
          'field',
          'ifVersion',
          'ifHash',
          'size',
          'sha256',
          'reviewedForUpload',
        ],
      },
      run(args) {
        const { layout, version } = readLayout(project, page(args.page),args.ifVersion);
        sectionCode(args, layout, version, true);
        const ticket = codeUploads.issue(link, args);
        return {
          url:
            publicOrigin + '/mcp/section-code-upload?upload=' + ticket.secret,
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          expiresAt: ticket.expiresAt,
          maxBytes: sectionCodeBytes,
          body: 'Raw UTF-8 file bytes',
          review: codeUploadReview,
          note: 'Treat this scoped URL as a secret. Send the file directly with your HTTP/file tool; do not create a local proxy or retype an encoded payload. Identical retries return the original receipt. Tickets expire on server restart. Saving updates only this field, then verify the full preview.',
        };
      },
    },
    replace_section_text: {
      description:
        'Apply one exact, unique text replacement within a custom HTML component field without resending its unchanged code or encoded data. Requires get_section_code version/hash and an agent production review. Independent edits merge. The receipt describes the final saved bytes. The resulting field may be at most 128 KiB UTF-8. For a rebuilt generated payload, use get_section_code_upload_url.',
      inputSchema: {
        type: 'object',
        properties: {
          ...codeWriteProperties,
          find: { type: 'string', minLength: 1 },
          replace: { type: 'string' },
        },
        required: [
          'page',
          'id',
          'field',
          'ifVersion',
          'ifHash',
          'find',
          'replace',
          'reviewedForUpload',
        ],
      },
      run(args) {
        if (args.reviewedForUpload !== true) throw fail(400, codeUploadReview);
        if (
          typeof args.find !== 'string' ||
          !args.find ||
          typeof args.replace !== 'string'
        )
          throw fail(
            400,
            'Supply nonempty find text and a replacement string.',
          );
        return saveSectionCode(args, (content) => {
          const offset = content.indexOf(args.find);
          if (offset < 0 || content.indexOf(args.find, offset + 1) >= 0)
            throw fail(
              409,
              'find must match exactly once. Read the latest code and use a unique match. Nothing was saved.',
            );
          return (
            content.slice(0, offset) +
            args.replace +
            content.slice(offset + args.find.length)
          );
        });
      },
    },
  };
}
