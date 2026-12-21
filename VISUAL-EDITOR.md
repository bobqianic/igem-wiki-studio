# Studio layout reference

## Find and edit an object

Click an object on the canvas or open **Properties → On this page**. Choose a section thumbnail to see its contents. The search button also finds objects inside nested groups. Use the path above the object name to go back to a parent or the page overview.

For images, pick **Media library** or **Upload new** to replace the file. Expand **Use a URL** for a hosted image. For precise placement, use the **Size and position** button in the floating toolbar. **Site styles** in the page overview controls the theme.

## Edit a Luca page

Click a block to select it. Drag the block to move it, or use the handles on its frame to resize it. On a touch screen, tap once to select the block before dragging. Choose **Parent** to work with the surrounding section. Use **Reset position and size** to return to the template layout.

Double-click a heading, paragraph, menu label, caption or accordion entry to edit the words in place. Open a dropdown or accordion first to reach the hidden text. A heading and paragraph in one text block have separate text fields and move together. Each embedded HTML graphic has one frame.

Sponsor logos stay still in Edit. Switch to **Preview** to check their scrolling animation. Desktop and phone positions are separate. When text wraps, the block can grow taller to keep its contents visible.

## Link an object, group or button

Select an object and click the chain icon in the floating toolbar or press **Ctrl+K**. You can also open **Properties → Link** or **Button link**. Choose **Page** to open the top of a page, **Section** to jump to a heading or section, or **URL** to enter a custom address. Press Enter to apply a typed URL.

To link several objects together, Shift-click them, press **Ctrl+G**, then choose **Group link**. Each member opens the group destination. Removing that link or ungrouping restores individual links. Inside a linked container, separate buttons, links and media controls still work. **Advanced settings → Add a link button** adds a separate call to action.

**Section** starts on the current page for a new link. If the button already links to a page in the site, that page stays selected. Pick a different page if needed, then search **Jump to section** by name. Choosing the section applies the link. **Cancel** keeps the previous destination. **Show on canvas** reveals a same-page target while you edit. Use **Preview** to follow a link as a visitor would.

To move around while editing without creating a link, clear the selection and choose a section under **Properties → On this page**. The search button also finds nested objects.

MCP clients can use the destination page's `get_page` response. Copy the desired `linkTargets[].href` into `objectLink` for a whole object or `linkTo` for a button in `update_section`. A section's address stays the same when its title changes. For a group, call `arrange_objects` with operation `link_group`, a member key in `targets`, the current design version and `href`. Use an empty string to remove the group link.

## Animate on the canvas

1. Select a canvas object or section in Edit. Choose **Animate on canvas** in Properties. To start from the miniature preview, open **Animation timeline**, scrub it and choose **Edit on canvas**.
2. Choose **Page load**, **Scroll**, **Click** or **Hover** under **Start animation**. On a phone, use the clock button. Choose a point on the ruler. New tracks start at the end so you can set the final pose first.
3. Drag the object to move it, drag a corner to resize proportionally, or use the round handle to rotate. Hold Alt to scale around the center or Shift to rotate in 15° increments.
4. Release to record the pose. A diamond marks the keyframe. Dragging again at the same point updates that key. Click a diamond or use the previous and next buttons to return to a key. Press Escape during a drag to cancel it.
5. Press Play to check the motion. Use Ctrl/⌘ Z to undo a gesture. **Done** returns to layout editing. Timed objects stay still while you edit. In **Preview**, test the actual triggers. Scrubbing alone makes no saved changes.

Your first drag records a baseline and a changed pose. Further edits use the displayed screen's track, including any motion inherited from a wider screen. The first edit to an inherited track makes a copy for that screen. Each track supports 2–80 keyframes. Use the diamond button to add a key at the current pose or the bin to remove a key. To remove the entire animation, open **Animation timeline** in Properties.

### Move, trim and sequence tracks

Each animated object has a colored bar above its keyframes. Drag the middle to move the whole track. Drag a handle inward to trim the start or end. Drag it back or choose **Restore trimmed keys** to recover the original motion. Trimming keeps the original speed and easing. Shift-drag a handle to stretch or compress the animation instead. Edges snap to other tracks within six pixels. Hold Alt for fine adjustments without snapping. With a handle or bar focused, use the left and right arrows for small adjustments.

The **Start** field moves the track. **End** sets its out point. Outside that range, the object holds its first or last visible pose. Looping repeats the trimmed range after the initial delay. The same timing applies across screen sizes. In follow-scroll mode, the entire track must fit between 0% and 100%. Shorten a full-width bar before moving it.

Choose **Sequence** with at least two unlocked animated rows. Pick the tracks, use the arrows to order them and set a gap. Review the start and end times, then choose **Apply sequence**. Page load sequences start at zero and play once, replacing individual triggers and looping. If the tracks belong to the same scroll scene, **Shared scroll** can sequence them by scroll progress instead. Ctrl/⌘ Z undoes the sequence in one step. To overlap animations, drag a track earlier after sequencing.

For MCP, set `playback.start` in seconds from the object's trigger, or in percentage points for follow-scroll. `trimIn` and `trimOut` select a portion of the source from 0 to 100. For example, `{"trigger":"load","duration":4,"start":2,"trimIn":25,"trimOut":75}` plays the middle two seconds of the motion from 2s through 4s. A following track can start at 4s. Submit the affected objects together using `update_scene_objects`. The original local key times stay unchanged.

### Animate several objects together

Select several objects before opening **Animate on canvas**, click another object on the canvas, or choose **+ Object** to search the page. Each object has a row. Click its name to change which object has handles. Scrub the ruler or press Play to preview the rows together.

