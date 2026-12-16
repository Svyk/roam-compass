# Compass

Compass is a spatial navigator for a Roam graph. One page or block sits in the center, and everything connected to it sits around it. Click a neighbor and it becomes the center. The page you came from lands on the opposite side, so position keeps its meaning as you move.

Run **Compass: Open** from the command palette. It opens on the page in the main window, or today's daily note when the main window shows the daily notes log. **Compass: Focus page** centers the page in the main window. **Compass: Focus block** (palette or block context menu) centers the block under the cursor. Drag a block bullet from the sidebar or the page onto the map to center that block. **Compass: Mind Map**, **Compass: Facets** and **Compass: Wander** open straight into those modes.

## Three views

The same neighbors can be drawn three ways. Switch with the segmented control in the toolbar (`Compass | Mind Map | Facets`), in **Views and lenses**, with the canvas context menu, or from the command palette. Your choice is remembered.

| View | Shows | Use it to |
|---|---|---|
| **Compass** | One step in every direction: parents north, children south, friends west, challengers east | Read the context around a page and follow relationships |
| **Mind Map** | The center as the root of a tree, several generations deep, parents in a row above | Work on a hierarchy or an outline |
| **Facets** | The center's neighbors sorted into categories you define | Compare neighbors by status, type, role or a rule |

Clicking a node makes it the new center in every view. Double-click or Shift-click opens it in the right sidebar.

## Directions

| Side | What lands there |
|---|---|
| North, parents | Values of attributes in the Parents list. Pages that link to the center (linked references). The namespace parent. For a block, its page and parent block. For a daily note, its week and month pages; for a month page, its year page. |
| South, children | Values of attributes in the Children list, and of any attribute not listed anywhere. `[[Links]]` anywhere in the center's outline, nested bullets included. Namespace children. For a week page, its days with notes; for a month page, its weeks and days with notes; for a year page, its months. |
| West, friends | Friends list and Previous list. A page that links both ways. For a daily note, the nearest earlier day with notes (or the day before when Skip empty days is off) and the same date one year earlier (On this day). |
| East, challengers | Challengers list and Next list. For a daily note, the nearest later day with notes (or the day after when Skip empty days is off). |
| Far east, siblings | Other children of the center's parents: pages that share a typed parent, pages mentioned in the same block as the center, sibling blocks, the rest of a namespace. |

Seen from the other end, a relation flips: if `Parent:: [[Up]]` puts Up north of you, you sit south of Up. Friends and challengers stay on their side. Previous and Next swap.

A typed relation beats a plain link. A listed attribute beats an unlisted one. Two different claims about one neighbor, such as a link each way, put it west.

## Relations

Typed relations come from `Name::` attribute blocks, read by the rules of Roam's attribute model. Compass works on graphs that do not hold Roam's derived attribute records (harcs) yet, uses those records where they exist, and never writes `:harc`, `:entity/attrs`, or `:attr/proxy`.

```
Owner:: [[Jane]]
  Role:: Lead
Tags::
  [[urgent]]
  [[backend]]
roam/meta::
  Status:: Active
[[Project Apollo]]
  Reviewer:: [[Bob]]
```

- `Owner:: [[Jane]]` puts Jane south, since Owner is not in any list. Add Owner to a list in settings to move it.
- `Role:: Lead` nested under a relation becomes the edge label: `Owner · Role: Lead`.
- Several pages on one attribute are a bare `Name::` with each page in its own child block.
- Text values such as `Status:: Active` show as badges on the center card.
- Attributes tucked under `roam/meta::` (or any attribute page with `:attr/proxy`) belong to that block's parent page or block.
- Attributes nested under a block that holds only one reference (such as `[[Project Apollo]]` on a daily note) belong to the referenced page or block.
- `BT_attr*` (Better Tasks), `Aliases::` and `roam/*` show up but are never rewritten.

### Relation words

Open **Relation words** from **More** or the Compass command palette (`Alt+.`) to manage which attributes sit on which side, pair words, set display labels and descriptions, or mark an attribute **Not a relation**.

