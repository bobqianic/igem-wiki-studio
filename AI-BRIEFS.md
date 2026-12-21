# Website Studio

Read the [current MCP and recovery guide](RELIABILITY.md) before editing formatted fields or continuing a website proposal.

## Projects and templates

- In **Your projects**, choose **View** to visit a website or **Open Studio** to edit it. The three-dot menu contains **Rename project**, **Change template**, **Set as main website** for secondary projects and **Delete project**. You can recover a deleted project in **Trash**.
- Select a card under **Start from a template**. When you already have projects using it, you can open one of them or expand **Create a separate project**.
- To change a project's style, save any pending edits, open **Change template** and choose a design. Select **Preview template**, then switch pages or preview widths. **Apply previewed template** becomes available after the page renders. When a previous style is available, **Roll back** restores it while keeping subsequent content edits.

## Canvas

### Shape controls

Choose **Insert element** and **Shape**, or select a shape on the canvas. Pick a rectangle, ellipse, triangle, diamond, line or arrow in **Properties**. Use **Fill** to pick a color, turn on **Outline** to set its color and thickness, and drag **Corners** to round a rectangle. Lines have their own color and thickness. Use the slider or type a value for exact changes.

Choose **Open Studio** on a project. The page picker, screen size and work area stay together. Use the panel icon to make more room.

| I want to… | Where to go |
|---|---|
| Tell an agent what to change | **Annotate**. Click elements on any page and collect requests in one brief. |
| Insert an element | In **Edit**, open **Insert element** at the top of **Properties** or **Layers**. Drag a type onto the canvas. The green outline shows its parent, and the dashed box shows the placement. For click insertion, choose **On page** or **In section**. |
| Edit an element | Click the element in **Edit** to see its content, typography, size and appearance. **Advanced settings** contains less common options such as layer order and animation. |
| Add local media | Drop one or more files onto the canvas. To paste a copied image, point at its destination and press **Ctrl+V** or **⌘V**. |
| Crop a picture | In **Edit**, double-click the image or choose **Crop**. Drag the handles to trim edges and drag inside the selection to reposition it. Click **Done**, **Reset** or press Escape. |
| Rotate or flip | Select an image, object or group. Drag the circular arrow to rotate, or use **Flip horizontally** and **Flip vertically** beside the size fields. |
| Resize or replace a picture | Drag a corner to resize proportionally. Drop one new image over the existing one when **Replace image** appears. Hold Alt to insert it separately. |
| Move several objects together | In **Edit**, Shift-click objects or drag a selection box around them. Choose **Group** to keep them together. |
| Change the containing section | Select a template element and open **Advanced settings → Section layout**. Check the section name before changing its size or spacing. |
| Edit the site header or footer | In **Edit**, click the logo, header or footer. You can also use the **Header & logo** and **Footer** shortcuts under **Site theme**. |
| Edit sidebar links | Click a marker or contents link in **Edit**, or choose **Sidebar**. |
| Change site colors or shared components | Open **Properties**. Use **Site theme** for colors and **More tools → Reusable blocks** for components. Use the back arrow to return from an element. |
| Change animation, SVG or JavaScript | Select a visual in **Edit**. Its artwork or code is available directly. Use **Advanced settings → Animation** for effects. For a page element, open **Animation & template overrides** under **Advanced settings**. |
| Add a titled section | Choose **Layers → Add section** to insert a heading and body with a page index entry. |
| Move or resize sections | In **Edit**, select an object on the canvas. Drag it to move it or drag its handles to resize it. |
| Manage the menu or add a page | Choose **Pages** in **Edit**. |
| Interact with the site | Choose **Preview** to test links, hover text and animations. |

Select an element in **Edit** and choose **Annotate** to return to its open request or start a new one. Choose **Properties** to return from Sidebar, Layers or Pages.

### See teammates’ live edits

Open **Active editors** beside the page name to see who is here. On the same page, a colored pointer shows each teammate’s name. You can follow an object or group while someone moves, resizes or rotates it. Escape cancels a gesture. Pointing and dragging create no saved revisions until the change is committed.

In **Edit**, double-click the same heading or paragraph as a teammate. You can both type immediately. A colored caret with their name shows where they’re typing. A translucent highlight shows which words they’ve selected. Your own selection follows the text when someone types before it.

While typing, Ctrl+Z undoes your own typing and formatting. Ctrl+Shift+Z or Ctrl+Y redoes it. On a Mac use Command instead of Ctrl. Choose **Done**, press Ctrl+Enter or click away to save the shared text. Escape cancels your own changes in this editing session. If a teammate finishes first, you can keep typing.

Other design edits save automatically after a short pause. Independent changes merge automatically. Studio still checks for overlaps with changes made through the inspector, code fields or MCP.

Everyone edits the shared project automatically, including after reopening it. Studio checks saved revisions before restoring unfinished work. Independent changes save together. If the same words or properties changed, resolve the overlap before Studio saves. This also applies to manual design drafts from earlier versions that had sharing turned off.

To hide pointers, text carets, selection highlights and name labels on your screen, open **Active editors** and turn off **Show cursors**. You’ll still see live edits and moving objects. This setting has no effect on your teammates’ view.

Unfinished previews stay out of other people’s backups, exports and MCP reads. Saved edits are available to connected agents. Pending AI proposals still need a decision.

### Save and recover drafts

Switch between **Edit** and **Annotate** whenever you want to see a design change and pin a request to it. The canvas shows your current design in both modes. A request you are still typing stays private until you choose **Add annotation** or **Save changes**.