**Timed tracks** use seconds. Set **Duration** from 0.1 to 600 seconds for one pass. Changing the duration stretches the existing keyframes proportionally. The ruler covers the latest end time and leaves room to restore trimmed motion. **Apply playback to all tracks** copies the trigger, start, duration, trim and playback options to every row as one undoable change. Timeline playback simulates all triggers at zero and respects each track's start delay. Use the website preview to test clicks, hover and scrolling.

| Start animation | Website behavior |
| --- | --- |
| Page load | Plays automatically when the page starts. |
| Scroll → On entry | Starts once when the object enters the viewport, then runs in seconds. |
| Scroll → Follow scroll | Tracks the visitor's scroll position. Existing animations use this setting. |
| Click | Starts or replays on click, tap or keyboard activation. A second click stops a looping track. |
| Hover | Plays on pointer entry or keyboard focus and resets when the pointer or focus leaves. |

**Reverse** starts at the last pose. **Loop** repeats a timed animation. Enable **Ping-pong** with Loop to alternate direction. The site respects the visitor's reduced-motion preference.

When all tracks follow scroll, the ruler runs from 0% to 100%. A mixed timeline scales scroll tracks to the ruler for editing. Objects in the same scroll scene already share timing on the website. For independent objects inside a section, choose **Sync section timing** to use the section’s scroll progress for all its children. On a phone, this command is under **+ Object**. Adding a row alone leaves the website’s scroll behavior unchanged.

- Drag a diamond sideways to retime it. Hold Alt for finer timing. Shift-click diamonds to select several across rows, then drag any selected diamond. The keys keep their spacing and stop at neighboring keys or the ends of the timeline.
- Copy with Ctrl/⌘ C, click the destination row at the desired time or percentage and paste with Ctrl/⌘ V. The toolbar also has Copy and Paste buttons. Keys from one object go to the destination object. A selection spanning multiple rows stays on those rows, with its earliest key placed at the playhead. A paste replaces a key at the same time. Undo reverses the whole operation.
- Click a diamond or the interval after it to adjust **Easing**. The panel shows the start and end positions. Choose **Linear**, **Ease in**, **Ease out**, **Ease both**, **Hold** or **Custom**. Drag the graph handles or use the arrow keys on a focused handle. Hold keeps the starting pose until the next key. On a phone, tap the curve icon in the timeline.

MCP can update multiple tracks in one version-checked `update_scene_objects` call. Send a full track for each revised object. Set `playback` alongside `track`, for example `{"trigger":"load","duration":4,"loop":true,"reverse":false,"alternate":true}`. Valid triggers are `load`, `enter`, `click`, `hover` and `scroll`. Scroll follows progress and does not loop. With `update_scene_objects`, a timed key accepts `seconds` instead of `at`. For example, `{"seconds":1.5,"rotate":90}` on a four-second track is saved as `{"at":37.5,"rotate":90}`. Readback always uses normalized positions. Use normalized keys when inserting new objects. An optional `easing` on the starting key accepts `linear`, `ease-in`, `ease-out`, `ease-in-out`, `hold` or a cubic Bézier array `[x1, y1, x2, y2]` with each coordinate from 0 to 1. Existing keys without easing use linear timing.

## Responsive layout and motion

- Open **Screen sizes**. Choose a device and then a corner to anchor the object. Offsets and width are percentages of the container. Height and width limits use pixels. Aspect ratio is width divided by height. Use **Inherit** to follow the next wider screen or **Use page layout** to clear constraints on this screen. Desktop is wider than 1000 px, tablet is 761–1000 px, and phone is up to 760 px.
- Open **Animation timeline** and pick **Fade in**, **Rise**, **Zoom in**, **Turn** or **Custom**. Play the miniature preview or drag the slider. Choose a keyframe to edit position, zoom, rotation, opacity and layer order. Position changes use the object's own size. Each device override replaces that device's full track.
- On a section, turn on **Animate together** to give its objects a shared timeline. A pinned section with a scroll length of 1 stays in place for one screen of scrolling. MCP stores that length as 100. Without a shared scene, each animation follows the object's passage through the viewport. Visitors who prefer reduced motion see a static layout.
- Open **Preview → Check layout** to scrub a shared scene or review items flagged at the current screen width. **All layers** includes hidden items and exact coordinates. Choose a result to scroll to its layer.

## SVG paths and groups

Select a shape or a custom HTML block and open **SVG paths & groups**. Import a standalone SVG or start a new drawing. Click a shape in the drawing preview or choose a named part. Edit its geometry, paint, transform, visibility and group, or add a new part. The original shape or markup is retained for restoration. Group removal moves children up a level.

Supported SVGs have a numeric viewBox and up to 300 paths, groups, rectangles, circles, ellipses, lines, polygons, polylines and text nodes. Use the original code editor for complex SVGs with filters, gradients, clipping or scripts. Raster illustrations are individually replaceable image layers.

## MCP equivalents

Read `get_page` for object IDs and the current page and design versions. Pass both to `update_scene_objects` as `ifVersion` and `designVersion`. The tool applies the updates as one edit. A stale version or an invalid object rejects the batch. `insert_canvas_elements` and `update_section` also accept `scene`, `constraints`, `track` and `vector`.

For example, one entry of the updates array can set an image's responsive pins and scroll animation.

```json
{
  "id": "replace-with-image-id",
  "constraints": {
    "desktop": { "right": 6, "top": 20, "width": 38 },
    "mobile": { "left": 5, "top": 46, "width": 90 }
  },
  "track": { "desktop": [{ "at": 0, "x": 15 }, { "at": 50 }, { "at": 100, "rotate": 20 }] }
}
```

Use `importSvg: true` to convert a static SVG already on an HTML block, or supply `svg` to import markup. Read back `vector.parts` and use `partId` with `partChanges` to update a single part.

Use `start_visual_check` with the page slug and open its private URL in a browser. Use `get_visual_report` with the returned ticket for document coordinates in CSS pixels. Results reflect the most recent viewport. Pass `ids` or `problemsOnly` to limit the response. The check expires after 15 minutes or when the page or design changes.

