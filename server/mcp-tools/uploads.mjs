export function uploadsTools({
  mediaPage,
  base64,
  mediaUploads,
  link,
  page,
  uploadId,
  mediaUploadURL,
  fail,
  agentId,
  mediaUploadOrigin,
}) {
  return {
    upload_media: {
      description:
        'Upload a small image, PDF or other supported file (up to 512 KiB) directly through MCP. Returns a permanent media URL for add_section/update_section; does not alter page content. For larger files use chunk uploads or get_media_upload_url.',
      inputSchema: {
        type: 'object',
        properties: {
          page: mediaPage,
          name: {
            type: 'string',
            description: 'Filename including extension',
          },
          base64,
        },
        required: ['page', 'name', 'base64'],
      },
      run(args) {
        return mediaUploads.upload(link, page(args.page), args);
      },
    },
    start_media_upload: {
      description:
        'Start a resumable upload of an image or file. Supply filename and exact byte size. Returns uploadId, nextOffset and chunkBytes. Send chunks in order with upload_media_chunk. Sessions last 24 hours and are private to this link and page. Supports the same formats and limits as the editor.',
      inputSchema: {
        type: 'object',
        properties: {
          page: mediaPage,
          name: { type: 'string' },
          size: {
            type: 'integer',
            minimum: 16,
            description: 'Exact file size in bytes, not base64 length',
          },
        },
        required: ['page', 'name', 'size'],
      },
      run(args) {
        return mediaUploads.start(link, page(args.page), args);
      },
    },
    upload_media_chunk: {
      description:
        'Append up to 512 KiB of base64-encoded file bytes at nextOffset. First chunk must contain at least 16 bytes. Repeating the same bytes at the same offset is safe. Automatically completes when all declared bytes arrive and returns the permanent media URL.',
      inputSchema: {
        type: 'object',
        properties: {
          page: mediaPage,
          uploadId,
          offset: { type: 'integer', minimum: 0 },
          base64,
        },
        required: ['page', 'uploadId', 'offset', 'base64'],
      },
      run(args) {
        return mediaUploads.append(link, page(args.page), args);
      },
    },
    get_media_upload: {
      description:
        'Check an upload’s receivedBytes, nextOffset and completion. Use after a lost response or reconnect to resume without duplicating the file.',
      inputSchema: {
        type: 'object',
        properties: { page: mediaPage, uploadId },
        required: ['page', 'uploadId'],
      },
      run(args) {
        return mediaUploads.status(link, page(args.page), args.uploadId);
      },
    },
    cancel_media_upload: {
      description:
        'Discard an unfinished upload and its temporary bytes. Cannot delete completed media or page content.',
      inputSchema: {
        type: 'object',
        properties: { page: mediaPage, uploadId },
        required: ['page', 'uploadId'],
      },
      run(args) {
        return mediaUploads.cancel(link, page(args.page), args.uploadId);
      },
    },
    get_media_upload_url: {
      description:
        'For clients with HTTP/file access: request a short-lived binary upload URL for a file on this page. POST the actual file bytes (not multipart or JSON) to that URL. The POST response contains the permanent /api/media/ URL. If direct media is unavailable, use start_media_upload instead. Never put the temporary upload URL in page content.',
      inputSchema: {
        type: 'object',
        properties: {
          page: mediaPage,
          name: { type: 'string' },
          size: { type: 'integer', minimum: 16 },
        },
        required: ['page', 'name', 'size'],
      },
      async run(args) {
        page(args.page);
        if (!mediaUploadURL)
          throw fail(
            409,
            'Direct media is not configured. Use start_media_upload and upload_media_chunk instead.',
          );
        const ticket = await mediaUploadURL(
          { name: args.name, size: args.size },
          { userId: agentId, libraryProject: !link.page && ['standard','developer'].includes(link.mode) ? link.project_id : undefined, mcp: { id: link.id, version: link.access_version } },
        );
        return {
          ...ticket,
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            Origin: mediaUploadOrigin,
          },
          body: 'Raw file bytes',
          note: 'This URL is a temporary secret. Use it only for the upload. Insert the permanent url from the HTTP response into the page.',
        };
      },
    },
  };
}