- **Sides and Not a relation.** Each row has eight chips: Parents, Children, Friends, Challengers, Previous, Next, Hidden, and Not a relation. One click saves and updates the map behind the panel. Marking a word **Not a relation** keeps it from placing neighbors; its values show as badges on the center card instead (with page titles for page values).
- **Usage scan.** Click **Scan graph** to count attribute usage across the graph and discover unassigned words. Scans only run on click, can be cancelled, and cache their result for the session; single-use words sort last.
- **Assign from the map.** Any neighbor reached through an unassigned attribute gets **Assign side…** in its node menu and in "Why is this here?", opening an inline chip row per unassigned word.
- **From Roam's editor.** Right-click any block and choose **Compass: Relation word…** to open the panel at that block's attribute. Run **Compass: Insert relation word** from Roam's command palette to insert `Word:: ` into an empty block, as a child block under a non-empty block (`Enter`), or onto the page inside `roam/meta::` when present (`Shift+Enter`).
- Read-only attributes (`BT_attr*`, `Aliases`, `roam/*`) appear with a lock mark so you can set their side and display label, and are never offered for writing.
- **Types tab & `Set type…`.** Switch to the **Types** tab in Relation words to inspect built-in read-only types (`daily`, `week`, `month`, `year`, `block`, `drawing`, `board`) and customize the Blueprint icon and hue of every user type (from the node type attribute, `Type::` by default). Click **Scan graph** to count every type in the graph; picking an icon or color saves to `compass-type-styles` and redraws the map immediately. Right-click any page node and choose **Set type…** to pick an existing type (most used first, filterable) or enter a new type; single-value type blocks are replaced in place, multi-value pages get an added value with a count notice, writes follow the graph's dominant form (`Type:: [[Page]]` vs `Type:: Text`, defaulting to page ref), and a toast offers **Undo** to restore the exact previous block text.

### Paired fields

Write `Name|Partner` in a role list to give each end of a relation its own word. With `Guide|Explains` in the Parents list, `Guide:: [[Handbook]]` is labelled "Guide" from the page and "Explains" from Handbook. Nothing is written to the other page. `Parent|Child` and `Previous|Next` are paired by default.

## Editing relations

Compass only ever edits the one `Name::` block behind an edge. Before writing it re-reads that block and stops if it changed.

