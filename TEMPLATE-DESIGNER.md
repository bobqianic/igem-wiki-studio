# Design tools in Website Studio

Edit a project's look and layout through **Edit** on the annotation canvas or through a whole-project MCP link. Both interfaces work with the same saved design and version history. Each project has its own design. Editing a project leaves other projects and the six built-in starting templates unchanged.

## Try a change

1. Choose **Open Studio** on a project and choose **Edit**.
2. Click a heading in the preview. In **Element**, set **Apply to** to the current page, then edit **Text**. Use the page picker to compare with a second page.
3. Choose **Browse elements**, then open **Theme** and choose an accent color. Use **Blocks → Feature card** to add a block below the header. Set **Show on** to **All pages** to share it across the site.
4. Wait for **Saved** and check the affected pages at desktop, tablet and phone sizes. Manual edits save to the shared project automatically, including when Studio recovers unfinished work after reopening.
5. Open **History** and select a revision to preview it privately. Choose **Back to history** to leave without changes or **Restore version** to save that design as a new revision. You can also reset to the original template.

### Choose what changes

| Where | What to edit |
| --- | --- |
| Page editor | Click an element to edit it. Expand **Section layout** for positioning. Choose **Sidebar** for the page index, **Pages** for site navigation and **Insert element** to add content. Drag objects directly on the canvas. The panel icon hides the controls. |
| Theme | Site colors, fonts, heading and body sizes, width, spacing and sidebar. Reset the theme to use the base appearance again. |
| Element | Select a layer, search for an element or click the preview. Change text, image, link, formatting, order or visibility. Move nested elements into compatible containers in the same section. Reset an override to reveal the saved content underneath. Unlock locked sections in the page editor first. |
| Blocks | Start with a feature card, announcement, two columns or text. Add headings, text, buttons, images, dividers, stacks, columns, quotes and spacers. Place them above or below the header or footer, before or after an element, or inside a container. |
| History | Preview up to 30 previous versions. **Download** saves the design as JSON. **Import** opens a draft in another project built from the same base template. The file refers to existing images and page links. It does not bundle media or page content. |

## Compare versions and restore selected elements

Open **History** in **Properties** and choose **Compare versions**. The two revision menus let you choose any saved pair. Both previews use the same current page content and layout. History tracks the saved design, including text overrides, appearance, positioning and components. It does not reconstruct older page content, uploaded files or deleted pages.

Choose a page and screen width, then click an outlined element in either preview or select an entry in the changes list. The two columns show the left and right values. **Use left** and **Use right** stage the selected element or setting. You can choose several items from either side. A shared block affects its linked copies, while an individual override affects its placement. Select a different pair to clear your choices.

**Review restore** compares the latest saved design with the proposed result, including any required component definitions. Inspect the differences here, especially when both source revisions are historical. **Restore selected** saves the batch as one revision in Edit. **Ctrl+Z** undoes the batch. Closing the comparison makes no changes. If another editor saves a design while the comparison is open, reopen it before restoring.

**Place copy** shares the component. **Customize just this copy** overrides individual properties at one placement. Subsequent shared edits still reach the other properties. Use **Duplicate** to create an independent component. A placement shown on all pages is still one placement. Choose a single page for a page-specific copy.

The designer saves a layer of project-specific adjustments over the original content. Rules apply to matching elements only. A single page takes precedence over **All except home**, which takes precedence over **All pages**. A blank project starts with an empty structure. Add a library component or a page section to begin.

## Connect AI to the template

1. In **Annotate**, add requests on one or more pages and choose **Connect AI via MCP** and **Create private link**. The default **Full access** link lasts 24 hours and can save changes directly.
2. Choose **Copy connection URL**. Add a Streamable HTTP MCP server in a local AI app and paste the URL. An existing connection can be reused for later requests.
3. Ask your connected client to make the changes. The agent uses `get_edit_brief` to read current team pins and replies. Changes are available automatically on each read.
4. Check the saved page in Studio. **Revoke link** disconnects the client.

Existing **Legacy draft** links still require approval. Review the draft in **Annotations**, compare **Original** and **Proposed** and choose **Apply changes**. Saved proposals survive server restarts and have no inactivity timeout. Use **Continue with MCP** in the review to resume. A change to the saved project can invalidate the proposal. Keep both the link and preview URL private.

Try asking the connected assistant to make the homepage illustration move at half speed, change one color, and leave the result in Studio for review.

## Edit an animation, SVG or JavaScript widget

| Goal | How to do it |
| --- | --- |
| Animate an element | Click it on the canvas. In **Animation**, choose an effect, trigger, duration, delay and repeat setting. Use **Replay animations** to test it. Built-in presets respect reduced motion. |
| Edit a graphic | Click an SVG on the canvas, or use **Edit SVG** to find it. Open **Shapes** to adjust paths, coordinates, fill or stroke. You can also edit SVG markup or import a file. For an image pointing at a bundled SVG, choose **Edit SVG** on the selected image first. |
| Edit an existing animation | Select the animated artwork. Adjust **Speed**, or open **JavaScript** to edit the drawing program. The assembly and illustrated story animations include their original scripts. Reset the element to return to the original. |
| Add a visual | Choose **Blocks → SVG graphic** or **Add JavaScript**. Edit HTML or SVG, CSS and JavaScript in the inspector. **Preview** lets you interact with buttons. **Edit** returns to editing. |

