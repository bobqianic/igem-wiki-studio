# Build and publish a website

## Practice in Studio

Open **Tutorial** beside **Website Studio** on the projects page and choose **Open practice site**. On a small screen, look for the book icon. From an existing project, choose **?** in the toolbar to open practice in a separate tab.

1. Double-click the highlighted headline on the sample homepage. Change the title and click outside it.
2. Select some text and choose *Italic*. Drag a text block a little to reposition it.
3. Choose **Insert element** and add **Text**. Choose **Annotate**, click a spot on the page, type a note and select **Add annotation**.
4. Open **Preview**, then select **Phone** in the screen size menu.

The instructions advance as you complete each task. Open **Practice** to check progress, skip a task, retry it or restart. Choose **Exit practice** to leave. Select **Resume practice** from the tutorial to continue in the same browser and account.

Each lesson has its own practice copy of Luca. Your progress, edits and notes stay in this browser. Clearing browser data removes them.

For a quick overview of the controls, choose **Take the workspace tour** or **Take the editor tour**. Use **All steps** to jump to a topic. Press **Esc** to pause.

### More lessons

Choose any of these lessons under **Tutorial → More lessons**. You can start them in any order.

- **Pages & navigation** — Create a page, rename a menu group and try the navigation in Preview.
- **Media library** — Describe a sample image with alt text, insert it and resize it on the canvas. Practice uses bundled images so you can leave your own files untouched.
- **Create an animation** — Apply an effect, set it to play on page load, change the duration and preview it.
- **Connect AI through MCP** — Set up read-only access and test the example link in a simulated client. Use only the sample URL.
- **Publish to iGEM** — Check the phone layout, enter the sample wiki address and Team ID, then simulate a merge request for team review.

The MCP and publishing simulations run locally. They never create a real key, upload a file, contact GitLab or publish a site.

## Creating editable objects with MCP

Read `get_page` for the current page and design versions. Pass those as `ifVersion` and `designVersion` to `insert_canvas_elements`. Each item needs a unique `key`, a native `kind` such as `section`, `image` or `text`, and optional `props` from `update_section`. To put an image in a section, list the section first and use its key as the image's `parent`. The tool returns a permanent ID for every object. You can select and edit each one in Studio or call `update_section` with its ID.

Studio applies this policy to new objects made with `insert_canvas_elements` or `add_section`, including inside an MCP website or template proposal. Existing pages and custom blocks keep their saved form. After importing, read the returned `editability` or call `get_editability_report` with a page slug. Omit the slug to inspect all pages accessible to the link. The report distinguishes native objects, template-managed layers and code-dependent objects. It lists affected IDs and reasons, counts vector parts, timeline tracks and locks, and flags external media and page CSS.

### Example

Replace both version numbers with the values from `get_page`. Use this request with `insert_canvas_elements` on a blank page.

```json
{
  "page": "home",
  "ifVersion": 0,
  "designVersion": 0,
  "elements": [
    {"key": "top", "kind": "header"},
    {"key": "brand", "kind": "button", "parent": "top", "props": {"linkLabel": "Our team", "linkTo": "/"}},
    {"key": "intro", "kind": "section", "props": {"name": "Introduction"}},
    {"key": "headline", "parent": "intro", "kind": "text", "props": {"title": "Our story", "headingLevel": 1}, "animation": {"preset": "rise", "trigger": "enter", "duration": 1}},
    {"key": "work", "kind": "section", "props": {"name": "Our work"}},
    {"key": "drawing", "parent": "work", "kind": "svg", "props": {"svg": "<svg viewBox='0 0 40 40'><circle cx='20' cy='20' r='12'/></svg>"}},
    {"key": "end", "kind": "footer"},
    {"key": "credit", "parent": "end", "kind": "text", "props": {"body": "Made by our team"}}
  ],
  "sidebar": {"links": [{"target": "intro", "label": "Our story"}, {"target": "work", "label": "Our work"}]}
}
```