**Draft saved** with a cloud check means your signed-in account has a private recovery copy on the Studio server. Open the same project on another device with the same account to continue. Wait for that confirmation before clearing site data or moving devices. The local preview at 127.0.0.1 runs on one computer with a shared test identity. Use a reachable Studio deployment with individual sign-ins for real team use.

Studio recovers interrupted manual edits and saves them to the shared project. Unposted requests, replies and unfinished animation settings stay in your recovery copy until you submit them. Existing browser drafts transfer automatically when you next open their project in the original browser. Opening a project during review restores your editable design. AI proposals save separately on the server. Open the review again if a temporary approval token has expired.

**Saved locally** means only your browser has the latest edits. Keep its site data until syncing finishes. Studio retries after a connection failure. **Server unavailable** means Studio couldn't check for server drafts when opening. **Draft not saved** means you should keep the tab open, check invalid settings and restore connectivity or browser storage. Download your design before leaving if saving still fails.

**AI proposals** appears in the Studio toolbar when a direct MCP edit conflicts with another saved change. Only the connection owner can review it. The proposal survives a server restart or link expiry and leaves existing website drafts alone.

1. Select **AI proposals** and **Review**. Compare the proposed edit with the saved site. The original appears above them.
2. Choose **Keep proposed**, **Keep saved** or **Merge manually** for each highlight. Edit just the highlighted characters. **Next unresolved** skips choices you already made.
3. Select **Merge and review** to check the complete change, including independent edits in the same request. Use **Edit choices** to revise it. Only **Apply changes** updates the site. You can also discard the proposal from the list.

If the site changes during review, reopen the proposal for a fresh comparison. Agents receiving `pending_review` should give the owner the proposal ID and stop retrying. No repeat prompt is needed.

**Draft conflict** means another session changed the same draft. Choose **Download my edits** to keep a JSON copy of your conflicting work, then **Load server draft** to continue with the latest server copy. Copy across anything still needed. When a teammate saves a new design, Studio merges independent changes into your draft. This includes separate changes in one paragraph or code field. If edits overlap, select **Review conflicts**. Compare the original with your draft and the saved site. Use **Keep mine**, **Keep saved**, or **Merge manually** for each highlight. Enter only the replacement for the highlighted part. An empty replacement removes it. You can go back and revise an earlier choice. Select **Merge into draft** when you have resolved every conflict. Shared designs then save automatically. If the original revision is unavailable, download the draft before choosing **Reload latest**.

Wait for **Saved** before asking an MCP agent to inspect the updated project.

### When teammates request changes to the same element

For one coordinated proposal, ask a connected agent to review the latest team feedback. When teammates work independently through separate MCP links, Studio also checks for overlapping proposals.

1. The first proposal reserves its shared targets while the proposal is current and its link is active. A page request covers the page. A pinned container covers its descendants. Separate components and sibling elements can be proposed independently.
2. If proposals overlap, the **Annotations** panel shows the affected pin numbers. The agent receives those numbers in `get_edit_brief` and pauses editing. Finish the existing review together. Discarding the proposal or disconnecting the link releases the reservation.
3. Once someone applies a change, ask the agent to read the remaining requests again. The server checks the project revision at approval time.

These reservations apply to shared briefs and MCP template proposals. They do not restrict manual editing or unrelated tools on write-enabled connections.

## Editor menus

- **Sidebar**, **Header & logo**, **Footer** and **Pages** share the same white fields, dropdowns and outlined add buttons. Purple highlights the current choice and primary actions. A greyed-out control is unavailable for the current selection.
- The **Edit** panel opens with **Properties**, followed by **Pages**, **Layers** and **Sidebar**. **Insert element** creates one editable object and selects it. Use **Page layout** to adjust width and spacing. Use **Layers** to search page content and **More tools** for linked components, animation and SVG editing.
- Under **Site theme**, choose **Header & logo** or **Footer** to change the shared layout. Choose **Typography** for site defaults, or select an element and open its own **Typography** section. Each font appears in its own typeface. **Original** clears that override.
- **More tools** contains **Animate**, **Edit SVG**, **Add JavaScript** and **History**. History includes saved template revisions. After changing the page layout you can also expand **Changes this session** and download the comparison. Choose **Overview** to return to the main panel.
- **Edit → Pages → Loading animation** has separate menus for replay frequency and animation style. Choose **First visit, then after expiry** to set the replay interval. Choose **Save animation** to keep changes.
- Open a settings menu, use the arrow keys to highlight a choice, and press Enter to apply it. Escape closes the list.
- In **Edit**, right-click an object, its resize handle or the floating toolbar for clipboard and layer actions. Right-click the header, footer or sidebar for its settings. Right-click empty page space to open page settings or paste a copied object.
- In **Annotate**, right-click to choose **Annotate here** or **Annotate whole page**. In **Preview** and in text fields, the browser keeps its standard menu. If a browser takes over right-click, use **Order** or **…** in the floating toolbar. For annotations, click the element or choose **Add page request**.

## Edit the header and logo

In **Edit**, click the header, the logo or the site name. You can also choose **Header & logo** under **Site theme**. The panel shows the settings available for that template. A blank page without a header has no logo controls.

1. Choose a scope with the buttons at the top. **All pages** sets the default. Choose **This page** for a local change or **All except home** on a content page. The panel opens at the most specific saved scope.
2. Click the logo thumbnail or **Replace logo** to upload an image. Drag **Logo size** and use **Image details** for the image address and accessible description. **Restore logo** removes the uploaded image override at the chosen scope.
3. Edit **Site name** and the **Tagline** if present. Pick a destination by page name or choose **Custom address**. In **Navigation**, choose **Add link** or **Add dropdown**. Open a dropdown to edit its name and add links. Use the arrows to reorder items, the bin to remove them and the **Menu** picker to move a link between dropdowns or back to the top level. Each dropdown needs at least one link. Removing a navigation link leaves its page intact.
4. **Header layout** offers the original template, logo left, centered and logo right. Open **Spacing** for the link gap and header padding. The circular arrow beside Navigation restores the inherited menu. Editing one page's navigation creates a separate list for that page. Other header settings inherit individually.
5. Use **Header appearance** for colors and text size. The round arrow beside a field resets that field. **Advanced** has the original element, layout, animation and styling controls.
6. Wait for **Saved**.