**Check layout → Compare screenshots** accepts pasted or chosen images. Alt+V hides and restores the check panel for screenshots. Comparisons stay local unless you choose **Share with MCP** in a private check. The same connection can then retrieve the last shared JPEG with `image: true`. A shared image remains a snapshot even if the user scrolls or resizes after sharing. The server does not launch a browser.

Start with the [Studio guide](AI-BRIEFS.md) for the current toolbar, Layers and the MCP workflow. The controls below include the standalone layout view used for source overrides.

**Website loading animation:** In the editor, open **Pages → Loading animation**. Enable it, select a preset or custom CSS animation, upload a logo/animated image, and set the message, colours and timing. **Once per session** is the default frequency (one browser tab, across page navigation and reloads); **First visit only** remembers the browser, while **Every page visit** replays on navigation. The feature is disabled for existing projects until enabled. **Preview animation** replays unsaved settings without using up a visitor session. **Save animation** applies project-wide; Cancel discards changes. Save drafts before installing and refresh editor tabs afterwards. Prepare a fresh export to include it in the published wiki. Animation images are collected with the other static media.

The screen dismisses when the initial page is ready and the minimum display time has elapsed, with an independent maximum wait (up to ten seconds). Visitors can always skip or press Escape. Reduced-motion preferences bypass it. Custom CSS runs inside an isolated frame and can target `.loader-content`, `.loader-mark`, `.loader-symbol` and `.loader-label`, with custom `@keyframes`. Use the image field for assets; CSS resource URLs/imports are not supported. No scripts or extra dependencies are required on the website.

**Custom HTML interaction:** Select an HTML block (including a logo) and use **Interact with HTML** in the canvas toolbar. **Done interacting** returns to moving/resizing. Selecting another layer exits interaction mode. These controls stay outside the page artwork.

In Studio, choose **Edit → Layout** to arrange sections. Click **Layers** for a searchable list or **Properties** to edit your selection. Use the screen menu to compare desktop, tablet and phone widths.

**Find a layer:** Search by name/title or filter by element type above Layers. Matching layers keep their parent rows visible. Clear filters to restore the whole tree. The breadcrumb above the canvas shows the selection's parents; click a parent to select it.

**Long text:** Select native text, then choose **On canvas** in the formatting toolbar to edit in place. Use **Expand editor** for a larger dialog, and expand that dialog to use most of the window. Save text applies one undoable change; Escape/Cancel discards the draft, and Ctrl/⌘+Enter saves.

**Preview your current section:** Preview starts at the selected layer, or the section nearest the visible top when nothing is selected. It labels saved content **All changes saved** and drafts **Includes unsaved edits**. Back to editor retains your workspace and selection.

**Sponsor lists:** Home and Our sponsors are independent. Edit each page's own logo layers; changing or deleting a homepage sponsor section no longer replaces the Sponsors page's content. Select the section in Layers and choose **Delete section** to remove it, including its logos. If a child layer is locked, the editor names it so you can unlock it before deleting. **Undo** restores the section during the editing session. Deleted template sections stay removed after saving and reopening; the eye icon still hides a section without deleting it.

**Website tab icon:** Projects use a compact reGELerate logo in the browser tab. A custom logo saved in **Header & logo** also becomes the tab icon. Three-ZIP exports include the icon in the media upload list and use its hosted URL in the published pages; re-export with the updated server and upload helper 1.0.19 or later.

**Rename a project:** Open **All projects & templates → ⋯ → Rename project**, or use **Rename project** beneath the editor's project selector. Enter a name and choose **Save name**. The new name is saved for the team; pages, images, website branding and URLs are preserved. Projects are grouped under their currently applied template, including after a template change or rollback.

**Header menu:** Pages shows the header menu: Home, the menu groups in order, and **Not in menu**. Drag pages between groups, or right-click a page to move it, reorder it or remove it from the menu. Add, rename (double-click the name), reorder and delete groups. The header and the "GROUP / PAGE" heading label update everywhere immediately. The left sidebar lists sections within the current page; use the header to navigate between pages. New pages start in **Not in menu** and use the same layout as template pages: heading, sidebar, and a content column where **Add section** places new sections.

Choose **Connect AI via MCP** in Annotate once. Project-wide connections automatically receive saved team annotations and replies on their next read. Choose **MCP connections** to manage links. You can also select **Manage access** to manage existing links and scope.

**Selecting several items:** Shift-, Ctrl- or ⌘-click elements on the canvas to style them together with the quick-style dock (it shows "N selected"). In Layers, Ctrl/⌘-click toggles a layer and Shift-click selects a range. Drag on empty canvas space to box-select sections, press Ctrl/⌘+A to select all sections and Esc to clear. Delete removes or hides everything selected; one Undo restores it.

**Collapsible sections:** Insert → **Collapsible** adds a list of sections readers can open and close, several at once, without the page jumping. Edit titles and text in Design → **Sections**, tick **Open when the page loads** for any that should start open, and use the arrows to reorder. Keyboard and screen-reader users can use them as normal.

**Right-click menus:** Right-click a layer in Layers (or a section on the canvas) to add a section or subsection below it, hide, lock, duplicate or delete it. Right-click empty space for page actions, including **Delete this page…** on pages your team created. Right-click a page in Pages to open or delete it.

**Let the AI see its work:** Ask the AI to use `get_preview_url` and open it in its browser tool to take a screenshot. This works in AIs that have a browser (for example Claude Code with a Playwright or Chrome tool, or ChatGPT agent mode). The preview shows the saved page as visitors see it.

**Several AIs at once:** Multiple AI links (and people) can edit together. Each change is saved as one checked step, so edits to different sections or properties all land. Lock a layer in Studio to keep every AI away from it.

