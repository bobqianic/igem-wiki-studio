# Website Studio architecture and verification guide

Website Studio still runs as one Node.js application with SQLite. The refactor separates code by responsibility while preserving the editor, the self-hosted API, the website export and the standalone upload helper. The original project database and saved layout JSON require no conversion.

## Start from the source ZIP

Extract the archive, open the `website-studio` directory and use Node.js 24 with npm.

```sh
npm ci
npm ci --prefix upload-helper
npm run build
npm test
```

The build creates `selfhost-dist/` and downloads the locked native image packages on a fresh machine. Run the build again after changing server code, shared types, templates, the helper or export files. Several tests exercise the compiled release. GitHub Actions runs the same commands. The build workflow creates an artifact and leaves deployment to the operator.

For UI work, `npm run dev` starts the Vinext adapter. When hosting metadata is absent, `scripts/init-local.mjs` creates missing local D1 tables using `wrangler.local.json`. Running it again preserves existing tables. The local emulator stores its state under `.wrangler/`. Existing hosted checkouts can keep their `.openai/hosting.json` bindings.

For the full editor server, follow `SELF-HOST.md` and `UPDATE-SERVER.md`. Keep the existing `DATA_DIR`, `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `CF_ACCESS_ORIGIN` and `MEDIA_ORIGIN` configuration, then run `npm start` from a built checkout. Keep runtime data outside the application release. The ZIP contains source, templates and bundled assets. Live projects, uploaded files, credentials and browser sessions stay on their existing machines.

For an isolated local session after building, run `npm run preview:studio`. The [template designer guide](TEMPLATE-DESIGNER.md) explains the local test identity, port, editing controls and MCP workflow.

## Where to make changes

| Responsibility | Main files | Design rule |
| --- | --- | --- |
| Document model | `app/document/schema.ts`, `operations.ts`, `history.ts` | Keep validation, layout operations, undo and three-way merging independent of React. The old `app/canvas-schema.ts` and `app/studio-engine.ts` imports still work. |
| Editing | `app/studio-editor.tsx` and `app/editor/` | The shell composes the header, layers, stage, inspector and overlays. The controller coordinates the panels. `use-document-session.ts` owns the draft, saved base and conflicts. `use-layout-persistence.ts` handles manual saves and autosave. |
| Template design | `app/document/template-design.ts`, `template-tree.ts`, `template-outline.ts`, `app/editor/designer/`, `server/template-design.mjs`, `server/mcp-tools/design.mjs` | Share the design schema, element keys, placement handling and version checks between UI and MCP. Apply overrides during rendering so original fields remain editable. |
| Rendering | `app/renderer/page-renderer.tsx`, `app/page-canvas.tsx` | Resolve built-in sections, copied pages, appearance and templates consistently for editing and read-only views. Keep editor-only gestures in the editor. |
| Page data | `server/project-pages.mjs` | Resolve template defaults, saved rows, custom pages and removed pages. Export, search and MCP use the same snapshot function. |
| Writes and collaboration | `server/document-store.mjs`, `server/live.mjs` | Validate layouts and check versions at save time. Write the page, proposal text and shared header or footer changes in one SQLite transaction. Notify peers after commit. |
| MCP | `server/mcp.mjs`, `server/mcp-tools/` | Keep connection, scope and protocol handling in the adapter. The nine tool groups handle site settings, pages, sections, text, appearance, code, source, uploads and template design. |
| Publication | `upload-helper/publication-catalog.mjs`, `scripts/export-source.mjs`, `scripts/package-upload-helper.mjs` | Maintain the compiler file list once. The packaged helper includes a versioned SHA-256 inventory. The closure test checks upgrades of older exports. |
| Downloads | `server/export-jobs.mjs`, `server/export-bundles.mjs`, `server/export-journal.mjs` | Keep scheduling, ZIP assembly and restart recovery separate. Enforce user and project scope when serving downloads. |

## Visuals and template assistants

The designer uses `app/document/artwork.ts` to serialize original SVG elements. `stock-motion.json` contains the two editable animation programs for the original assembly illustration and story sketches. The originals continue to run through `app/template-motion.js` until someone customizes a visual. `app/document/motion.ts` applies presets in the editor, preview and static runtime. `app/renderer/art-frame.tsx` renders custom visuals in isolated frames. Custom JavaScript is syntax-checked on the server without being evaluated there.

Every active MCP key has a stored mode and an access version. The signed-in owner can post `change-access` to `/api/mcp-links` with `id`, `mode` and the current `accessVersion`. The update preserves the key and scope. Optional `name` and `days` edits include the current `detailsVersion`. This separate version protects against stale edits and keeps uploads and preview tokens valid when only the name or expiry changes. Omitted fields stay unchanged. A duration of 1, 7 or 30 days starts at save time. The explicit string `never` maps to `expiresAt: null` in the API and the maximum safe integer in the existing SQLite expiry column. Normal revocation checks still apply. Developer upgrades and Developer expiry changes also require a one-use `prepare-developer` grant bound to this link and version. The server checks access after reading each request and before each batch item. It broadcasts tool and prompt list changes on the optional HTTP event stream. Temporary code and media upload tickets are tied to the access version. Private proposals pause outside draft mode, and direct edit previews use a separate identity after permission changes. The server uses the same tool registry for discovery and dispatch. Read only (`readonly`) uses an explicit list of inspection tools, excluding upload tickets and draft operations. Legacy draft links (`template`) can stage design and website changes in a private proposal tied to the link. Only the signed-in owner can apply the proposal. Full access (`standard`) writes content directly within the project or page scope. Developer (`developer`) additionally requires separate confirmation to edit project source. Keys issued by older releases retain their stored mode. New connections default to Full access (`standard`) in both Studio and the API. API clients should specify their intended access level.

## Compatibility and operations

- Template projects store the optional `site:design` record in the project document. The server creates `studio_design_history` on startup, keeping up to 30 previous revisions per project. Interactive approval tokens and ordinary write-enabled preview tokens last ten minutes in memory. Studio persists design proposals in `studio_mcp_design_proposals`. It indexes larger proposals in `studio_website_proposals` and stores each working database and private uploads in `website-proposals/draft-<id>/` under the data directory. Renewing a connection rotates its key and retains its owner and proposal ID. Applying it verifies the project snapshot and design version in a transaction. An older release cannot display the new overrides.
- Existing URLs, version checks, layout JSON, page history and project tables remain in use. Shared headers and footers still appear in each saved page. Keeping that representation avoids rewriting older projects or changing snapshot readers.
- The live channel retains presence, selections, version notifications and conflict handling. The refactor introduces no new collaboration protocol, database service or background daemon. Use one active application server per data directory.
- Completed downloads can be reopened after a server restart during their 30-minute window. `DATA_DIR/export-cache/jobs/downloads.sqlite` stores job status, bundle metadata and generated bytes. Private staging files can also use disk space. Keep the cache private and allow disk space for recent exports. SQLite can reuse disk space after entries expire.
- Existing media references are checked again at download time. If media changed, prepare a fresh export. Expiry denies new requests while allowing an active download to finish. A restart during preparation marks the job interrupted. Start a new export to capture the current project.
- The packaged upload helper is version 1.0.32. Use the rebuilt `selfhost-dist/client/upload-helper.zip` when upgrading the helper and retain its existing `jobs/` folder. It includes the previously missing publication page module.
- Before replacing a server release, back up the existing database and uploads using `UPDATE-SERVER.md`. Keep the prior release available for rollback. The prior release can read the same project data. It cannot resume downloads held by the new cache.

## Verification

The checks for projects and AI create current blank projects and exercise the archived legacy project where appropriate. The live collaboration test sends the same layout protocol version as the editor.

`npm test` runs 25 checks, including TypeScript, the Studio suite, 39 upload-helper tests, repeatable PDF output, static publication, project isolation, collaboration, template changes, AI proposal handling, MCP and export recovery.

For focused checks after a build, run any of the following from the project root.

```sh
node scripts/test-document-store.mjs
node scripts/test-export-restart.mjs
node scripts/test-export-bundles.mjs
node scripts/test-template-design.mjs
node scripts/test-template-designer-browser.mjs
node scripts/test-template-effects-browser.mjs
node scripts/test-preview-sync-browser.mjs
node scripts/test-source-preview-browser.mjs
```

The first two tests force a failure during shared-header propagation, exercise stale writes, compare download hashes before and after reopening the service, and hold a stream open across expiry. The full export test builds a 20-page website from a downloaded archive. It needs permission to create a temporary dependency link. The four browser scripts above use Playwright from the helper installation and headless Microsoft Edge.

The local build and all 25 checks passed on Windows with Node 24.16.0 and synthetic project data. The build still reports the existing large JavaScript chunk and PDF.js bundling warnings. The separate browser checks covered visual template editing, linked components, restoration, compact screens, preview synchronization, source overrides, scroll reveal, presence, color settings, HTML visibility, project selection, PDF editing, sponsor deletion and section links. Live Cloudflare sign-in, external AI services, GitLab and iGEM publication, and an upgrade against your production database remain unverified.