- **Add.** Every way of adding a relation opens the same popover: click `+` on a side, press Ctrl/Cmd+Arrow, drag from an edge handle on the center card onto a side, drag one node onto another node (or onto the center), drop a Roam block bullet or same-graph Roam link onto a side, drag a pin or a trail strip item onto a side, choose **Add relation…** in any page or block node's menu, or choose **Add another relation…** in "Why is this here?".
  - The popover shows a live `Owner · word · Target` sentence with a **Swap** button that flips owner and target and switches the word to its paired word (or stays disabled when the word has no pair and is not symmetric). When the owner is an empty page and the word has a pair, the popover opens already swapped so the page with content holds the block; you can swap back.
  - Word chips offer every writable word assigned to that side, defaulting to the first word in your list (when a side has no words, **New word** opens inline with the side's classic name suggested). **All words** searches every side; **New word** adds a word to that side's setting and selects it.
  - When a target is not already supplied by a drag, search picks an existing page, **Create page**, or **Create drawing** (when Roam Plexus is loaded). Already-linked pairs block duplicate writes with the same word and note any other word linking them.
  - Choose where to write (**On the page** or **In today's note**, which reuses or creates a top-level `[[Owner]]` or `((uid))` block on today's daily page) and what happens after saving (**Stay**, **Go there**, or **Open in sidebar**, remembered for the session). If a filter hides the newly added node, the status bar offers **Show** to clear the Quick Filter.
  - Writes respect the existing block's shape: a references-only tail gets the new link inline, a blank tail with value children gets a new child block last, a blank tail with no value children gets the link inline, and a text tail is left alone with a new `Name::` block right after it. New blocks go inside `roam/meta::` when present, else last on the page.
- **Move.** Drag a node connected by a typed relation to another side, or use its context menu. A block that holds only that value is renamed in place and nested labels stay. A block with several values gets the moved value in a new attribute block right after it. The new attribute is the first name in that side's list.
- **Unlink.** In "Why is this here?" (click an edge, or the node's context menu), Unlink removes that one value after a confirmation that shows exactly what goes. Other blocks that connect the two pages stay.
- **Flip owner.** Moves the declaration to the other page with the inverse field: `Parent:: [[B]]` on A becomes `Child:: [[A]]` on B. The dialog shows the relation now and after saving. The new block is written first, then the old one is removed.
- A block with nested content other than relation labels is never deleted. Compass opens it for you instead.
- Dragging a plain link or a mention never rewrites prose; Compass opens the block that makes the link.

## Peek: read and edit on the map

Open any page or block in a floating Roam editor card without leaving the map (available when Roam's `ui.components` API is present; hidden otherwise).

- **Open.** Click the small open button on a hovered or selected page or block node, press `Space` on a selected node (when no type-to-select phrase is in progress), click **Peek** on the center card, or choose **Peek** from a node's context menu. Drawings and boards do not offer Peek.
- **Move, resize and pin.** The card opens beside its node without covering it, defaults to 420 × 480 px (never larger than the overlay minus 24 px), and stays inside the overlay when dragged by its header, resized from the bottom-right corner, or when the overlay resizes. Size and position are remembered for the session. The header shows the node's type icon, plain title, **Keep open** (keeps the card across center changes), **Center this**, **Open in sidebar**, and **Close**.
- **Keyboard and editing.** While focus is inside the card, Compass handles no typing, navigation, shortcut, wheel, or pan events; everything goes straight to Roam. In an editor, the first `Esc` belongs to Roam and the second `Esc` closes the card (never Compass), returning focus to the map. Edits refresh the map 600 ms after the last input.
- **Open block from "Why is this here?".** When a Peek card is open, clicking **Open block** on a source block opens it zoomed inside the card; when no card is open, it opens in the right sidebar as before.
- **Node menu additions.** Page and block menus add **Peek**, **Copy link** (`[[Title]]` for pages, `((uid))` for blocks), **Rename…** (inline rename on non-daily pages; refuses empty or existing titles and checks that the title updated), and **Wander from here** (centers that node and starts Wander). Deleting a page is not offered.

## Mind Map

- Children, parents, friends and challengers all follow Compass's directions, so both views agree.
- A chevron folds or unfolds any branch: children grow in the tree direction, parents grow further up, and friends and challengers grow further out on their side. `Alt+Enter` toggles the selected node. The 300-node cap and the generations setting bound the tree.
- **Expand one generation** and **Collapse one generation** are in the canvas context menu and the command palette.
- A page that appears more than once carries a **Repeated** caption under its card and is drawn dashed with ↺ at later appearances. Hovering or selecting any copy highlights every copy. Only the first appearance unfolds; later copies show a jump control that scrolls to the first.
- Relations between two visible nodes that are not tree edges draw as thin lines behind the tree in the side hue of the relation when **Cross-links** (`compass-cross-links`) is on, capped at 200 lines with a quiet count.
- The tree grows right, left or to both sides (Mind Map direction). It opens two generations deep by default (Mind Map generations).

## Facets

Facets sorts the center's direct neighbors into labelled areas. It rearranges what is already connected and never scans the graph.

Three presets are built in:

| Preset | Sorts by |
|---|---|
| Local roles | The relationship each neighbor has to the center, using the same side hues as Compass |
| By type | Each page's value for the Node type attribute (`Type::` by default) |
| Status board | Each page's `Status::` value |

Neighbors that match no category go to **Unassigned**. Neighbors that match more than one go to **Conflicting**.

A preset is JSON: a source (`attribute`, `type`, `role`, `kind` or `rule`), two to seven categories with the values they match, a layout (`circular`, `concentric`, `horizontal`, `vertical` or `quadrants`), and optional `sizes` and `flow`. Duplicate a built-in to start. **Copy prompt** puts a schema-driven prompt (with your session's relation words, sides, and types) on the clipboard; **Paste** extracts JSON from the clipboard (or a fallback text box if clipboard read is blocked), previews name, match rules, and validation errors, and offers **Replace** or **Keep both** on a name clash before saving. A pasted preset opens in the same form as any other. Copy JSON and Import also move presets between graphs.

- **Preset editor.** The gear on the canvas opens a form to configure a preset without writing JSON: name, source (`attribute`, `type`, `role`, `kind` or `rule`), categories (label, values, eight hue swatches, drag to reorder, delete, **Add category**), layout (`circular`, `concentric`, `horizontal`, `vertical` or `quadrants`), center position, and unmatched neighbors. For an attribute source, the values field suggests values present on current neighbors. Switch **Edit as JSON** to view or edit the same preset as JSON; Copy JSON and Import move presets between graphs.
- **Drag to set a value.** In a writable `attribute` preset, drag a neighbor card into another category to set that attribute on the neighbor's page to the category's first value. Compass confirms with the page title and the block before and after, preserves page references vs plain text, moves only the dragged value on multi-value blocks, re-reads right before writing, checks the read-back, and offers **Undo** in a toast. Blocks whose tail mixes text and references are never touched, and read-only attributes (`BT_attr*`, `Aliases`, `roam/*`) and `role`/`kind`/`rule`/`type` presets never offer drag.
- **Category size.** Drag a category's border to resize it. Sizes are saved per preset; double-click a border to reset.
- **Flow arrows.** Turn on **Show order** in the preset form (stored in `flow`) to draw neutral arrows from each category to the next without crossing cards, with optional step captions between rows.
- **Per-category filter.** A crowded category scrolls inside its area and shows a quiet `N of M` header. Click the header to filter that category by keyword (same matching as Quick Filter; `Esc` clears).

## Views and lenses

The **Views and lenses** panel holds the view switch and the filters. Filters and lenses change what is drawn, never the graph, and they only act on pages already on the map.

- **Quick Filter.** A keyword, the kind toggles (Pages, Blocks, Drawings, Regions), and one toggle per type found on the map. It resets when Compass closes.
- **After filtering.** Keep layout leaves the surviving nodes where they were. Reflow closes the gaps.
- **Lenses.** A saved rule that shows, hides or colors matching nodes. Conditions test the title, kind, type, any attribute, or the relationship (role, side, typed or plain, label). Enable several at once. **Copy prompt** copies a schema-driven AI prompt (with your session's relation words, sides, and types); **Paste** previews the pasted JSON and any validation errors before saving (with **Replace** or **Keep both** on name clashes). Copy JSON and Import share lenses between graphs.

## Colors and icons

Compass separates directions from page types so busy maps stay readable in both light and dark themes:

- **Directions use side hues.** Typed edges and small-caps side labels carry a colorblind-safe side palette: Parents (blue), Children (teal), Friends (purple), Challengers (orange), and Previous/Next (amber). Plain links draw as dashed grey lines, structural edges (namespaces, computed time links, block parents) as solid grey lines, and siblings as dotted grey arcs.
- **Types use icons and a 3 px leading bar.** Every node card shows a Blueprint icon: built-in icons for daily notes, periodic week/month/year pages, tasks (checkbox), blocks, drawings, boards, and groups, or a document icon for ordinary pages. A page with a `Type::` value gets a deterministic 3 px hue bar on its leading edge and a tinted type chip on the center card; the same type always gets the same hue across Compass, Mind Map, and Facets. Untyped pages stay neutral. Empty pages show a dashed border with a subtle diagonal hatch.
- **Custom type styles.** Style your own types in Relation words > Types: pick a Blueprint icon and one of eight hues (`blue`, `teal`, `green`, `amber`, `orange`, `red`, `purple`, `grey`) per type. The choices save as you make them and redraw the map at once. There is no JSON setting to edit.

## Reading a busy map

- **Show switches.** In **Views and lenses**, the **Show** group toggles **Plain links**, **Mentions**, **Siblings**, **Cross-links**, **Empty pages**, **Blocks**, **Drawings**, **Boards**, and **Done tasks**, with **All** and **None** shortcuts and a **Plain links side** switch (`Children` or `Friends`). Each switch reads and writes the same setting as Depot Settings.
- **Scrolling stacks.** When a side has more neighbors than **Nodes per side**, it becomes a scrolling stack instead of pushing the map off screen. Scroll inside a stack with the wheel or trackpad without zooming the map, or move through the whole side with Arrow keys, PageUp, and PageDown. Scrolling reads nothing from Roam. A stack uses the same cards, gaps, columns and widths as the layout options, so it changes with **Layout**. Each edge word shows once, on the first card that has it. Click the quiet count header (`12 of 87`) to filter that side only by title, alias, or label (`4 of 87 match`; Esc clears and closes). Facets categories use the same header and filter. Drag the outer edge of a stack to show more rows (west, east, siblings) or columns (north, south); double-click the handle to reset. **Show all** stays underneath when you want every card laid out at once.
- **Hide here.** Choose **Hide here** in any neighbor's node menu or edge menu to take that page off the map for the current center only, in all three views. Nothing is written to your graph. **Views and lenses** lists **Hidden here (N)** with **Show** on each title and **Show all**; that list is the way back.
- **Edge menu and colors.** Left-click an edge to open "Why is this here?". Right-click an edge (or press `ContextMenu` / `Shift+F10` on a focused edge) for **Why is this here?**, **Unlink** (for writable typed relations), and **Hide here**. Relation word colors tint both the edge line and its label; relationship-scoped Style lenses color matching edge lines and labels and take precedence over word color and side hue.
- **Neighbor counts and honest totals.** Hovering a neighbor for 400 ms or selecting it shows its non-zero neighbor counts on its four sides outside the card box with no layout shift. Each page is read once and the answer is kept for the session. Roam returns at most 1,000 backlinks of a page. When a center hits that cap, a quiet line under the center card shows the true total (`Showing 1,000 of 34,772 links to this page`), and a side that holds only those backlinks reads "… loaded" next to its count. A block with more than 1,000 children shows all of them. A center with more than 1,000 links shows a quiet "loaded" note on every side that may be incomplete. Every count uses one format: `1,234`, `12 of 1,234`, `Show all 1,234`.
- **Menus.** The node menu and the edge menu are the same in all three views. Items run in one order: open (Focus here, Peek, sidebar, boards, Why is this here?), relations, type, visibility (Hide here), copy, then Rename… and Wander from here. A rule separates the groups, every item has an icon, and no label repeats.
- **Toolbar.** The bar groups navigation, search, the segmented view switch (`Compass | Mind Map | Facets`), view filters and **Layout** (density: Compact / Regular / Roomy, parent columns 1–6, child columns 1–8, node width 120–300 px, wrap labels to two lines, curved or straight edges, Flip East–West, One-sided layout, Trackpad navigation, per-control reset, and **Reset all**), display toggles (**Labels** to switch between `Name::` aliases and page titles, and **Sidecar**), and canvas tools (**Pin**, **Outline**, **Group**, **Expanded**, **Footprints**). When Compass is narrower than 720 px, middle controls fold into **More**.
- **Center card.** The center card shows its type chip and reveals **Outline** (and **Peek**, when installed) in its top-right corner on hover or keyboard focus.
- **Group** folds neighbors of the same type into one named group on each side, with a count. Click a group to unfold it. Each newly centered page starts folded.
- **Expanded** shows each neighbor's own children under it, one level further out.
- **Outline** expands the center into its blocks. Edges leave the card at the block that holds the link. Click a block to center it.
- **Side labels and zoom.** Each side shows a small-caps name and count (or `X of Y` while a filter is active) with a paper backing so it stays readable when panned over cards or edges. Click `?` in the bar or press `Alt+?` to open **How Compass works**, which also opens once on first run in a graph. Corner `−`, `+`, and **Fit** buttons sit beside **Zen** and **Full** at the bottom right.
- **Edges and hover.** Overlapping or card-covered edge labels hide automatically and reveal on hover; hovering any edge shows a floating tooltip (`Relation · declared on Page · N blocks` or `Plain link from Page`). Hovering a neighbor highlights its edges and keeps the center, cross-link peers, and expanded parents or children lit while dimming the rest (configurable under **Hover dimming**: Always, Hold Alt, or Never). Hovering the center dims nothing. Hold Ctrl or Cmd for a drawing thumbnail.
- **Inline markup.** Block references (`((uid))`) in labels show the referenced block's text with a dotted underline, resolved up to two levels. SmartBlock buttons render as inline chips.
- **Flip East–West** puts friends on the right and challengers on the left. **One-sided layout** puts both in one list on the left. Meanings do not change.

## Finding your way back

- **Back** and **Forward** step through this session's centers.
- **Footprints and trail strip.** **Footprints** lists every stop since the extension loaded, newest first, repeats included; choose one to go there, copy as Markdown, or **Start here** to trim it to the current page. Along the bottom edge of the overlay, the **Trail strip** (`compass-trail-strip`, on by default) shows the same session trail de-duplicated (newest first, revisiting moves a page to the front) with type icons, current-center highlight, and a quiet `+N` button that opens Footprints; click any item to center it, or drag an item onto a side or node to open the Add Relation popover.
- **Pins** keep pages in a row under the bar. Today is pinned by default; This week and This month are settings. A periodic page that does not exist yet is created only after you confirm. Drag a pin, or use Move left and Move right in its context menu, to reorder.
- The search box (Cmd/Ctrl+F) finds any page. With the box empty it lists pins, today and recently edited pages.

## Daily notes and time

Time navigation is computed from what the graph already holds; nothing is written into your notes unless you explicitly confirm creating a missing page.

- **Calendar.** A calendar button sits at the start of the pin row (`Alt+C`). It opens a month grid with week numbers on the left, a filled dot under days that have notes, a hollow dot under empty days that are referenced somewhere (such as days with reminders), a ring on today, and the centered day filled. Use arrow keys to move by day, PageUp and PageDown to change month, Home to jump to today, Enter to center a day, and Esc to close. Clicking a week number or the month title opens that week or month page under your configured title patterns. A day, week or month page that does not exist yet goes through the inline confirmation chip before it is created.
- **Skip empty days.** On a daily note, west jumps to the nearest earlier daily page with notes and east to the nearest later one, labelled "Yesterday", "Tomorrow", "5 days earlier", or "12 days later". Turn **Skip empty days** off in settings for strict adjacent dates.
- **Week, month and year pages.** A daily note shows its week page ("Week") and month page ("Month") as parents when those pages exist. A week page lists its days with notes as children in date order. A month page shows its four-digit year page as a parent and its weeks followed by its days with notes as children. A year page lists its existing months as children.
- **On this day.** A daily note shows the same date one year earlier as a friend labelled "A year ago" when that page has notes. Turn **On this day** off in settings to hide it.
- **Reminders and tasks.** Any block carrying a relation to a date (such as `Due on:: [[March 27th, 2026]]` or Better Tasks' `BT_attrDue:: [[March 27th, 2026]]`) appears on that date's map as a block node on the side its word is assigned to, with its `{{[[TODO]]}}` or `{{[[DONE]]}}` macro replaced by a checkbox icon. Completed (`{{[[DONE]]}}`) task blocks stay hidden everywhere unless **Done tasks** is turned on.
- **Link to a day with notes.** Daily page menus offer **Link to previous day with notes…** and **Link to next day with notes…**, opening the Add relation popover pre-filled with the nearest day that has notes.

## Keyboard

Selection is the focused node. Arrows move it without changing the center.

| Keys | Action |
|---|---|
| Arrow keys | Move the selection across the map |
| Alt+Arrow | Jump to the area in that direction |
| Alt+0 | Select the center |
| Enter | Center the selected node |
| Space | Peek at the selected node (outside a type-to-select phrase) |
| Shift+Enter | Open it in the sidebar |
| Ctrl/Cmd+Enter | Open it in the main window |
| Type letters | Select a visible node by name; Tab and Shift+Tab cycle matches |
| Backspace, Shift+Backspace | Back, Forward |
| Alt+Left, Alt+Right | Back, Forward from the center |
| Ctrl/Cmd+Arrow | Add a parent, child, friend or challenger to the center |
| Alt+P | Pin or unpin |
| Alt+B, Alt+C, Alt+H | Open pins, open calendar, open Footprints |
| Alt+M | The selected node's menu |
| Alt+/ or Ctrl/Cmd+F | Search |
| Alt+Enter | Fold or unfold the selected branch in Mind Map |
| Alt+. | Command palette |
| Alt+? | How Compass works and keyboard shortcuts |
| Esc | Close one layer, innermost first: a drag or resize, the peek card while focus is inside it, a menu, popover or dialog (including a filter field being typed in), the peek card if focus is elsewhere, a panel, then Zen, full screen or Wander, an applied filter, then Compass |

The command palette lists every action available right now. Type to filter, Enter to run.

## Zen, fullscreen and Wander

- **Zen** hides the bar and the pin row. **Fullscreen** covers the left and right sidebars too. Both keep your selection and manual pan or zoom, and refit automatically if you have not moved the camera. The controls sit at the bottom right.
- **Wander** walks from page to page on its own, 3 to 15 seconds per move, so old notes come back into view. Anything you do pauses it. It only visits nodes that are drawn, so filters steer it.

## Export

Right-click empty canvas, or open **More**.

| Export | Result |
|---|---|
| Outline as Markdown | The map as nested bullets with real `[[page]]` and `((block))` links. Paste it into Roam. |
| Breadcrumbs as Markdown | The Footprints trail, newest first |
| Image | A PNG of the whole canvas or the visible part, at 1×, 2× or 3×, with an optional transparent background |
| Interactive map (HTML) | One self-contained offline HTML file with Compass, Mind Map, and Facets read-only |

### Interactive export

**Export interactive map (HTML)** saves one local HTML file that anyone can open in a browser to explore the chosen pages read-only in Compass, Mind Map, and Facets. Compass uploads nothing; the saved file enforces a strict Content Security Policy (`default-src 'none'`) and makes no network requests.

- **What the file contains:** the pages you ticked in Review (title, type, and the page's alias only when you tick `Name`; the type stays as a plain name when the type's own page is not ticked, and Review shows it as the type tag), the links between those pages, the relation attributes between them, the attribute values you ticked in the attribute list (empty by default), page text only when you turn it on (off by default), and the shipped lenses and Facets presets. It also holds your layout and display settings (density, columns, node width, edge style, labels) and the Hide here pairs where both pages are exported. Settings are pruned to what the exported pages use: the default relation words and role lists, plus a word of yours only when an exported relation uses it. The reader includes search, back and forward, the calendar when daily pages were exported, light/dark/automatic theme, and a URL hash (`#page=...&view=...`) so a link reopens at the same page and view.
- **What the file never contains:** pages you did not tick, or links to them (only a quiet count such as "3 links to pages not included" remains, and references to them in exported text or labels become `(not included)`); attributes on your Hidden list, whether as relations, labels, page attributes or text; text values of attributes you did not tick, relation labels included; task attributes (`BT_attr*`), `Aliases` and `roam/*` attributes unless you tick them; your own lenses and Facets presets; your trail; relation words you do not use in the exported pages, with their descriptions; type styles for types no exported page has; uploaded files (Roam upload links in exported text become `(file not included)`); and pasted Roam addresses, which carry the graph name (they become `(not included)`). Daily pages are off by default, and exports are bounded to 5,000 pages and 20 MB.
- **Hidden pages.** The Map scope follows what is drawn, so a page you hid here is not collected. The other scopes can reach it, and then its Hide here pair goes into the file when both pages are exported.
- **Read-only reader.** The file has no add, peek, rename, type, pin, sidebar, board, drawing, scan or export action. Menus list only what reads. The trail strip cannot be dragged, and Facets cards cannot be dragged or resized.
- **Review before saving:** the five-step panel (Scope, What goes in, Review, Reader, Save) keeps **Export** disabled until you have inspected the Review list, and re-disables it whenever you change Scope or What goes in.

## With Plexus

Compass works with Roam Plexus (regions and tools for Roam's Excalidraw drawings) and Plexus Diagram (whiteboards). Each part below appears only when that extension is loaded.

### Plexus Diagram boards

- Boards that hold this page sit on the west with a thumbnail, labelled On board. Boards that live on this page are labelled Board on this page. Boards appear a moment after the map is drawn. Click a board to show its cards. Right-click a card and choose Open on board to open that board and pulse the card.
- A board's menu lists its saved views. Choose one to open the board framed on that view.
- **Add to board…** on any page or block node, or the center, puts that page on a board you pick. A board that already holds it is marked.
- **Send map to board…** (More, or right-click the canvas, in the Compass view) puts the center and its neighbors on a board in the same arrangement. With Plexus Diagram's board API (Plexus Diagram after 3.41.0) the cards go in a new section titled after the center, with arrows labelled by relation, as one undo step for the cards and one for the arrows. With an older Plexus Diagram, Compass places loose cards, one undo step each, up to 20.
- Boards refresh in Compass while it is open when a board changes or Plexus Diagram loads.
- Opening a board in the main window closes Compass so the board is visible.
- The Boards setting turns all of this off.

### Roam Plexus drawings

- Drawings and regions show thumbnails and open through Roam Plexus.
- Drawing blocks on the center page appear on the south, labelled Drawing on this page.
- **Draw this map…** (More, or right-click the canvas) makes a new drawing on the center page from what is on the canvas, in any view: a box per node, arrows labelled by relation, Mind Map links, and one frame per Facets category. With Write page links on, boxes carry `[[links]]` you can Cmd-click, and the drawing then shows up as related on those pages. Compass closes and the drawing opens.

### From the other side

- In Plexus Diagram, a card's menu has Open in Compass and, with Plexus Diagram after 3.41.0, Expand with Compass, which places the card's Compass neighbors around it with labelled arrows.
- In Roam Plexus, Show in Compass in the command list and the block menus opens the drawing, the focused block or the page in Compass, and Alt+Cmd-click on a link in a drawing opens that link in Compass (Roam Plexus after 0.33.1).

## Settings

The Depot settings panel lists settings in six groups: Relation words, Show on the map, Layout and views, Navigation, Calendar and pins, and Mind Map and Wander. Eight settings are edited through Compass itself and are not listed there: Facets presets and the chosen preset, lenses, relation words, type styles, side sizes, Hide here lists, and the first-run flag.

- **Relations.** Manage sides, paired words, labels, descriptions and Not a relation in the **Relation words** panel (More → Relation words). The comma-separated role lists and Hidden in Depot settings still work and stay in sync.
- **Types.** Node type attribute names the attribute that gives a page its type (`Type` by default). Grouping, lenses, Facets, and node hue bars use it. Icons and hues for your types are set in Relation words > Types, not in the Depot settings panel.
- **View.** Canvas view, Mind Map direction and generations.
- **Layout.** Density (`compass-layout-density`), Parent columns (`compass-layout-north-columns`), Child columns (`compass-layout-south-columns`), Node width (`compass-layout-node-width`), Wrap node labels (`compass-layout-wrap`), Edge style (`compass-layout-edges`), Group, Expanded, Flip East–West, One-sided layout, Reflow when filtering, Nodes per side, Sort nodes, Plain links side (`Children` or `Friends`), plus saved stack sizes (`compass-side-sizes`) and per-center hidden neighbors (`compass-hidden-here`).
- **Navigation.** Trail strip (`compass-trail-strip`), Trackpad navigation (scroll pans, pinch zooms), Follow main window, Wander pace, Hover dimming (Always, Hold Alt, Never), Skip empty days, On this day.
- **Pins.** Calendar button, Pin Today, Pin This week, Pin This month, the week and month page title patterns, and the first day of the week.
- **Switches** for Name:: labels, plain links, mentions, siblings, empty pages, blocks, text badges, the sidecar, the outline, drawings, boards, related drawings, cross links and done tasks.

The **Sidecar** setting keeps the center open in the right sidebar. Compass only closes sidebar windows it opened.

## For scripts and other extensions

`window.RoamCompass` is a frozen object. `apiVersion` is 2. Nothing in it writes to the graph. `roam-compass:ready` and `roam-compass:unload` fire on load and unload.

| Member | Does |
|---|---|
| `focus(uid)`, `open(uid, { sidecar })`, `focusBlock(uid)` | Center a page or block |
| `isOpen()`, `isAvailable()` | State |
| `version` | The extension version Roam reports. A URL install reports `DEV` |
| `build` | The version baked into the running bundle |
| `ontology()` | The role lists, pairs, hidden attributes and the type attribute |
| `neighborhood(uid)` | The neighbors of any page or block with role, side, label and evidence |
| `search(text, limit)` | Page titles, ranked |
| `canvas()` | Whether Compass is open, the center, the view, the preset, whether Zen is on, and the trail |
| `setView(view, preset)` | Switch to `compass`, `mindmap` or `facets` |
| `trail()` | The visit trail, newest first |
| `commands()`, `run(id)` | List and run Compass commands |

## Install

Install Compass from its GitHub Pages URL:

`https://svyk.github.io/roam-compass/`

Include `https://` and the trailing slash. Do not append `/extension.js`. Do not paste the github.com repository page. In Roam, add that URL under **Settings → Roam Depot → Developer Extensions**.

To see which build runs, type `window.RoamCompass.build` in the browser console, or read the `[compass] Loaded v…` line Compass logs when it starts. Roam reports `DEV` as the version of an extension installed by URL, so `window.RoamCompass.version` cannot tell builds apart.

## License

[MIT](LICENSE)