**Subsections and page management:** Right-click a section for **Add section below** or **Add subsection below**. Subsections use an H3 heading and appear indented in the page index; change it in Design → Content → Heading level. In Pages, click **New page** to add one. To delete any page except Home, right-click it or click its bin icon. Restore saved pages from **Page Trash** at the bottom of Pages. The editor keeps the saved content and removes structured links on deletion. See the [recovery guide](RELIABILITY.md).

**Add a section and index it:** In Layers, click **Add section**. It inserts a heading + text section directly after the selected layer (or at the end of the page) and lists it in the page indexes automatically. Rename the heading in Design → Content, then **Save layout**. To change the marker text, open Design → **Page index** and choose **Custom label**; choose **Hide from index** to leave a section out. Frames have no heading of their own, so give them a Custom label to index them. **Page settings → Page index** lists every entry in order; click one to select that section.

**Design tab:** The inspector shows only what fits the selected element. A short note at the top names the element type, and its main group (Content, Media or Button link) opens first. Page index, Layout, Spacing, Appearance and Typography stay collapsed until you need them.

### Sidebar and canvas chapter menus

Open **Sidebar**. If Studio finds a dedicated canvas menu, choose **Customize sidebar** to keep its chapter names and destinations. **Restore original menu** brings back its canvas buttons and styling. **Hide menu** hides the whole navigation. The original objects stay saved.

Use **Links from** to follow the menu, page headings, named page sections or only links you add. Expand an entry to change its label, hover preview and position. Choose **This page** for a local style or **Site default** for a shared style. Under **Customize style**, use **Floating** to keep a full-width page at its original width or **Side column** to reserve space. A floating list folds after a jump.

For MCP, read `get_page.pageIndex.menus` and `sectionLinks`. Call `set_page_sidebar` with the latest `ifVersion`, `enabled`, and optionally `navigationId`, `source` (`menu`, `sections`, `headings`, or `manual`), `items` and `order`. Use `appearance.placement` of `overlay` or `column` with a card or minimal preset. To restore the original menu send `enabled: false` and `navigationId: null`. To create a detectable menu, use a top-level navigation section containing two or more buttons with unique same-page section anchors. Mixed destinations, header dropdowns and menus embedded in custom HTML stay independent.

**Faster preview:** Reopening Preview reuses the current frame and viewport. Changes to your draft still refresh the preview; unchanged collaboration polls do not rebuild the canvas. Website page navigation keeps the current project loaded and supports browser Back/Forward.

**Delete a project:** Open **All projects & templates**, then click **Delete** on the project row. Confirm its name in the dialog. If this is the main website, select a replacement when other projects exist. **Trash → Restore** recovers the project; saved content and shared uploads are retained. Deletion affects the whole team, and old editor tabs cannot save into a deleted project. The last project can be deleted too: the main URL then shows the selector.

**External links:** Select a link, button or linked logo inside an imported template. In Design, enter its destination in **Selected link URL**, click **Set link**, then **Save layout**. For a new button or section, use **Link destination** and optionally set its button label. Enter a full `https://` or `http://` URL, `mailto:team@example.org`, `tel:+442012345678`, or choose an existing website page. Internal page fragments and `#fragment` are also supported. Preview follows the saved or draft link, and static export preserves external URLs. Imported link overrides apply to the page being edited.

Start at `/workspace`: open your saved project under **Your projects**. Updates preserve it; you do not need to create another copy. Template cards also offer existing projects first. To intentionally create a new project, select a template or Blank canvas, expand **Create a separate project**, and use a distinct name. Both imported templates contain 20 pages; Blank canvas has one empty Home page. Use Pages to create more. The shared default project is shown at the main website URL.

Double-click imported text to edit it in a readable dialog at any canvas zoom, or use the floating **Edit text** button. Right-click text for **Edit text**, **Edit link** (when linked), CSS and layer actions. **Ctrl/Command + Enter** saves; Cancel or Close discards the text draft. Custom text and button labels also open this dialog, then remain in the layout draft until **Save layout**. Select individual elements for quick typography/color styling, use layers for section layout, and insert additional text, buttons or media. The imported Header and Footer are canvas layers. The header and footer are shared by every page: their text, settings, elements inside them and styles applied to them update everywhere when saved. Other section layout and CSS edits are per page. If pages drifted apart earlier, right-click the header or footer layer and choose **Use this header & footer on every page**. Imported scientific SVG illustrations are preserved as artwork, rather than individual diagram objects. Return via All projects & templates; unsaved edits use the Save/Discard dialog.

The previous Prion starter is retired from the editor. Its saved projects are retained under Archived previous work as downloadable snapshots.


Open **Pages** to manage the workspace. The **Project** picker switches between independent projects; the plus icon creates a project with the iGEM starter pages. **Display at main URL** chooses the one shared, saved project shown at the website’s main URL. All authorized teammates can work in these projects. Switching projects prompts Save/Discard when necessary, and each browser tab stays bound to its chosen project. Project URLs can be bookmarked. Export always uses the currently selected project.

**Header & logo** lives in Pages and applies to every page of that project. The Design inspector has compact collapsible sections; expand Typography, Media or page links when needed. Insert menus open beneath their control and stay within the viewport.

Choose **Preview** to use the website and test links. Use **Edit** or **Annotate** to return to work.


**Latest update:** Click a heading, paragraph, image or other element to select it. A floating dock appears beneath the selection at a readable size independent of canvas zoom. Text controls include font family, exact font size, bold, italic, colour and alignment. Images offer fill, corner radius and fit; containers offer fill, corner radius and padding. The arrow selects the containing section.

The dock follows scroll, zoom and panel resizing. It moves above the selection when there is insufficient room below, stays inside the visible canvas, and hides when the selection is offscreen. Click empty canvas space or press Escape to clear selection. Shift-click still selects multiple sections for the inspector. Locked layers disable quick style controls. Double-click text to edit its content; the dock hides while a text edit, drag or context menu is active.