- Inspect `get_template_structure` first on a themed site. Reuse existing header and footer controls. The `header` and `footer` kinds create page-level regions only when missing. A dedicated chapter menu of same-page section links can become a native sidebar automatically. Use `set_page_sidebar` to change the source, appearance or visibility.
- Presets include `fade`, `rise`, `slide`, `zoom`, `spin` and `pulse`. Choose a trigger of `load`, `enter`, `scroll`, `hover` or `click`. For custom keyframes use `props.track` and `props.playback`. Timed tracks accept seconds. Scroll tracks use percentages. Edit the result on Studio’s timeline or with `update_scene_objects`.
- Simple `kind: "html"` fragments become separate native layers. Supported inputs include sections, headings, paragraphs, links, media, supported video embeds, static SVGs, simple CSS and opacity or transform keyframes. The response maps the original key to generated keys in `expanded` and each key to a permanent ID in `ids`. Limit a batch to 200 resulting objects. Split full HTML documents into fragments first.
- For an isolated component that needs unsupported markup, supply `props.codeReason` or top-level `codeReason` on `add_section`. Scripted widgets and complex standalone SVG markup can keep their sandbox and appear in the report. A failed conversion leaves the page unchanged. Existing code tools still edit custom components.
- Put images in native layers. Scoped page CSS cannot load files. Widget CSS may reference local media.

### Media

New batches, `add_section` and changes to media in `update_section` automatically import supported public HTTPS media. Set `importExternal` to false to keep references external. Use `import_external_media` for standalone imports. Use `localize_page_media` with `scanOnly` to inspect existing references, then run it without that flag to import them. It handles native media and literal image, poster, source set and CSS image references in custom blocks. It skips hyperlinks, scripts and embedded players.

Each request supports up to 32 files, 25 MiB per file and 100 MiB downloaded in total. The library stores WebP copies of static SVG and AVIF files. When a new uncropped image contains a supported SVG of up to 128,000 bytes, Studio also creates individually editable vector parts. Use `kind: "svg"` for inline SVG with a viewBox. Existing matching imports are reused in the same scope. If a download fails or another editor changes the page during import, the page edit stops. Files already imported remain available in Media.

## First site

