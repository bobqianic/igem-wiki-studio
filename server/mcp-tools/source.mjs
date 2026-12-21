import { sourceNotice } from '../project-source.mjs';

export function sourceTools({ link, projectSource, project, author }) {
  const sourceOwner = {
    id: link.id,
    name: link.name,
    approvedBy: link.created_by,
    expiresAt: link.expires_at,
  };
  const readonly = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  };
  const sourcePath = {
    type: 'string',
    description:
      'Exact relative path in list_source_files. New components belong under app/project-components/ or components/project/.',
  };
  const leaseProperties = {
    path: sourcePath,
    lockToken: {
      type: 'string',
      description:
        'Private lease token from acquire_source_lock; never use another editor’s token.',
    },
  };
  const duration = {
    type: 'integer',
    minimum: 30,
    maximum: 900,
    default: 300,
    description: 'Lease duration in seconds; capped at the MCP link expiry.',
  };
  const writeProperties = {
    ...leaseProperties,
    ifVersion: { type: 'integer' },
    ifBaseHash: { type: 'string' },
  };
  return {
    get_source_status: {
      description:
        'Read current source editing reservations: lock owner (connection and agent label), expiry, and latest saved revision/author/time. Optional path gives one file; omit for all active project locks and modified files. Lock status is current at request time, not a push subscription. No lease tokens are exposed.',
      annotations: readonly,
      inputSchema: { type: 'object', properties: { path: sourcePath } },
      run: (args) => projectSource.status(project.id, args.path, link.id),
    },
    acquire_source_lock: {
      description:
        'Reserve one editable source file before any write, replacement or restore. Default 5 minutes, maximum 15 minutes, automatically expires. Fails if already held, even by another agent on this link. Returns a private lockToken. Read again after acquiring, renew before expiry, and release when finished. Do not reserve unrelated files.',
      inputSchema: {
        type: 'object',
        properties: {
          path: sourcePath,
          ttlSeconds: duration,
          editorName: {
            type: 'string',
            description:
              'Short agent/developer label shown alongside the authenticated link owner; this label is self-reported.',
          },
        },
        required: ['path'],
      },
      run: (args) => projectSource.acquire(project.id, sourceOwner, args),
    },
    renew_source_lock: {
      description:
        'Extend your still-active source lease while working. Requires its token. An expired lease cannot be renewed: acquire a new one and reread the file. Reads and writes do not extend a lease automatically.',
      inputSchema: {
        type: 'object',
        properties: { ...leaseProperties, ttlSeconds: duration },
        required: ['path', 'lockToken'],
      },
      run: (args) => projectSource.renew(project.id, sourceOwner, args),
    },
    release_source_lock: {
      description:
        'Release your source-file reservation when finished or abandoning the edit. Requires its token. Cannot release another editor’s lease.',
      inputSchema: {
        type: 'object',
        properties: leaseProperties,
        required: ['path', 'lockToken'],
      },
      run: (args) => projectSource.release(project.id, sourceOwner, args),
    },
    list_source_files: {
      description:
        'Developer only: list this wiki’s release source and project overrides, including editable flags, versions, last saved author/time, conflicts, and per-file lock owner/expiry. ' +
        sourceNotice,
      annotations: readonly,
      inputSchema: { type: 'object', properties: {} },
      run: () => ({
        files: projectSource.list(project.id, link.id),
        notice: sourceNotice,
      }),
    },
    read_source_file: {
      description:
        'Read template/component source with version and baseHash required for edits. Paginated by lines and character offset for large generated JSON. A new component path returns exists=false with creation version/hash.',
      annotations: readonly,
      inputSchema: {
        type: 'object',
        properties: {
          path: sourcePath,
          startLine: { type: 'integer' },
          lineCount: { type: 'integer', maximum: 500 },
          offset: { type: 'integer' },
        },
        required: ['path'],
      },
      run: (args) => projectSource.read(project.id, args, link.id),
    },
    write_source_file: {
      description:
        'Save a complete project-specific template/component file. Read first; never overwrite unread content. Source edits affect exported builds and Studio Design/Preview. Revisions are retained for rollback. No server execution or filesystem access.',
      inputSchema: {
        type: 'object',
        properties: { ...writeProperties, content: { type: 'string' } },
        required: ['path', 'content', 'ifVersion', 'ifBaseHash', 'lockToken'],
      },
      run: (args) => projectSource.write(project.id, author, args, sourceOwner),
    },
    replace_source_text: {
      description:
        'Replace one exact, unique text match in a source file. Useful for large template JSON and small component fixes. Requires the latest version/baseHash. Does not execute code or update live Studio.',
      inputSchema: {
        type: 'object',
        properties: {
          ...writeProperties,
          oldText: { type: 'string' },
          newText: { type: 'string' },
        },
        required: [
          'path',
          'oldText',
          'newText',
          'ifVersion',
          'ifBaseHash',
          'lockToken',
        ],
      },
      run: (args) =>
        projectSource.replace(project.id, author, args, sourceOwner),
    },
    get_source_history: {
      description:
        'List the last 20 saved revisions of one project source file. Version 0 always restores the installed release (or removes a newly added component).',
      annotations: readonly,
      inputSchema: {
        type: 'object',
        properties: { path: sourcePath },
        required: ['path'],
      },
      run: (args) => ({
        revisions: projectSource.history(project.id, args.path),
      }),
    },
    restore_source_file: {
      description:
        'Restore a previous source revision, or targetVersion=0 to use the installed release again. Creates a new version and preserves the outgoing revision. Requires latest version/baseHash.',
      inputSchema: {
        type: 'object',
        properties: {
          ...writeProperties,
          targetVersion: { type: 'integer', minimum: 0 },
        },
        required: [
          'path',
          'targetVersion',
          'ifVersion',
          'ifBaseHash',
          'lockToken',
        ],
      },
      run: (args) =>
        projectSource.restore(project.id, author, args, sourceOwner),
    },
  };
}