Desktop dock changes apply to **All sizes**. In Tablet view, changes apply at widths up to 1000 px; in Mobile view, at widths up to 760 px. The dock shows the active scope. A later desktop change preserves existing tablet/mobile overrides. Quick styles use page-scoped CSS, work with Undo/Redo and are shared with **Save layout**. They are included in the static iGEM export. Their explicit values override ordinary inline inspector styles; the dock reads the actual displayed value. Fix invalid manual CSS in Advanced CSS before applying quick styles.

Studio stays full-screen with resizable Layers, canvas and inspector panels. Drag their dividers to adjust the workspace. Widths are saved in your browser. Enter a custom canvas width or zoom and press Enter. **Fit** follows the available space.

Choose **Appearance** in the workspace or the palette icon in the editor toolbar. Select **Light**, **Dark** or **System** to follow your device. Pick an accent from the swatches, open the color picker or enter a hex code. **Reset** restores light mode with a blue accent. Studio remembers these preferences for your account in this browser. They apply across your projects and leave the website, other collaborators’ views and exports unchanged.

Choose **Pages** on the left to search the wiki or click **New page**. Give it a title and a unique lowercase address. The server creates a saved page with a starter text section; add content and media through the usual layer controls. Up to 50 custom pages can be added alongside the 30 core pages. Custom pages have real URLs, appear in team navigation, and travel with snapshots and static export. They are shared with other authenticated team members.

Select a section and open **Design → Connect to a page**. Choose a destination and button label, then save. This adds a visible link button to that section. Use **Preview** to follow it. Static export rewrites these links for the registered iGEM team path.

Save or discard pending edits before switching pages.

Right-click an element to access **More → CSS** or **Properties**. To request an AI change, switch to **Annotate**, add a Team pin and ask your connected agent to read the feedback.

After installing the updated server release, sign in and choose **Edit this page**. You can also open a page with `?studio=1` to enter Studio immediately, for example `https://studio.example.org/?studio=1`.

The left panel contains section layers. Select one to see its properties on the right. Shift-click to select several. Drag a layer grip to reorder it; the same grip appears above a selected section on the canvas. Eye and lock buttons control visibility and editing. Hidden sections remain available in Studio and are excluded from the published page.

Select Desktop, Tablet, or Mobile above the canvas. Drag the blue handle on the right edge of a selected section to change its width in whole columns, or enter a column count in the inspector. Desktop uses the main column width; tablet inherits it until overridden, and mobile defaults to 12 columns. Tablet overrides apply at widths up to 1000 px; mobile overrides apply up to 760 px. The published page uses the same rules. Clear an optional column override to restore its default.

The inspector provides spacing, minimum height, fill, text and border colours, border width, corner radius, opacity, shadow, alignment, font family, body and heading sizes, font weight, line height and letter spacing. Blank optional numeric values use the original design. Colour controls in the dock and inspector open a hex popover with a palette and editable #RRGGBB code. Three-digit shorthand such as #FFF is accepted; press Enter or the checkmark, or leave the field, to apply a valid colour. Invalid codes are rejected. The reset arrow restores a default colour. Multi-selection applies changes to every selected unlocked layer.

In **Edit**, choose **Insert element** from **Properties** or **Layers**. Drag an element onto the canvas. The green outline and name identify the destination. Release when the dashed box is where you want it. Press Escape or release outside the canvas to cancel. Pausing near an edge scrolls the canvas.

A drop chooses the container under the pointer. You can drop into a frame, a section, a text layer or the body of an open collapsible subsection. Other elements in that container keep their layout. Use **Size & position** to fine-tune the new object's coordinates. Horizontal position and width are percentages of the container. Vertical position and height are in pixels.

You can drop files from your computer directly onto the canvas in either mode. The same outline and placement box show where they will land. Multiple files are staggered in the same container. Use **Ctrl+Z** once to undo the whole drop. Supported formats include PNG, JPG, WebP, GIF, MP4, WebM, MP3, WAV, OGG, PDF and GLB.

To paste a screenshot or copied image, point to the destination and press **Ctrl+V** (Mac **⌘V**). The image goes at the last canvas pointer position, or in the center of the view if you have not pointed at the canvas yet. While editing text, paste stays in the text field.

### Edit a picture on the canvas

Choose **Edit**, select a picture and drag its corner handles. The closed lock keeps the current proportions when you drag or enter a width or height. Click the lock to size the frame independently.

Double-click an image or click **Crop**. Drag the black handles to adjust the crop. Drag inside the selection or use the arrow keys to move it. **Done** applies the change, **Esc** cancels it and **Reset** followed by **Done** restores the full image. The selection fits inside the existing frame. Cropping is visual only. The original is still available in the published files.

Drag one replacement picture onto an editable image. Wait for the purple **Replace image** highlight and release. The image keeps its frame, crop, links and description. Check the description if the subject has changed. To add a separate image at that location, hold Alt while dropping. Pasting and dropping multiple files always insert new objects. Studio saves your edits to the shared project automatically. For the site header and footer use their dedicated image controls.

### Insert using the menu

For click insertion, choose **On page** to add a separate object or **In section** to add it to the selected container. For a collapsible, choose the subsection first. The new element stays selected and its controls open automatically. A **Frame** is a container for freely positioned objects. **Add section** creates a titled text section.

Select a page object to edit its content, size, appearance and spacing. Expand **Advanced settings** for layer order, hierarchy and template overrides. For a template element, use **Advanced settings → Section layout** to change the containing section.