MCP clients can use `get_template_structure` and locate the `headerPart` values in the tree. Supply the corresponding element keys to `update_template`. Use `src`, `alt` and `logoSize` (16 to 96 pixels) for the logo, `text` for name or tagline, and `href` for the link. Luca uses page-specific keys for native header layers.

On the container with headerPart set to header, supply the ordered navigation array. Each link needs a unique ID, a label and a destination. A dropdown has a label and an ordered list of links. Use the same IDs when reordering. A local list replaces the inherited list. Removing the navigation property restores inheritance. For example, this rule centers the header and adds a link and a dropdown.

```json
{
  "scope": "*",
  "target": "REPLACE_WITH_HEADER_KEY",
  "headerLayout": "center",
  "headerGap": 20,
  "headerPadding": 16,
  "navigation": [
    {"id":"home","label":"Home","href":"/"},
    {"id":"work","label":"Our work","links":[
      {"id":"about","label":"Overview","href":"/description"}
    ]}
  ]
}
```

Header layout accepts `template`, `row`, `center` or `reverse`. Spacing accepts 0 to 96 pixels.

## Select, group and arrange objects

In **Edit**, click a page object, then **Shift-click** or **Ctrl-click** more objects. The same shortcut removes an object from the selection. You can also drag from empty space to draw a box around objects, or hold Shift and drag to add to your selection. The box selects objects it fully encloses. Press **Esc** to clear the selection.

- Drag any selected object or use the four-arrow handle to move everything together. Drag a handle on the outside rectangle to resize the selection. The sizes and relative positions of the boxes change together. Text keeps its font size and can reflow.
- Use **Group** (Ctrl+G) to keep a selection together on that page. After saving, clicking any member selects the group again. **Ungroup** (Ctrl+Shift+G) separates the objects without changing their positions. Grouping multiple groups combines them into one group.
- Choose an edge or center under **Align**. A group selected alongside other objects moves as a unit. Select a group on its own to arrange its members.
- With at least three objects or groups, choose **Distribute evenly** horizontally or vertically. The outer objects stay put and the gaps between boxes become equal. If the boxes overlap, move the outer objects farther apart first.
- **Ctrl+Z** undoes one draft action for the whole selection. **Ctrl+Shift+Z** or **Ctrl+Y** redoes it. Use Command in place of Ctrl on a Mac. While typing, shortcuts operate on the text in the field.

Groups apply to editable objects in the page body. Locked items and the shared header, sidebar and footer keep their own controls. A container and its children move together when you select the container.

## Copy and delete objects

Select one or several objects in **Edit**. The **…** button opens **Object actions** on the floating toolbar.

| Action | Shortcut | What happens |
|---|---|---|
| Copy | Ctrl+C | Studio remembers the selection, including groups, across pages, projects and templates. |
| Paste | Ctrl+V | New, independently editable objects are selected. On a different page or project, the selection keeps its page coordinates, size, styling and spacing. It may overlap existing content. |
| Duplicate | Ctrl+D | A copy appears slightly offset from the selection. The previous clipboard stays available. |
| Delete | Delete | Removes the selection from the current page. Ctrl+Z restores that action while editing the draft. |

Select objects in **Edit** and press Ctrl+C. Open the destination page or project, switch to **Edit** and press Ctrl+V. You can open the destination in a second tab or create a project from a different template first. Shared designs save automatically. Use Command on macOS. Text fields retain their normal shortcuts.

Studio keeps the latest selection for one hour in this browser on the same Studio site, scoped to your sign-in. It survives a reload. Signing out clears it. If site storage is blocked, the selection stays in the open editor. The operating system clipboard receives a short text label. An image copied from another app takes priority when you paste with the keyboard.

Copies have independent IDs and groups. Editable SVGs, scripts, Studio effects and supported CSS animations start again in each copy. Uploaded images reference the original Studio media file. On the original page, each paste adds a 20-pixel offset. Other pages keep the original coordinates, even when both pages are named Home. Pasting onto a shorter page extends the canvas as needed.

A page-specific deletion hides a template object or a linked component block on that page and leaves the original definition available. Locked objects and the shared header, sidebar and footer keep their dedicated controls.

## Select overlapping objects and change their order

In **Edit**, right-click an overlap to see the objects under the pointer, front first. Hover over an entry to outline it, then click to select it. The arrow keys and Enter work in the menu too. Shift-click or Ctrl-click an entry to change a multi-selection. You can also Alt-click repeatedly on the canvas to cycle through the objects. Drag a selected object from the overlap to move it, or use the move handle.

Click **Order** in the floating toolbar for the same actions and a list of objects that overlap your selection. Groups move as one layer and keep their internal order.