A widget runs as a self-contained document. Its JavaScript can access the block through `root` and use browser drawing and event APIs. The frame has an opaque origin and blocks network requests through its content security policy. Use self-contained resources. Site navigation, collaboration, authentication and application code stay outside the block. The speed slider scales animation-frame timestamps and animations present at startup. Timer-based programs can implement their own controls.

## Direct MCP editing for trusted assistants

From **Annotate**, open **Connect AI via MCP** or **MCP connections** and choose **Manage access**. Choose **Full access** and **Whole project**, create a link, and add the private URL to a local client that supports Streamable HTTP. Developer links also offer design tools. Page-only links cannot edit a shared template. A remote cloud connector cannot reach the loopback demo. Keep MCP and preview links private and revoke the connection when finished.

Try this request in the connected client.

> Read the current template and preview a teal accent and a shared announcement below the header. Show me which pages would change and the private preview. Wait for my approval before applying it.

### Preview and apply with whole-project access

1. Call `get_template_structure` with `{"page":"home"}`. Read `version`, `design`, `tree` and `history`. Use `layer` to narrow the tree, or `revision` to read a saved design.
2. For a single theme change, call `update_theme` using the returned version. The following example assumes version 1.

```json
{
  "version": 1,
  "page": "home",
  "previewOnly": true,
  "theme": { "accent": "#16796F" }
}
```

3. Inspect `affected` and open `previewURL` privately. To save, call `apply_template_changes` with `{"version":1,"token":"<returned token>"}` using the same link. A preview expires after ten minutes. If the project changes before you apply, read the latest state and preview again.
4. Re-read the design after saving. To restore a previous design, call `rollback_changes` with the current `version` and a `revision` listed in history. Restoration creates a new version.

| Tool | How to use it |
| --- | --- |
| `get_template_artwork` | Read the selected element's complete markup, CSS and JavaScript using a key from `get_template_structure` marked `hasArtwork`. |
| `update_template_artwork` | Supply `version`, `scope`, `target` and the complete `artwork` object. Preserve its existing `markup`, `css` and `javascript` when only adjusting `speed` or `height`. Use `reset: true` to restore the original. |
| `update_template_animation` | Supply `version`, `target`, `scope` and `motion`. For example, use `{"preset":"rise","trigger":"view","duration":750,"delay":100,"loop":false}`. |
| `update_theme` | Patch a theme. Use `replace: true` to clear unspecified settings. Use six-digit hex colors. |
| `update_template` | Patch a single `rule` using `target` from a tree key and `scope`. Supply complete arrays to replace `rules`, `components` or `placements`. Remove entries by omitting them from a replacement array. |
| `create_component` | Supply a unique `id`, `name` and ordered `blocks` inside `component`. Use block kind `svg` or `widget` with `artwork` for graphics and scripts. Set `motion` on a block to animate it. An optional `placement` inserts it. List stack and column parents before their children. |
| `update_component` | Supply the complete replacement component with the existing ID. Keep block IDs stable so copy overrides continue to match. |
| `preview_changes` | Stage a combined edit. Omitted sections stay unchanged. A supplied `theme` or array replaces that whole section. A single `rule` merges by scope and target. |

With project-wide **Full access** or **Developer** access, update and creation tools save immediately unless you set `previewOnly: true`. All writes require the current version. For scope use `*` for matching elements on all pages, `:content` for all except home, or a page slug such as `home`. The older `get_project_template` tool still reports the base content and appearance.

## Run a fresh local copy

Extract the ZIP, open the `website-studio` folder, and use Node.js 24 and npm.

```sh
npm ci
npm ci --prefix upload-helper
npm run build
npm test
npm run preview:studio
```

Open [the workspace](http://127.0.0.1:4174/workspace) and create a project. The sample in the running demo lives outside the ZIP. If port 4174 is already occupied, set `STUDIO_PREVIEW_PORT` to a free port before launching. Stop a terminal session with Ctrl+C. Restart from this folder to keep using data in `work/local-preview-data/`.

The preview uses a local test identity and listens on loopback. Keep it private. For an authenticated deployment use the existing self-host instructions and `npm start`. See `ARCHITECTURE.md` in the ZIP for deployment notes and tests.

## Scope and verification

Template overrides cover structured layout, styling, content, linked components, SVGs and self-contained scripts. Custom scripts run in isolated blocks. The editor does not grant those scripts unrestricted control of the host page or server. The template designer is for active template projects. Legacy archived content keeps its original editing path.

The Windows checks included a release build, all 25 workspace checks, browser editing and restoration, local MCP proposals, link revocation, SVG shape edits, custom script interaction and a 20-page static export. Hosted sign-in, external AI providers and live publication were outside this local test.