**Insert element** supports images, video, audio, PDFs, self-contained GLB models and supported video embeds. Choose a file or enter an HTTPS URL under Media. Browsers with named file filters show the selected media category first, followed by the other supported types. The standard file input filters by the current element type. MP4, WebM and GLB use the direct media hostname without a fixed application size cap; other formats retain a 25 MiB cap. Existing signed direct uploads and Cloudflare Access protection remain in place. Supply alt text, captions and transcripts where appropriate.

Double-click existing text on the canvas to open its Save/Cancel controls. New text sections have heading and body inputs in the inspector. Text is saved separately from layout.

**Live collaboration:** The top bar shows everyone editing the project, on any page (people on other pages appear faded). Click a person's chip, or **N editing** for the full list with each person's page, to jump to their page and scroll to what they have selected. On the same page, a teammate's selected element has a coloured outline with their name and a matching initial beside that layer in Layers. Layout edits sync automatically: about half a second after you stop typing or dragging, the change is saved and pushed to teammates at once (the top bar reads Syncing… then Live · all changes saved). **Save now** forces an immediate save. Changes to different properties merge automatically. If two people change the same property at the same moment, Studio keeps your value and asks whether to discard it or keep it. Text in the Edit text dialog and header settings is shared when you save that dialog. This is live sync of saved changes, not character-by-character co-typing. If the live connection drops, Studio falls back to checking every 2.5 seconds and reconnects automatically.

Undo and redo keep up to 50 layout steps in the current editing session. Typing into one property or dragging a resize handle groups changes into one step. Teammates' live changes are folded into your history, so Undo reverts only your own edits and never removes their work. Edits that are still syncing are not durable across a browser crash.

| Shortcut | Action |
| --- | --- |
| Ctrl/⌘ Z | Undo layout |
| Ctrl/⌘ Shift Z or Ctrl/⌘ Y | Redo layout |
| Ctrl/⌘ D | Duplicate selected custom sections |
| Delete | Delete selected layers or the selected canvas element |
| Alt ↑ / ↓ | Reorder selected layers |
| Left / Right on the resize handle | Change width by one column |
| Escape | Clear selection |
| Ctrl/⌘ S outside a text input | Save layout |

This release edits responsive **section layers**. Existing template sections keep their internal structure and shared text references; they can be reordered, resized, styled, hidden and restored, but cannot be independently duplicated. It does not include arbitrary nested frames, vector drawing, or Figma file import. Add custom sections when independent copies are needed. Use a desktop browser for the three-panel workspace; the canvas can preview narrower screens.

To publish to iGEM, save your changes and choose **Publish wiki** in Studio. For a manual download, use **Projects → ⋯ → Download website files**. See [the publishing guide](STATIC-EXPORT.md). The compiler renders the saved styles and responsive widths into static pages, with no login or editor runtime in the publication. Review the generated iGEM preflight report before uploading.

The production build, Studio state/merge tests, server authentication and media checks, custom-page creation and restoration, save/discard gating, and 30/32-route static-export checks pass locally. Browser interaction testing and installation on your Ubuntu server have not been performed for this release.