For iGEM, choose **Publish wiki**. Paste your full wiki URL. Studio detects the team and year and displays the destination. Check **Year**, enter the numeric ID from your team profile, choose any additional awards and select **Publish to iGEM**. Use the official sign-in windows on the computer running Studio. Studio remembers the destination for this account and project. It uploads the files, sends the source to a new GitLab branch and requests a merge into main. If GitLab requires review, follow the link in Studio. To always stop before merging, turn on **Create a merge request only**. See the [publishing guide](STATIC-EXPORT.md#publish-from-studio) for recovery.

To download files, go to **Your projects**, open the **⋯** menu on the project and choose **Download website files**. Choose **Prepare wiki files** for the iGEM ZIPs or **Portable website** for a standalone ZIP. Downloading leaves the live website unchanged.

1. Open **Projects** and choose **Start from scratch**, **Build with AI**, or a design under **Templates**. The AI option opens the MCP connection settings for a new site.

   The library starts with **Luca**, a 15-page wiki. It has the same controls as any other template. Studio adds it once. A rename, archive or deletion stays in effect after restart.

   Under **Templates**, choose **Create template**. Enter a name to start with Home. Use **Add page** for any additional pages. To reuse an existing design, open **Starting design** and choose a project or a saved template. Creating a template saves a separate copy without creating an extra website.

   To update a template, edit a project and choose **Manage template → Save a new version from a project**. Use **Archive** to hide a template and keep its versions. **Delete → Delete permanently** removes the selected team template and all its versions, including when it is archived. Existing websites, their history, shared media and other templates keep their data.

   MCP connections with **Workspace tools** can use `manage_team_template` to create a design with a name and optional `pageTitles`, copy an existing template with `sourceTemplateId` and `sourceRevision`, or copy the linked project with `fromLinkedProject`. After explicit confirmation, deletion requires the current template ID, revision, exact `confirmName` and `confirmArchived` status from `list_projects`.

   **Trash** lets project owners restore a project, delete it forever or empty their Trash. Permanent deletion removes the project's history, drafts, Studio releases and AI connections. Other projects, shared uploads and team templates are preserved. **Pages → Page Trash** lets you discard a saved page copy separately.

   Studio compresses large revisions and saved page copies without reducing the restore history. SQLite reuses freed space as edits arrive. Identical recent uploads in the same project can share disk space on filesystems that support hard links. Each upload retains its own URL.
2. In **Edit**, click the shared header or footer. Templates with their own design keep their original region controls. For a blank site, use **Add a section**. **Site → Sections** also inserts editable blocks into an existing page. Replace the example copy, add images from Media and check their descriptions.
3. Use **Site → Site** for the public name, brand, search summary, language, images and shared layout. In **Site → Pages**, choose a page to override visibility, address, search details or footer text. When adding a page, choose a header group or **Keep unlisted**. The first group is selected initially. Draft pages show a badge in **Pages**. The exported site omits starter buttons and shared footer links to drafts. Restoring a page from Trash also recovers its linked form, collections and footer settings. Hiding a link and excluding a page from publication are separate choices.
4. Under **Contact**, choose the page and confirmation message. Under **Collections**, choose a list page. Each item receives a detail page under `items/<item-address>/` on the hosted site and in the portable ZIP. Use **Save settings** before checking or publishing.
5. Choose **Site → Hosting → Run checks only**. Expand **Page addresses** to search long lists by title or path, including collection entries. Each copy button copies the full intended address. Review old addresses under **Redirects**. For files over 1 MiB, **Large media** opens the selected file in the library. **Website resources** lists bundled software separately. Check reachability, sample text, headings and image descriptions. Use **Edit page** to fix content. Check mobile menus, wrapping, contrast and cropping yourself. Checks inspect generated files and do not launch a browser.
6. **Create preview link** runs the checks and creates a snapshot. Anyone with its URL can open it if the host is reachable. Preview forms are disabled. Use **Publish version** to make that snapshot live. Editing continues in Studio without changing the live site. A newer saved edit requires a fresh preview. **Roll back** switches the live version and leaves the editable project intact.
7. **Activity** shows the latest 100 messages and optional page views aggregated over 30 days. The inbox holds up to 5,000 messages per project. Confirm that collecting messages and recording visits are appropriate for your site.

## The same work through MCP

Connect a project-wide link to an external MCP client. Page-scoped links cannot change site-wide settings. Use **Full access** for content and settings. Enable **Workspace tools** separately for creating other projects, publishing, managing access or reading messages. The owner's project permissions still apply. Keep connection URLs private.

| UI action | MCP tools and input |
| --- | --- |
| Create a starter | `create_starter_website` with `name`, `starter` and optional hex `accent`. Use a connection for the new project to continue editing it. |
| Inspect the site | `get_website_settings` returns sections, page IDs, layout versions, metadata, settings, role and publication status. Read-only project links can also run `check_website`. |
| Change identity | `update_site_metadata` with `ifVersion` from `metadata.version`. |
| Change pages, layout, search, form, collections or analytics | Read the current `settings`, modify only intended fields, then send the complete object to `update_website_settings` with the top-level `version` as `ifVersion`. Omission clears optional fields. |
| Insert a responsive section | `insert_website_section` with `page`, `pattern` and the page layout version as `ifVersion`. Use the returned IDs with existing section tools. Text headings support levels 1, 2 and 3. |
| Organize media | `list_media` filters by query, kind and archived status. Use a project-wide editing connection and call `update_media` with the URL and `ifVersion` to edit name, alt text, folder or archive status. Existing image captions remain unchanged. |
| Check and stage | `check_website` reports `pages` with hosted and relative paths, `entries` for collection details, `redirects` and `heavy` files classified as media or runtime. `prepare_website_release` returns the report, preview URL and build ID. |
| Publish or restore | `manage_website_release` with `operation` set to `publish`, `rollback`, `unpublish` or `remove`, the build `id`, and `ifLive` from `publication.active`. Use the empty string for the first release. |
| Assign a host | `set_website_domain` with a provisioned `domain` and the current `ifDomain`. The empty string disconnects a custom host. |
| Review activity | `website_inbox` reads messages and counts. Pass `deleteId` only when deliberately deleting one message. |
| Change access | `set_project_access` with `members`, `restricted` and `access.version` as `ifVersion`. |
| Download | `export_website` with `format` set to `portable` and `base` set to `/` or a subfolder. With Developer access, use `format` set to `igem` and `team` set to a wiki URL or a registered slug with a four-digit `year` string. Poll `get_export_job` for the destination and download links. |

On a version conflict, reread the current object and reapply the intended edits. Do not blindly retry a stale snapshot. Starter sections use the regular shared document. Site settings, identity and access each have their own version check.

## Hosting and limits

- Keep the editor behind its existing access controls. To serve public releases on a separate HTTPS host, set `STUDIO_PUBLIC_ORIGIN=https://sites.example.org` on the server. Point DNS and TLS at the reverse proxy, preserve the original Host header and forward `/_sites/` and `/_preview/` to Studio. Keep media, MCP and editor hostnames distinct. Without a public host, the default links use the local or internal Studio origin.
- For a custom hostname, configure DNS, TLS and a host-preserving proxy for the full site. Set `STUDIO_DOMAINS` to a JSON object such as `{"www.example.org":"project-uuid"}` using the actual project ID. Restart the service. The owner selects the assigned hostname in **Site → Hosting → Custom domain** or through MCP. Build again for updated canonical links. Studio does not provision DNS records or certificates.
- Back up the entire persistent data directory, including SQLite, media and `website-releases/`. Each project can keep 20 previews and releases. Remove an inactive build to free a slot. Taking a site offline leaves its preview links available until the corresponding builds are deleted.
- **Team** assigns existing workspace identities by sign-in email. Viewers can read, editors can change content, publishers can also release and read submissions, and owners can manage access and domains. New projects initially allow workspace editors. On older sites, saving the first access policy assigns ownership. This is a shared-team installation with common assets, fonts and templates. It does not provide isolated customer accounts or send invitations.
- Ordinary website paths are independent of iGEM aliases. Old pages excluded by the previous naming rules remain drafts until reviewed. Use a new public address for an old malformed slug. Internal page IDs stay stable. The project allows 50 custom pages. Settings support up to 12 collections with 100 items each, subject to a combined settings size limit of 128 KiB.
- Studio hosts one built-in contact form per site. A standalone ZIP omits the form unless you set an external HTTPS endpoint. Provide a contact link in the footer for offline copies. External services handle their own responses. Live hosted forms without an external endpoint use the Studio inbox. Custom HTML stays sandboxed.
- Hosted and portable builds use the installed renderer and saved content. Developer source overlays have their own workflow. Keep the separate [iGEM publication checks](STATIC-EXPORT.md) for the GitLab Pages size budget and required routes.

## Regression checks

Run `npm run build` and `npm test` with dependencies installed in both the project root and upload-helper. The suite includes MCP, publication, project roles and restart tests. The additional command `node scripts/test-website-builder-browser.mjs` runs a disposable local sign-in fixture in headless Microsoft Edge through Playwright. It creates a site, edits settings, publishes, follows a mobile link and submits a test form. It does not contact a live deployment. Run `node scripts/test-website-navigation-browser.mjs` to generate fresh ZIPs for all six original starters and follow the menus at 1440 and 390 pixels. Both browser scripts use Edge on Windows and Playwright Chromium elsewhere.

Run `node scripts/test-website-mcp-journey.mjs` for the additional MCP portfolio journey. Use `node scripts/test-website-media-browser.mjs` to check file metadata, conflict protection, archiving, PDF preview and the link to a specific media file in the publish report.


Run `node scripts/test-igem-publish-browser.mjs` after building to test publishing with isolated iGEM and GitLab fixtures. The test uses real export output, checks recovery after an interruption and verifies the merge and pipeline controls. Use `node scripts/test-igem-flow-browser.mjs` to check the manual downloads.