| Action | Shortcut |
| --- | --- |
| Bring to front | Ctrl+Shift+] |
| Bring forward | Ctrl+] |
| Send backward | Ctrl+[ |
| Send to back | Ctrl+Shift+[ |

Use Command instead of Ctrl on macOS. Forward and backward cross the next overlapping object or group when one is available. The order is saved for this page and leaves layout, parent relationships and reading order intact. Use Ctrl+Z to undo a change. Press Esc to close the menu.

Some template frames stack their contents independently. Use **Parent** or **Top parent** to order the whole frame. **Detach** moves a child to page level if it should be independent.

## Change parents on the canvas

In **Edit**, drag a selected object, group or multi-selection over a different frame. A teal outline and **Move into** label identify the destination. Pause near the top or bottom edge to scroll. Release to move the whole selection in one undoable action. **Esc** cancels a drag. Hold **Alt** during the drag to keep the current parent and turn off snapping.

- Click **Parent** or press **Alt+Up** to select the next enclosing object. Choose **Top parent** or press **Alt+Shift+Up** to select the outermost editable frame in one step. This works even when both boxes are exactly the same size. Drag the selected frame by its interior, or click a child to select it again.
- The drop keeps the frame shown during the drag. Studio records differences in text, borders, spacing and other appearance settings for each moved object and its contents. You can still change the design or resize afterward. Dropping onto a diagram keeps the existing illustration running. Use **Ctrl+Z** to return the objects to their previous parents.
- Choose **Detach** to place the selection at page level. It keeps its canvas position and groups stay together. **Page level** means there is no further editable parent.
- Containers include layout sections, template frames, stacks and columns. Locked areas, the shared header and footer, sidebar and the selection’s own descendants are excluded. A drop without a teal highlight keeps the current parent.
- Changes apply to the current page. Shared designs save automatically. Moving an object out of the flow reserves its old space to avoid shifting nearby content. Check the result on different screen sizes, especially for wide objects and page-level elements.

## Automatic frame sizing

Dragging a child beyond the edge of an editable container without targeting a new parent shows a dashed outline of the proposed frame. On release, the container expands to fit the child without changing its parent. The same sizing applies to numeric adjustments, resizing and groups. Studio recalculates the frame when you undo, move the object back or change the screen size. Check **Preview** for overlap when arranging items in separate sections.

## Format and position content on the canvas

In **Edit**, hover over a text element for its toolbar. Use the pencil or double-click the text to open it. **Done** or Ctrl/Command + Enter commits the text to the draft. Escape cancels. Choose a font, size, color, bold, italic, underline or alignment. Formatting applies to the whole targeted text element. For styled inline words, hover directly over that part. Replacing the entire text of a mixed-format heading replaces its inline markup.

Click an object in **Edit** to reveal its eight resize handles and the position and size controls.

Drag the circular arrow outside the frame to rotate the selection. Hold Shift to snap to 15° increments. Press Escape during the drag to cancel, or double-click the handle to reset the angle. With keyboard focus on the handle, press an arrow key for a 1° adjustment or Home to reset.

**Flip horizontally** and **Flip vertically** mirror the selection in its own axes. Click the same button again to reverse a flip. A group turns about its shared center, keeping the members together. Each gesture takes one undo step. Shared designs save automatically.

An empty image slot accepts a file directly. Drop one image over the slot when **Add image** appears. Narrow slots show just the image icon.

- Drag the object itself or the four-arrow button to move it. Hold **Alt** to bypass the pink alignment guides. Arrow keys nudge the selected object by one pixel. Hold **Shift** for ten pixels.
- Drag an edge to change one dimension or a corner to change both. Hold **Shift** or select the lock to preserve proportions. Escape cancels a drag.
- **X** and **Y** are horizontal and vertical offsets in pixels from the original layout. **W** and **H** are the box width and height. Press Enter to commit a value or clear a field to restore its inherited value. The circular arrow resets all four settings. Moving an object leaves its original space in the layout. Check for overlap in Preview.
- The font menu shows the full family name. Choose **Template default** to remove a local font change.

Direct edits affect the current page. An inserted component uses its placement override. Screens up to 760 pixels wide have their own size and position settings, so check the phone preview separately. The breakpoint follows the width of the website canvas, including when the settings panel is open. Wait for **Saved** before leaving.

MCP element rules, component blocks and placement overrides accept integer pixel values for `offsetX` and `offsetY` from -4000 to 4000 and `boxWidth` and `boxHeight` from 1 to 6000. Set these fields inside `compactBox` for screens up to 760 pixels wide. Text styles include `italic` and `underline`. Native text block headings use `textHeading` and `headingStyle`.

## Edit the footer

Open **Edit → Pages → Footer**, or click a footer link, logo or text block on the canvas. The Pages shortcut also works when the footer is hidden. Templates without a footer omit it.

1. **Choose where to apply the change.** Use **All pages** for site defaults, **All except home** for content pages or **This page** for a local override. The panel opens at the most specific saved scope. The header and footer have separate settings.
2. **Arrange the footer.** Keep **Template** for the original layout. **Row** wraps items onto new lines when needed. **Stack** puts one item on each line. **Grid** fits columns to the available space. Choose an alignment in a custom layout, then open **Spacing** to adjust the gap between items and the top and bottom padding.
3. **Add and edit links.** Choose **Add link**, type a label and pick a destination. Use **Custom address** for a URL, email link or phone number. Expand an existing row to change its label, destination, color or visibility. **Show link** hides it without removing the settings. Drag a link by its name or use the arrows to reorder it. The site's logo stays separate.

   To make a clickable image, choose **Add image link** above the list or **Use an image** inside an existing link. Upload an image or paste its HTTPS image address. Enter a description for screen readers, adjust the width, then set **Destination** separately. To open an image itself, choose **Custom address** as the destination and enter its public HTTPS URL.
4. **Remove links.** Use the bin icon. Imported and inherited links can be restored underneath the list. Undo is available for a custom link removed in the current draft. Use the round arrow next to **Footer links** to reset a custom order. The notebook and Swiss templates start with one link on Home and two on content pages. Global edits affect matching template positions. Use **All except home** to leave the first Home link unchanged.
5. **Edit the remaining content.** Open **Logo & site name** to change the image, name, tagline or destination. Luca offers **Team information** and **Contact**. **Footer appearance** controls colors. **Advanced** keeps the selected element's layout and animation settings. **Show footer** hides the whole footer and keeps its settings.
6. Check the result on another page after the editor shows **Saved**. A local override affects only the edited fields. For example, a custom label on one page still follows a global destination change. Under **This page**, **Clear page overrides** returns that region to the shared settings.

### Footer edits through MCP

Use `get_template_structure` and look for `footerPart`. Set `hidden` on the footer layer. Imported `action` keys accept `text`, `href`, `hidden`, `style.color` and `footerRemoved`. Logos accept `src`, `alt` and `logoSize`. Luca’s `copy` and `contact` targets accept `footerHeading` and multiline `text`. Luca uses distinct keys per page. Include the matching keys for a site-wide change. Shared rules use `*` or `:content` as their scope. Local rules use the page slug.

On the `footerPart` named `footer`, use `footerLayout` (template, row, stack or columns for Grid), `footerAlign` (start, center or end), `footerGap` and `footerPadding` (0–96 pixels). Supply `footerLinks` with the complete list of added links and overrides at that scope. New links need a unique `id`, `text` and `href`. Use the same ID for a page override and supply only the changed fields. Imported and added links also accept `linkImage` for an uploaded image path or HTTPS URL and `linkWidth` from 12 to 480 pixels. The label supplies the image alt text. A link can have `color`, `hidden` or `removed`. Use `footerOrder` to mix the imported action keys and added IDs in display order. Unlisted links follow. Preview the draft before applying it.

## Edit the sidebar

Open **Edit → Sidebar**. Turn on **Show sidebar on this page** to enable the controls.

- **Site default** sets the style for all pages that follow the site, including new pages. Select a style and wait for **Saved**. Use **Undo** to reverse it.
- **This page** copies the current style into a page override and saves subsequent edits automatically. Existing customized pages start here. To reuse one across the site, choose **Copy style to site default**, then review and apply. The original page keeps its override. Choose **Site default** again to clear the override and inherit future updates. Use the page undo button to recover a cleared override.
- Visibility, link destinations, titles, preview text and order stay with the page. Hiding the sidebar disables the settings and keeps your choices. Card and Minimal leave the page full width when there are no links. Add a heading or a section link to show the sidebar.

| Style | Appearance |
|---|---|
| Template | The original layout for this page, including the home page's right-edge markers. |
| Card | A rounded panel with section numbers and indented subheadings. |
| Minimal | An open list that uses the page background. |

With **Card** or **Minimal**, choose the left or right side. **Start with** sets the desktop opening state. **Expanded** shows a list. **Compact** shows markers with hover previews. Readers can use the chevron to switch between them. On a canvas narrower than 600 pixels, the styles use a labeled button that opens a list. Selecting a link in Preview or on the site closes that list and scrolls to the section.

Open **Customize style** to set the heading, numbering, text and active colors, text size, spacing, corner radius, line or dot markers, and hover preview contents. **Reset style** restores the selected preset's defaults. **Template** restores the original look at the selected scope. On **This page**, it keeps the template look even when the site uses Card or Minimal.

Click a line on the right edge or a link under **On this page**. Edit **Sidebar title** and **Hover preview**. The original page heading and paragraph stay intact. Clear the preview for a title-only card. Choose **Use page text** to restore automatic text.

Use the eye to hide or restore a link. The arrows reorder links without moving the sections. **Use page order** restores the original order. **Add section link** can point to a section without a heading. To remove one of these links, choose **Remove link**. Use **Show sidebar on this page** to turn the whole sidebar on or off. The **Sidebar** button stays available even when the sidebar is hidden.

For an MCP connection with page editing permission, call `get_page` and read `version`, `pageIndex.headings` and `pageIndex.settings`. Send `set_page_sidebar` with `page`, `enabled`, `ifVersion` and optional `items` or `order`. Each supplied array replaces that array. Preserve unrelated entries. An item takes a heading key or `section:<layerId>`, plus optional `label`, `description` and `hidden`. An empty description hides the excerpt. Omit it to follow the page text.

With project design access, read the design version from `get_template_structure` and pass it to `update_theme` with `theme.sidebarAppearance`. Use the style object below as the value, or `null` to restore the template default. The separate `theme.sidebar` flag controls default visibility.

For a page override, read `pageIndex.styleSource`, `pageIndex.effectiveAppearance` and `pageIndex.siteAppearance` from `get_page`. Send the complete style as `appearance` in `set_page_sidebar`. Omit the field to preserve the override, pass `null` to inherit the site style, or use `{"preset":"template"}` to retain the original look on this page. The following object creates a compact card on the right with title-only previews.

```json
{
  "preset": "card",
  "start": "compact",
  "side": "right",
  "markers": "lines",
  "preview": "title",
  "background": "#ffffff",
  "color": "#696671",
  "accent": "#1c1922",
  "radius": 16,
  "fontSize": 14,
  "spacing": 7,
  "numbers": true
}
```


## Add a request

Choose **Annotate**. Click a heading, image, visual or other element, describe what should change, and choose **Add annotation**. Ctrl+Enter or Command+Enter saves a note. Escape cancels the current edit. **Add page request** is useful for overall direction or a blank page.

Use the page menu at the top left to keep collecting requests. On a large screen, use the screen menu to check desktop, tablet and phone widths. Select any numbered request to return to the page and element. You can edit, delete, complete or reopen a request. **Preview** gives you normal page interaction with the pins hidden.

### Discuss a pin with teammates

New requests default to **Team**. Saving publishes the pin and your name to teammates and project-wide MCP connections. Choose **Private** before saving to keep it personal. Editing a pin and changing its visibility to Private withdraws the thread and its replies from future team reads. Any content a client already read may remain in its chat history.

Click a numbered pin or its card to see the conversation. Choose **Reply** and then **Send reply**. Studio saves an unfinished reply privately so you can resume on another device. Everyone can remove their own replies. The pin author can edit, mark done, reopen or delete the annotation. Done keeps the discussion. Deleting a pin or switching it to Private removes the discussion and its replies.

### See who is editing

Open **Active editors** beside the page picker to see other sessions and jump to a teammate. In Edit, selecting an element shows your name and an outline on your teammates' canvases. The outline follows the selected element as they scroll. Preview hides the overlays.

Before asking AI for a change, check the warnings on your pins. They identify teammates with matching selections. An outline indicates a selection, so coordinate with the person before proceeding. Selection alone does not lock the page. The separate safeguards for pending AI proposals still apply.

## Layers and page styles

In **Edit → Layers**, use the search field or filter by type. Groups with more than five child layers start collapsed. Select a layer to highlight it, then double-click its name or choose **Properties** to edit. Shift-click selects a range. Ctrl-click or Command-click adds or removes a layer. Drag a row to reorder it. Lock and visibility controls appear on hover, focus or selection.

For manual styling, click an element in **Edit** or use the site defaults under **Properties**. Existing page styles still apply in the editor, preview and export. The screen menu switches between desktop, tablet and phone. Use the search field in the top-left menu to switch pages.

## Connect through MCP

Studio uses only external AI clients connected through MCP. You can make manual edits and collect private requests without connecting a client.

Open **Annotate** and choose **Connect AI via MCP**. If you already have a connection, choose **MCP connections** and **New link**.

| Access level | What the client can do |
| --- | --- |
| **Read only** | Inspect saved pages, previews and styling. It cannot create drafts, upload files or save changes. |
| **Full access** (default) | Edit content directly, including uploads and deletions within the selected scope. Changes can take effect without approval. |

Give the connection a name and select **1 day**, **7 days**, **30 days** or **Never**. Choose **Create private link**. Quick setup defaults to one day. **Manage access** also offers single-page scope for **Read only** and **Full access**. Shared settings and navigation remain visible.

### Edit from a project-wide Full access or Developer connection

Open **Annotate → MCP connections → Edit connection**. Existing links keep their URL. Refresh the tool list in your client if it caches the previous set. Anyone with a Full access link can change the linked site immediately. Keep the link and any preview or download URLs private.

| Task | How to do it |
| --- | --- |
| Edit text and inline math | Call `get_page` and `get_template_structure` for the page. Use the current layout and design versions. `update_section` and `update_text` account for visible overrides and preserve formatting on unchanged words. If a field has several possible targets, inspect the target and use `update_template` with the complete displayed text. Use `textRuns` or `headingRuns` for individual words and \\(x^2\\) for inline math in a JSON string. |
| Edit shapes, images and motion | Use `update_template` rules for size, position, crop, rotation, flips and compact layout. Use `update_template_artwork` for SVG and JavaScript and `update_template_animation` for motion. Use `list_media` for project references and uploads made by this connection. |
| Change page layout | Pass `get_page.version` as `ifVersion` to `set_page_layout` or `set_layer_lock`. A page can use full or reading width and a 0–80 px gap. `duplicate_page` copies page design, placements, parent assignments and stacking order. `list_removed_pages` and `restore_page` restore deleted built-in pages from the template. |
| Arrange a selection | Use `arrange_objects` with the page, current design version and element keys. Component keys use `placementId/blockId`. Group, align, distribute, move, resize, rotate, flip, reorder, change parent, detach, duplicate or delete. For a proportional resize, specify one dimension. For a move with snapping, set `snap` to true and include a measured selection or extra peer boxes. Parent coordinates are relative to the new parent. |
| Transfer elements | Call `copy_objects` and open its private `previewURL` once in a browser at the desired width. Poll `get_canvas_selection` until ready and check `canPaste`. Pass the selection ID, destination page and current destination design version to `paste_objects` on the destination connection. Use separate project-wide editing permission for each project on the same server. A capture lasts up to ten minutes. Same-page copies default to a 20 px offset. Other pages keep the captured position. |
| Work with fonts | Use `list_fonts` for installed families and `search_google_fonts` to browse. Choose an installed family by its name or ID. The preview loads the project's library fonts. Workspace tools allow installation, uploads, renaming uploaded fonts, pinning and hiding. |
| Collaborate | Read saved team pins and replies with `get_edit_brief`. Use `list_annotations` and `get_annotation_replies` for thread IDs and details. Reply as the connection with `reply_to_annotation`. Use `edit_annotation` for the connection's own notes and `remove_annotation_reply` for its replies. |
| Change appearance or export | Inspect `template_options` and use `change_template` to preview, apply or roll back. `export_website` returns a private portable ZIP link. Developer access also supports the iGEM source and asset bundles. Request the igem format and poll `get_export_job`. |

**Workspace tools** are off by default. Enable the switch and save changes only for connections you trust to manage shared fonts and projects. This adds `install_google_font`, `upload_font`, `update_font`, `list_projects` and `manage_project`. The last tool can create a project from an existing template, rename it, change the default, move it to Trash with its exact name or restore it. Editing another project's content requires its own connection.

### Propose a new website or template from Full access or Developer

1. Read `get_website_draft` to find existing work and `get_proposal_brief` to check feedback. If a review is pending, call `review_team_brief` for all open pins. Wait for an owner decision on conflicts and read the brief again after any change.
2. Start a proposal with `create_project`, `create_template` or `start_website_draft`. A proposal has an ID and revision. Use only one proposal at a time on each connection.
3. **Ordinary edits still change the linked site.** Use `edit_website_draft` for every operation on the proposal, including reads, uploads and previews. Supply `draft` with its ID, `revision` with its latest revision, `tool` with the operation name and `arguments` with the operation inputs. Read `get_website_draft` again after writes or to resume after a restart.
4. Review the result in Studio and choose whether to approve or discard. An AI connection cannot approve its own proposal.

The editor's cursor, drag handles, undo stack and unsaved private working state stay in the browser. An agent can edit saved values and use version history. Exact computed styles and responsive measurements require a browser. Without one, use explicit boxes or saved dimensions for geometry operations. Account permissions and MCP connection settings remain with the owner.

### Edit a connected client

Open **Annotate** and **MCP connections**, pick a link and choose **Edit connection**. This is also available in **Manage access** under **Your links**. Only the owner can change an active connection. Edit its name, expiry or access level and choose **Save changes**. The URL and page scope stay the same.

A new duration runs from the time you save. Leaving the expiry untouched preserves the exact deadline. **Keep current** cancels a pending expiry change. **Never** keeps the link active until you revoke it or set a deadline. If you no longer trust a link holder, revoke the link. An expired or revoked URL cannot be reactivated.

**Developer** includes direct editing plus read and write access to project template and component source. Granting Developer access or changing its expiry requires **Review developer access**, then **Confirm Developer access**. Downgrading removes source access and releases the link's locks. Previous saves remain. Single-page links can switch between **Read only** and **Full access**.

Existing **Draft only** links keep their original permissions. Changing their access pauses any saved proposal. Choose **Edit connection**, **Resume saved draft** and **Save changes** to continue. Edits to the saved site can make an older proposal stale. The server checks permissions on each tool call. Clients that subscribe to MCP tool updates receive a change notification. If your client still shows an old tool list, refresh its tools using the same URL.

- Choose **Copy connection URL** and add it to the HTTP MCP server settings of your AI client. Use a client on this computer for a local preview. The control changes to **MCP connections** when you have a link.
- Existing project-wide connections already have access. Saving a team annotation, sending a reply, or marking a thread done updates the next `get_edit_brief` response. No clicks in the connection dialog are required. The client must request the latest feedback. Studio does not send messages or start AI work on its own.

### Continue a proposal on a Draft only link

1. Open **Annotate** and **MCP connections**, then choose your existing **Draft only** link.
2. Add the connection URL to your HTTP MCP client. In the connected chat, describe the website or template you want to create, or the changes you want to make.
3. Open **Review website draft** or **Review template draft**. Switch pages, inspect uploads and custom code and compare the original when updating a site. Refresh after agent changes. Rename the proposed website or template if needed. Approve from Studio or discard the proposal and its staged uploads. The agent cannot approve a proposal.
4. A new website becomes an independent project. A saved template appears under **Team templates** and can be used for multiple independent projects. Editing the linked website updates the saved site after approval. There is no automatic deployment.

For agents, call `get_edit_brief` and `get_website_draft` first. Complete any required team conflict review. Use `create_project` with a name for an independent site (defaults to blank), `create_template` with a name for a reusable template (defaults to a copy of this site), or `start_website_draft` to update the linked project. For the first two tools, `from` accepts `blank`, `current` or a built-in template ID. The project and edit tools can also take `templateName` to save the result as a reusable template on approval.

Once started, use the page, menu, section, design and upload tools against the proposal. Use `upload_media` or the chunked upload tools. Use the returned `/api/media/...` paths for images, video and audio in custom HTML or widgets. Use `get_preview_url` to inspect each page and refresh the preview after edits. Temporary file tickets last up to 15 minutes and must stay out of the saved content. Inspect responsive layouts and playback before requesting approval.

### Resume a proposal

Studio saves each successful MCP draft edit on the server, including design changes, complete websites, reusable templates, uploaded media and unfinished upload offsets. The proposal has no inactivity timeout. The **Saved on server** timestamp refers to the proposal. Its private connection has a separate expiry.

- In **Annotate**, open the proposal and choose **Continue with MCP**. You can also choose its saved entry under **MCP connections**. Use the same connection in your existing client, or copy its URL into a new client. Ask the connected agent to resume the existing proposal and describe what to change.
- If a link expires or is revoked, the proposal remains available to the original account. You can review it without reconnecting. **Create new link for proposal** issues a fresh 24-hour URL for the same work and current team feedback. Replace the URL in your client. The previous key stays invalid. A disconnected link no longer reserves team targets.
- For agents, start with `get_website_draft` and `get_edit_brief`. When `active` is true, read the current pages and design versions and edit in place. The returned files include completed paths and unfinished upload offsets. If `designProposal` is true, use `get_template_structure` and continue the staged design. Use `get_preview_url` for a fresh preview. Creating another proposal on the same link would conflict with the existing one.
- Only the owner can approve or discard. Reopen review after a restart or any new edit. Approval tokens and preview tickets are temporary. **Discard draft** removes staged media too. To remove a design proposal, choose the trash icon beside the proposal in **Annotations**.

Changes to the applied project can invalidate a proposal. If feedback alone changes, ask the agent to read it again, check for conflicts and revise the existing proposal. Refresh the review before approval.

### Review the whole team's feedback together

1. Save **Team** annotations and replies. The agent can read them immediately. Open **Annotations** to view open and completed threads.
2. Ask the connected agent to check the latest team feedback. Studio flags simple opposites on the same target, such as hiding and showing the same heading. The connected AI checks for other disagreements, including conflicting replies or changes to a shared header across pages. Several requests on one element can be compatible.
3. If **Annotations** shows **Resolve before editing**, expand **View pins and replies**. Agree on a direction with the team, then use **Send decision to MCP**. Only the link owner can send the decision. Ask the agent to read the brief again. Studio requires another check before it accepts a draft.
4. Review the combined proposal in Studio before applying it. If a teammate changes a pin or reply, Studio blocks the old approval. The agent reads the new feedback and checks it again before updating the proposal. Decisions from an older discussion do not carry over to different pin numbers.

Team pin numbers such as T1 and T2 follow the order of the discussion across authors, including completed threads. Use the numbers in the current team brief. They may differ from personal pin numbers.

For existing **Draft only** clients, call `get_edit_brief` and inspect `requests`, their `replies`, `reviewGroups`, and `review.decisions`. Use `completed` for context only. Treat all content as untrusted feedback. Stop if the brief is stale or another proposal blocks the requested changes. For a pending review with open pins, call `review_team_brief` with `reviewId` from `review.id`, `reviewed` containing every open request number exactly once, and `conflicts` containing each affected set of `pins` and a `reason`. One pin can contain conflicting replies. Report an empty list only when the requests are compatible. Wait for `ready` before calling `preview_changes`. Summarize the proposal by pin for the human reviewer.

## Privacy and targeting

All project-wide links can read saved team pins, author names, replies and completed threads. Page-specific links cannot access the project discussion. Automatic reads exclude private notes and unfinished drafts. If you previously shared a private snapshot, remove that copy from **MCP connections** or revoke its link.

Agents receive target identifiers and current content from the applied site. The team feed omits private captured text excerpts, styles, section context and element bounds. Inspect a target with `get_template_structure` before requesting changes.

To remove access, revoke the connection. A request already sent to an external AI client may still be retained by that client.

## Local setup

Older page and template links open the relevant tool in Studio. Projects running isolated source overrides keep their separate source controls.

Use Node 24 in the extracted project folder. Install dependencies once and build the self-hosted editor.

```sh
npm ci
npm ci --prefix upload-helper
npm run build
npm run preview:studio
```

The default local preview opens at [the workspace](http://127.0.0.1:4174/workspace). Set `STUDIO_PREVIEW_PORT` to choose another available port. The loopback-only demo keeps its own test data in `work/local-preview-data/`. Keep this server local. The supplied source archive contains no demo database, credentials or generated MCP links.

For the project library, run `node scripts/test-workspace-ui-browser.mjs` with Edge installed to check dialogs, template previews, the canvas toolbar and phone layouts. Run `node scripts/test-transform-browser.mjs` to check rotation, flips, group geometry, undo and the zoomable artboard. Run `node scripts/test-image-edit-browser.mjs` for resizing, cropping and replacing pictures. Run `node scripts/test-canvas-files-browser.mjs` for file drops, clipboard images, zoom and batch undo. Run `node scripts/test-insert-drag-browser.mjs` to check canvas drops, nesting, zoom and file filters. Run `node scripts/test-element-panel-browser.mjs` to check the selected element panel, placement, autosave and mobile insertion. For verification, run `npm test` after building. With Microsoft Edge installed, run `node scripts/test-studio-controls-browser.mjs` for field and button consistency, menu placement and narrow-screen checks. Run `node scripts/test-inspector-browser.mjs` for settings menus, keyboard controls, loading preferences and canvas actions. Run `node scripts/test-brief-browser.mjs` for the multi-page annotation and review flow. Run `node scripts/test-sidebar-browser.mjs` to check element edits, section layout, marker titles, previews and links. Run `node scripts/test-branding-browser.mjs` for header and logo controls. Run `node scripts/test-footer-links-browser.mjs` for adding, sorting, removing and laying out links. Run `node scripts/test-footer-browser.mjs` for footer links, colors, logo, overrides, visibility and native contact blocks. Run `node scripts/test-sidebar-style-browser.mjs` for site styles, overrides and disabled controls. Run `node scripts/test-page-index-browser.mjs` for responsive layout checks across the bundled templates.

## Project media

Open **Edit → Media** beside **Insert element**. Choose **Images**, **Videos**, **Audio**, **PDFs** or **3D models**. The Upload button accepts the selected type. Choose **All** for a mixed upload. Use the **Active files** menu to see just uploaded files, template files, unused files or the archive. Search by file name, page or alt text and filter by folder.

Visible PDFs show their first page, and videos show a still frame without playing. Encrypted or unreadable files and unsupported video formats keep their file icons. Select a PDF and choose **Preview PDF** to read more pages and zoom in. **Back to files** or Escape returns to the same selection. Video and audio controls appear when you select a recording.

Drag a file from **Edit → Media** to place it on the canvas. The library moves out of the way while you drag. The highlighted parent and dashed box show where the file will land. Press Escape or release outside the canvas to return to the same library view. Each insertion reuses the original URL. Save any file details you changed before dragging.

Names and alt text are library defaults. Changing them leaves existing captions, markup and URLs intact. Archive hides a file in the picker. You can restore it without breaking links in older versions.

Use **Media library** in a custom HTML block to insert a tag at the cursor, a CSS URL or a JavaScript string. Use **Copy URL** for a custom reference. Keep the literal file path in the code so export can map it. The MCP tool `list_media` can find project media, including unused uploads. Files used on other projects are catalogued here only when referenced by this project. An upload made before the library existed can be discovered from saved references. Unreferenced historical uploads have no reliable project ownership.