Design reference: [Figma / FigJam contextual text controls](https://help.figma.com/hc/en-us/articles/1500004291281-Create-text-and-links-in-FigJam). The new controls use that selection-first pattern with responsive webpage styling.

Colour fixes: editor fields and menus have explicit light-theme text colours. Text wrappers inherit the chosen heading/paragraph colour, so a section-level colour no longer masks it. The dock swatch shows the actual selected colour.

The font control opens a searchable menu. Use the arrow keys and Enter to select a font or Escape to close the menu.

## Page styles and large media

Use **Properties** for page layout and site styles. Saved page CSS continues to apply. To inspect page changes, open **History** under **More tools**, expand **Changes this session** and choose **Download diff**.

See [Static export](STATIC-EXPORT.md) for large media exports and the `--media-dir` option.

The plus menu contains Attach images and the individual suggestions without a “Start with an idea” heading. If your Cloudflare Access session expires, upload authorization asks you to sign in again. Direct media uploads continue using the configured media hostname.


The unsaved-page dialog shows the destination and offers **Save changes**, **Discard changes**, and **Keep editing**. Keep editing cancels navigation and keeps your draft. Escape or clicking outside also returns to the editor; navigation remains blocked if a save fails.

Private media responses now permit automatic browser caching for the remaining lifetime of their signed link (up to ten minutes). Repeat visits reuse the same per-user signed URL while it has more than a minute remaining. The browser may reuse downloaded bytes for videos, models and other media without fetching them again. This is browser-managed caching, not an offline download feature: browser storage limits, range-request behavior and eviction determine actual reuse. The authenticated editor redirect remains uncached. Fresh uploads have unique URLs, so replacements do not reuse old media.


## Header, frames and nested objects

Choose **Header & logo** in Pages, or click the header preview above the canvas. Upload a PNG/JPEG/WebP logo, change the site name, logo/name sizes, header height, colours and navigation visibility. **Save header** shares the settings across every page in the selected project. Header drafts participate in the existing unsaved-changes dialog and header saves use version conflict checks. Logos are included in snapshot/static export.

Choose **Section / frame** in Insert to create a free-placement container. Select that section and leave **Insert inside section** checked, then add **Text**, **Image**, **Button**, or another media element. Existing template sections can also contain new child layers; their original built-in content remains intact. Child layers appear indented and can be collapsed with their section. To move an object between sections, select it and change **Containing section**; choose Page (top level) to return it to the page flow.

A section's **Children layout** switches between **Free placement** and **Responsive flow**. In free placement, drag text/images directly or use the object's grip, and drag the resize handle to change width/height. X and width are percentages of the container, Y and height are pixels. The inspector also provides exact X/Y/width/height controls. Mobile previews and published mobile pages stack free-placement children in layer order for readability. Flow sections use the existing responsive column system. This retains responsive website behavior rather than making the whole site a fixed slide.

Buttons have a label, a destination chosen from the site's pages, and fill/text/font/corner styling. They work in static export. Section duplication copies its descendants and remaps parent IDs; deleting a custom section removes its descendants. Hiding a section hides its children in publication; locking a section prevents child edits. Layers can nest up to five ancestor levels, with the existing 100-layer page cap. Existing saved flat layouts remain compatible.


## Header controls and smaller editor fixes

The separate **Edit page & site text** field browser is removed. Select text directly in the canvas to edit it. The save/discard dialog now has just Save changes and Discard changes, with a top-right **×** to dismiss it and keep editing. Closing never saves or discards the draft; closing is disabled during a save.

In **Pages → Header & logo**, customize the site name, name/logo visibility, logo description and destination, font family and sizes, alignment, padding, height, colours and bottom border. Navigation supports editable labels, page destinations, menu groups, ordering, visibility, adding and removing links. A blank menu group creates a top-level link. Links are restricted to pages in this project. Default navigation restores the generated page menus. Save header stays visible at the top while you scroll. Click the header navigation on the canvas to jump to these controls. Header links also work in Preview and are rewritten for the static export path.

Logo selection now uses Choose logo or Replace logo with a thumbnail, rather than the browser's native file-input text. Layer hide/lock buttons use the editor's blue/neutral state colours. The contents-sidebar switch has an explicitly sized track and thumb, with reduced-motion support.


### Compact context menu and deletion

Right-click a selected element to see its available actions. In the layout editor, **More** includes properties and layer controls. Delete or the Delete key removes the selected nested element from the visible page; it does not delete its containing section. Undo restores it. Save layout persists the deletion. Imported elements use a scoped CSS display rule so the original template is retained and the change travels with preview/static export. Use **Delete entire section** on the canvas, or **Delete section** in Layers, to remove the containing section and its children. Deleted template sections disappear from Layers and stay removed after saving; the eye button is for temporary hiding. A locked child blocks section deletion with an explanation. Undo restores deleted sections.

## Custom HTML animations

Choose **Insert element → Custom HTML** and expand **Code** if needed. The starting example animates three dots and changes speed when clicked. Select the element in Layers to open its **HTML**, **CSS** and **JavaScript** tabs. Preview refreshes shortly after typing stops; save the page to persist the code. Use Layout to set columns and height, or drag its resize handle. Drag anywhere on the block to move the whole HTML layer, or use arrow keys (Shift moves 10 pixels). Layout also has Horizontal / Vertical offset fields and Reset position offset. These offsets preserve the surrounding layout; use the layer handle or Move up / down to reorder. Choose Interact to click or scroll inside the animation, then Done interacting to return to positioning. Preview and export stay interactive. MCP with **Full access** can use `move_section` with `offset: {x: 20, y: -10}` and an optional `scope` (`all`, `tablet`, `mobile`); use `{x: 0, y: 0}` to reset. `after` changes sibling order. Both methods preserve the HTML, CSS and JavaScript, and respect layer locks.

The same sandboxed frame is used in the editor, Preview and exported wiki. HTML fragments, inline SVG, CSS keyframes and ordinary JavaScript work. Runtime errors appear below the preview. Scripts cannot access the surrounding page, account storage, fetch APIs, external script libraries, forms, or direct popups/top-level navigation. Ordinary clicked HTML links are handled by the surrounding wiki: page links navigate normally, `target="_blank"` opens a separate tab, and matching fragment IDs scroll within the block. The editor shows a reminder to use Preview instead of navigating away from unsaved work. For visuals, use inline SVG/data images or public HTTPS images. HTTPS video/audio and iframe players from iGEM Video Universe, YouTube and Vimeo are supported. Player URL settings (for example `?title=0&warningTitle=0`) are preserved in HTML and normal Embed blocks. Add `allow="autoplay; fullscreen; picture-in-picture" allowfullscreen` to your player iframe to enable those features, subject to browser/provider policies. Use iGEM-hosted players for competition export. Custom code runs as an isolated data document so nested players can use their own origins while code cannot access the editor. Respect `prefers-reduced-motion` in your animations; the starter already does.

Explicit `/api/media/...` and `/templates/...` references in code participate in export asset collection and URL mapping. Dynamically constructed paths cannot be discovered automatically. Use the updated upload helper 1.0.18 for these exports.


**Left page index:** Template content pages have a numbered **On this page** sidebar built from visible headings and custom index labels. Subheadings are indented and the current section is highlighted as you scroll. **Hide** folds the names into a compact, clickable marker rail and lets template prose fill the wider content column. Expanding the index restores its original reading width; element sizes set in the editor are preserved. Hover or focus a marker for its title and excerpt; **Index ›** restores the list. There is no separate right rail on these pages. The preference lasts for the current browser tab. On narrow screens the index sits above the content, with a horizontal strip of markers when collapsed. The same navigation works in the editor, Preview and static export. These controls are navigation, not editable content.

**Upload files through MCP:** Connected assistants can use `upload_media` for files up to 512 KiB, or `start_media_upload` followed by `upload_media_chunk` for larger files. Chunks are at most 512 KiB of decoded bytes, sent in order; the last chunk completes the upload. `get_media_upload` reports progress and the next byte offset, so a lost response or reconnect does not require restarting. `cancel_media_upload` discards an unfinished transfer. Upload sessions last 24 hours and are restricted to the same AI link, project and page. The server validates the filename, file signature, declared size and available storage using the editor’s supported media formats and size limits.

For assistants with local file and HTTP access, `get_media_upload_url` returns a temporary direct destination: POST the raw file there, then use the permanent URL in its response. This uses the existing media hostname and does not require an editor login cookie. Never save the temporary destination in a page. Clients without file access cannot upload an attachment they cannot read; upload it through the editor or attach it using a client that exposes the file bytes. After uploading, the assistant uses `add_section` or `update_section` to insert the returned `/api/media/...` URL. Alt text, captions and layout remain editable normally, and the media is included in exports when used on a page.

After updating the server, refresh/reconnect the MCP connector so it discovers the new upload tools. Existing unexpired AI links continue to work.

## Resize selected text

Click a paragraph or heading once to select its text box. Drag its left or right edge handle to change the width; the text wraps live and keeps its font size. The containing section keeps its columns and other content. Double-click (or choose Edit text) to change the words. Use Select containing layer to return to section sizing. Width changes support Undo/Redo, respect layer locks and the selected desktop/tablet/mobile breakpoint, and are saved in the page CSS for Preview and export. MCP with **Full access** can resize the exact text selector using `style_element` with `width`, `max-width: 100%` and `box-sizing: border-box`.


### Rotate and flip a selection

Select a picture, text block, shape or group on the canvas and drag the circular arrow outside its frame. Hold Shift for 15° steps, press Escape to cancel or double-click the handle to reset the angle. The two flip buttons beside the size controls mirror the selection horizontally or vertically.

Multiple objects rotate around one center. A flip mirrors their positions as well as their contents. Undo reverses the entire operation. Changes follow the current page and screen size and are included in the published site.

### Pictures: add, resize and overlap

Select a text block or section, then choose **Add images** in Design. Select multiple files to add separate image layers without replacing existing writing or pictures. For collapsibles, select the intended subsection first. **Replace this file** replaces only the selected image.

Click a picture or choose its row in Layers to select the actual image. Drag it to move it; the outline follows. Drag either side handle or the bottom-right corner to resize while keeping its proportions. **Select containing layer** still lets you adjust the outer section separately.

Right-click the picture itself or its Layers row and choose **Bring to front** or **Send to back**. These change overlap among siblings in the same container without changing the page's reading order. Layout also exposes **Layer order**; higher values appear in front. Use Layers to select a picture that is completely covered. Undo restores changes; locked layers cannot be moved or restacked.

MCP with **Full access** uses `add_section` with `kind:image` and `inside` set to a text/frame ID for additional images. `get_page` exposes `selectors.image`; `style_element` can change that picture's width, height and translate. Use `height:auto` and `max-height:none` for proportional resizing. Use `update_section` with integer `zIndex` to stack image layers, and keep existing IDs and content.

Citation markers support custom text: `[@SECTION_ID/ENTRY_ID|(Archer et al., 2010)]`. Omit the `|label` for the existing numbered style. In a References block, enter an optional citation label before copying the marker; the label is saved as part of the pasted text. The page/section link picker and MCP `get_page.linkTargets` also include individual references for links from other pages. Preserve the returned encoded fragment unchanged. Existing citation addresses remain valid.


Loading animation controls separate the built-in symbol (`showSymbol`) and visitor Skip button (`showSkip`) from the uploaded image/custom CSS. Turn those two controls off to keep the custom animation without the default spinner or button. Escape and the maximum timeout still dismiss it; Preview always offers Close. Do not turn off `enabled` to hide only these controls.

The `first` frequency records completion/dismissal time in localStorage and expires after `firstVisitExpiryMinutes` (default 30, 1–10080 minutes). Navigation does not extend the interval; the animation plays again on the next visit after expiry. Existing permanent `1` flags expire once when upgrading. `session` remains the default and uses sessionStorage; `always` replays on every visit. Preview never consumes the flag and reduced motion still bypasses the animation.

MCP: read `get_loading_animation`, then pass its version to `update_loading_animation` with a partial settings patch such as `{enabled:true, frequency:"first", showSymbol:false, showSkip:false, firstVisitExpiryMinutes:30}`. The saved image, custom CSS and timing are preserved. Project-wide **Full access** is sufficient; editing `app/site-loading.js` is unnecessary. Install the updated server and prepare a fresh export for these new settings.


Vector/JavaScript welcome animations: choose “HTML / SVG / JavaScript animation” (`animation:"vector"`). Put self-contained SVG/canvas markup in `customHtml` (64000 characters), code in `customJs` (64000), and styles in `customCss` (8000). Markup is inside `.loader-mark`; JavaScript runs after it and can use DOM/SVG/canvas, `requestAnimationFrame` and Web Animations. The frame has `allow-scripts` without `allow-same-origin`; CSP blocks network requests, external libraries, embedded frames and non-data images. For uploaded image animations use the existing image/custom-CSS mode. Keep vector art inline; local SVG filter references such as `url(#goo)` are supported in vector CSS. No parent access or custom dismiss protocol is provided; Studio retains Escape, preview Close and the duration/timeout controls. Removing the frame stops its animation. Reduced motion skips it.

MCP `update_loading_animation` accepts these fields through a project-wide **Full access** link. Read `get_loading_animation` and use its version before saving a partial patch. `app/site-loading.js` remains a protected shared runtime; this animation option removes the need to edit it. Save settings, then prepare a fresh export to apply them to a published site.

## Equations

**Inside a sentence** — In Edit mode, double-click the text. Place the cursor or select the expression to replace. Choose **Equation** or press **Alt+=**. Enter the formula and choose **Insert**. Keep typing after the formula and choose **Done** to finish the text.

**As a separate object** — Choose **Insert element** and **LaTeX equation**. Double-click the new object to enter the equation on the canvas.

**Edit an equation** — Double-click a formula directly. Choose **Done** to keep the change or **Cancel** to leave the original untouched. You can also press **Ctrl+Enter** or **Cmd+Enter** to confirm.

Type math in the equation field, or use the buttons to insert a fraction, power, subscript, root, sum, integral, matrix or brackets. Select an expression first to wrap it. Press **Tab** to move between empty boxes. The keyboard icon opens more symbols.

Open **LaTeX source** for exact commands or to paste an equation. The canvas shows the saved result. Incomplete slots appear as squares until you fill them. Published pages use the same MathML renderer as the canvas.
