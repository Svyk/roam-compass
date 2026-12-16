# Changelog

All notable changes to this project follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.3.2] - 2026-12-15

### Fixed

- Board thumbnails are fetched after the map is drawn and kept while Compass is open, so drawing a page with boards, and coming back to it, no longer waits for them. A board's hover preview is reused.

## [1.3.1] - 2026-12-15

### Fixed

- The map no longer waits for board lookups before it is drawn. Boards for the page appear a moment after the map, and expanding, hiding or coming back to a page reuses the result.

## [1.3.0] - 2026-12-15

### Added

#### Toolbar and layout

- A view switch in the toolbar (`Compass | Mind Map | Facets`), a **Labels** toggle and a **Sidecar** toggle. Under 720 px the middle controls fold into **More**. Corner `−` and `+` buttons zoom the map.
- A **Layout** popover with density (compact, regular, roomy), parent columns (1 to 6), child columns (1 to 8), node width (120 to 300 px), two-line labels and curved or straight edges. Each control has its own reset, and **Reset all** returns every option to its default. The settings are `compass-layout-density`, `compass-layout-north-columns`, `compass-layout-south-columns`, `compass-layout-node-width`, `compass-layout-wrap` and `compass-layout-edges`.
- Side hues and type hues that stay apart for people with color blindness, in light and dark themes.
- Node icons: a Blueprint icon for daily, week, month and year pages, blocks, drawings, boards, groups and ordinary pages, and a 3 px hue bar on the leading edge of a typed page. Icons and bars show in all three views, in pins, in search results and in Footprints. Empty pages draw with a dashed border.
- Edge tooltips (`Relation · declared on Page · N blocks` or `Plain link from Page`). Edge labels that overlap or sit under a card hide until hover. **Hover dimming** (`compass-hover-dim`) is always, while Alt is held, or never.
- The center card shows its type and offers **Outline** and **Peek** on hover or focus.

#### Relation words and types

- **Relation words** (More, or the command palette): sides, paired words, display labels, descriptions, colors and new words in one table. **Scan graph** counts usage on demand and can be cancelled. Words used once sort last. Read-only attributes show a lock mark.
- **Not a relation**: such an attribute places no neighbors. Its values show as badges on the center card.
- **Assign side…** in a node's menu and in "Why is this here?" for neighbors reached through a word with no side yet.
- **Compass: Relation word…** in the block menu opens the panel at that block's attribute. **Compass: Insert relation word** in Roam's command palette inserts `Word:: ` in an empty block, as a child block (`Enter`), or in `roam/meta::` (`Shift+Enter`).
- A **Types** tab in Relation words (`Type | Uses | Icon | Color`). Built-in types are listed read-only. For your types, choose one of 48 icons and one of eight hues. Choices save to `compass-type-styles` and redraw the map at once.
- **Set type…** in a page node's menu: pick a type in use, or add a new one. Compass writes it in the form the graph already uses, replaces a single value in place, adds to several values ("Added. This page now has 3 types.") and offers **Undo**.

#### Adding relations

- One **Add relation** popover with a live `Owner · word · Target` sentence, **Swap**, word chips for the side, an **All words** search, **New word**, a choice of **On the page** or **In today's note**, and **Stay**, **Go there** or **Open in sidebar** after saving. A **Show** button appears when a filter hides the new node.
- Ways in: `+` on a side, Ctrl/Cmd+Arrow, an edge handle on the center card, dragging a node onto another node or the center, dropping a Roam block bullet or a page link onto a side, dragging a pin onto a side, dragging a trail strip item onto a side or a node, **Add relation…** in a node's menu, and **Add another relation…** in "Why is this here?".
- A trail drop fills in the owner, the target and the side, and writes nothing until you confirm.

#### Daily notes and time

- A calendar (`Alt+C`, `compass-calendar`) at the start of the pin row. It shows week numbers, a filled dot for days with notes, a hollow dot for days only referenced, today and the centered day. A missing day, week or month page is created only after you confirm.
- **Skip empty days** (`compass-skip-empty-days`, on by default): west and east on a daily note jump to the nearest earlier and later days with notes, labelled "Yesterday", "Tomorrow", "5 days earlier" or "12 days later".
- Week, month and year pages link to each other and to the days with notes.
- **On this day** (`compass-on-this-day`, on by default): the same date a year earlier, labelled "A year ago", when it has notes.
- Task blocks show a checkbox and appear on the day a reminder (`Due on::`, `BT_attrDue::`) names. **Done tasks** (`compass-done-tasks`, off by default) shows completed ones.
- **Link to previous day with notes…** and **Link to next day with notes…** in a daily page's menu.

#### Reading a busy map

- **Show** switches in **Views and lenses**: Plain links, Mentions, Siblings, Cross-links, Empty pages, Blocks, Drawings, Boards and Done tasks, with **All** and **None**, and **Plain links side** (`children` or `friends`).
- A side with more neighbors than **Nodes per side** becomes a scrolling stack. The wheel scrolls it without zooming the map, and Arrow, PageUp and PageDown keys move through it. The stack's header (`12 of 87`) opens a filter for that side (`4 of 87 match`, `Esc` clears). Drag the outer edge to show more rows or columns (`compass-side-sizes`) and double-click it to reset. Scrolling reads nothing from Roam.
- A stacked side shows each edge word once.
- **Hide here** in a node or edge menu removes the neighbor from the map in every view for this center, and writes nothing to the graph. **Views and lenses** lists **Hidden here (N)** with **Show** and **Show all** (`compass-hidden-here`, up to 200 centers and 500 pages per center).
- An edge menu (right-click, `ContextMenu` or `Shift+F10`) with **Why is this here?**, **Unlink** and **Hide here**.
- Relation word colors tint edge lines and labels. A Style lens on a relationship beats the word color, which beats the side hue.
- Neighbor counts on the four sides of a card after a 400 ms hover or on selection. One light read per card, cached for the session.
- Honest totals. A center with more backlinks than Roam returns shows `Showing 1,000 of N links to this page` under its card, and a side that holds only those loaded backlinks reads "… loaded". Counts read the same everywhere: `1,234`, `12 of 1,234`, `Show all 1,234`.

#### Peek

- A floating, draggable, resizable Roam editor beside a page or block. Open it with the open button on a hovered or selected node, `Space` on the selected node (when no type-to-select phrase is in progress), **Peek** on the center card, or **Peek** in a node menu. It works in all three views.
- The header shows the type icon and title, **Keep open**, **Center this**, **Open in sidebar** and **Close**. The card stays inside the overlay and remembers its size and position for the session. Edits refresh the map 600 ms after the last input.
- While focus is in the card, Compass takes no typing, shortcut, wheel or pan. In an editor the first `Esc` is Roam's and the second closes the card.
- **Open block** in "Why is this here?" opens the block in the card when it is open, and in the sidebar when it is not.
- Node menus add **Copy link** (`[[Title]]` or `((uid))`), **Rename…** on pages other than daily notes, and **Wander from here**.

#### Menus, keys and settings

- One node menu and one edge menu in every view, in one order: open, relations, type, visibility, copy, more. Each item has an icon, a rule separates the groups, and no label repeats.
- One `Esc` closes one layer, innermost first: a drag or resize, the peek card while focus is inside it, a menu, popover or dialog, the peek card if focus is elsewhere, a panel, then Zen, full screen or Wander, an applied filter, then Compass. Compass listens to the keyboard only while it is open.
- The settings panel is in six groups: Relation words, Show on the map, Layout and views, Navigation, Calendar and pins, and Mind Map and Wander. Eight settings that the interface edits itself (Facets presets, lenses, relation words, type styles, side sizes, hidden-here lists and the first-run flag) are not listed there.

#### Trail

- A **trail strip** along the bottom edge (`compass-trail-strip`, on by default). It lists the session's pages, newest first, once each, with type icons and the current center marked. A quiet `+N` opens Footprints. Click an item to center it, or drag it onto a side or a node to add a relation.

#### Facets

- A preset form editor: name, source, attribute (with values from the neighbors), categories (label, values, eight hues, reorder, delete, **Add category**), layout, center position, unmatched neighbors and **Show order**. **Edit as JSON** shows the same preset and round-trips valid edits.
- Drag a neighbor card into another category of a writable `attribute` preset to set that attribute. Compass shows the page and the block before and after, keeps page references and text as they were, moves only the dragged value of a multi-value block, refuses a value written inside a sentence, re-reads before writing, checks the result and offers **Undo**.
- Drag a category border to resize it (saved per preset, double-click resets). **Show order** draws arrows with captions between categories. A crowded category scrolls and has the same filter header as a stacked side.
- **Copy prompt** and **Paste** for lenses and Facets presets. The prompt carries the schema, worked examples and your relation words, sides and types. Paste extracts the first JSON (fenced blocks too), previews name, matches and errors, saves nothing until **Add**, and offers **Replace** or **Keep both** on a name clash.

#### Mind Map

- Unfold in every direction: children grow along the tree, parents further up, friends and challengers further out on their side. The 300-node cap bounds the tree.
- A page that appears twice carries a **Repeated** caption. Hovering a copy lights every copy. Only the first copy unfolds, and later copies have a jump control to the first.
- Relations between two visible nodes that are not tree edges draw as thin lines behind the tree, in the side hue (**Cross-links**, `compass-cross-links`, at most 200 lines).

#### Export and the reader

- **Export interactive map (HTML)…** (More, or the canvas menu): a five-step panel (Scope, What goes in, Review, Reader, Save) that saves one offline HTML file. The reader has Compass, Mind Map and Facets, search, back and forward, the calendar when daily pages are in, light, dark or automatic theme, and a `#page=…&view=…` link. It makes no network request.
- The file holds the pages you ticked, the links and relation attributes between them, attribute values you ticked, page text only if you turn it on, your layout and display settings, and your hidden-here pairs between exported pages. It never holds pages you did not tick, your own lenses and Facets presets, your trail, or attributes on your Hidden list. The README has the full list.
- The reader is read-only. It has no add, peek, rename, type, pin, sidebar, board, drawing or export action, and its trail strip cannot be dragged.

#### For scripts

- `window.RoamCompass.build` is the version baked into the running bundle. Roam gives an extension installed by URL the version `DEV`, so `version` cannot tell builds apart. In that case the load line reads `[compass] Loaded v<build>`.

### Changed

- Compass reads a page several times faster and no longer slows typing when it sits beside the page being edited.
- The toolbar groups its controls as icon buttons. Cards have 8 px corners, side names are small caps, and panels fade in over 120 ms unless the system asks for reduced motion.
- `+` buttons and Ctrl/Cmd+Arrow default to the first writable word of that side. A side with no words opens **New word** with the classic name suggested.
- A relation is written in the shape of the block already there: inline after references, as a child block when the tail is blank and values are children, as a new sibling after a text tail, and inside `roam/meta::` when it exists. Every write is read back.

### Fixed

- Attributes (`Name::` blocks) are read on graphs that hold no `:harc/*` records, and still use them where they exist.
- A block with more than 1,000 children showed 1,000 and said nothing. It now shows every child and its true count.

## [1.2.0] - 2026-11-26

### Added

- Each side shows its name and count, and a `?` button opens How Compass works (which also opens once on first run in a graph).
- Dragging a Roam block bullet from the sidebar or page onto the map centers that block without writing to the graph.

### Changed

- Hovering the center dims nothing; hovering a neighbor keeps the center, cross-link peers, and expanded parents or children lit.
- The `+` add popup names the side and attribute write, highlights the first result for Enter, offers Create page when no page matches, shows Create drawing only when Roam Plexus is loaded, stays inside the frame, and returns focus to `+` on Esc.

### Fixed

- The overlay follows right sidebar opens, closes and resizes with `ResizeObserver`, refits automatically unless the camera was moved by hand, and leaves room around `+` buttons and side labels.
- Roam dialogs stay above Compass in normal mode, while Full mode covers the left and right sidebars at `z-index: 1000`.
- SmartBlock buttons render as inline chips without `:SmartBlock:` markup or arguments, and long center titles expand to a two-line header without clipping.
- Block references (`((uid))`) in node titles, center titles, outline rows and attribute badges show the referenced block's text with a dotted underline instead of `(( ))`.

## [1.1.0] - 2026-11-11

### Added

- Add to board… on a page or block node, or the center, adds that page to a Plexus Diagram board you pick. A board that already holds it is marked.
- Send map to board… puts the center and its neighbors on a board in the Compass arrangement. With Plexus Diagram's board API, the cards go in a new section with arrows labelled by relation. Without it, Compass places up to 20 loose cards.
- Boards that live on the center page show as nodes, labelled Board on this page. A board's menu lists its saved views and opens the board on one.
- Board nodes refresh while Compass is open when a board changes or Plexus Diagram loads or unloads.
- Draw this map… makes a new Roam Plexus drawing on the center page from the canvas, in all three views: boxes, labelled arrows, Mind Map links and Facets frames, with optional `[[links]]` in the boxes.
- Drawing blocks on the center page show as nodes, labelled Drawing on this page.

### Changed

- Opening a board in the main window closes Compass first, so the board and the pulsed card are visible.

### Fixed

- A board or card node no longer shows Start writing when the board has no cards.

## [1.0.0] - 2026-11-11

### Added

- Three canvas views. Compass is the directional view from before. Mind Map makes the center the root of a tree, several generations deep, with parents above; chevrons and Alt+Enter fold branches, and a page already on the map is drawn dashed and not expanded again. Facets sorts the center's neighbors into categories. The view is remembered.
- Facets presets: Local roles, By type and Status board are built in. A preset is JSON with a source (attribute, type, role, kind or rule), two to seven categories and one of five layouts. The preset editor duplicates, edits, imports and copies presets. Neighbors that match nothing go to Unassigned; neighbors that match twice go to Conflicting.
- Views and lenses panel. It holds the view switch, a quick filter by keyword, kind and type, Keep layout or Reflow, and saved lenses that show, hide or color matching nodes. Lenses import and copy as JSON. The kind chips and the Filter box moved here from the bar.
- Group folds neighbors of the same type into one group per side with a count. Expanded shows each neighbor's children under it. Flip East–West and One-sided layout change where the lateral sides sit. Trackpad navigation pans on scroll and zooms on pinch.
- Footprints lists every stop since load, newest first, repeats included. Copy as Markdown copies the trail. Start here clears it down to the current page.
- Pins for Today, This week and This month. A page that does not exist is created only after a confirmation. Pins reorder by drag or by Move left and Move right.
- Keyboard: arrows move a selection across the map, Alt+arrows jump between sides, typing selects a visible node by name, Backspace goes back, Ctrl/Cmd+arrows add a related page. Alt+. opens a command palette and Alt+? lists the shortcuts.
- Zen hides the bar and pins. Fullscreen covers the right sidebar. Wander walks from page to page at 3 to 15 seconds per move and pauses on any input.
- Export: the map as a Markdown outline with page and block links, the trail as Markdown, and a PNG of the whole canvas or the viewport at 1×, 2× or 3× with an optional transparent background.
- Paired fields. `Name|Partner` in a role list labels each end of a relation with its own word. `Parent|Child` and `Previous|Next` are paired by default.
- Unlink removes one value of one relation block after a confirmation. Flip owner moves the declaration to the other page with the inverse field, writing the new block before removing the old one. A block with nested content other than relation labels is never deleted; Compass opens it instead.
- `window.RoamCompass` is `apiVersion` 2. It adds `version`, `ontology()`, `neighborhood(uid)`, `search(text, limit)`, `canvas()`, `setView(view, preset)`, `trail()`, `commands()` and `run(id)`. The earlier members are unchanged.
- Roam palette commands Compass: Mind Map, Compass: Facets and Compass: Wander.
- Node type attribute setting (`Type` by default) names the attribute that gives a page its type.

### Changed

- The bar is shorter. Fit, Refresh, Show linked window, Cross links, With links, Send to drawing and the exports are under More.

### Fixed

- The list of pins and recent pages no longer opens over the map after every navigation. It opens when the search box has focus.
- Start writing fits inside an empty page's node.
- With Flip East–West or One-sided layout, edges leave the near side of each card.

## [0.9.1] - 2026-10-06

### Fixed

- A connection written with page refs (`[[A]] → label → [[B]]`) draws its edge. Block refs still draw. A page ref mixed with a block ref draws when both resolve. One end draws nothing. The label between the arrows stays.

## [0.9.0] - 2026-10-05

### Added

- Compass can open on a page or a block, and say whether it is open. From a page, Show on board opens the one board that holds it, or asks which board when there are two.

## [0.8.0] - 2026-10-05

### Added

- With Plexus Diagram loaded, a page shows the boards it sits on, each with a thumbnail. Click a board to list its cards. A labelled connection keeps its label. Open on board opens that board and pulses the card. With Plexus Diagram unloaded, those nodes stay off. The Boards setting turns this off.

## [0.7.0] - 2026-10-01

### Added

- An empty page is drawn dashed. Its hover text is Empty page. Start writing opens that page.
- Outline URLs group by host, four hosts and four URLs each.
- The zone plus picks a page or a drawing name. The four sides write Parent, Child, Friend, and Challenger. An existing drawing is reused. Otherwise Plexus creates the drawing. The editor stays closed.
- Send to drawing commits the neighborhood onto the open drawing. With links stays off until toggled.
- Pages, Blocks, Drawings, and Regions start on, with a keyword field. Turning one off fades those nodes. The nodes stay on the graph.
- Cross links stay off until toggled. The edges are faint and stop at 40.

## [0.6.0] - 2026-10-01

### Added

- An empty search lists pins, today, and up to eight pages and drawings by edit time. The list is cached until the overlay closes. There are no shortcut rows.
- Hovering a node highlights its edges and dims the rest. Opacity only, so the layout stays put. A drawing thumbnail appears only while Ctrl or Cmd is held.
- A side sorts by connections (the default), name, last edited, or created. A Name:: value is the neighbour's label. The tooltip keeps the page title. Compass does not write Name::.

## [0.5.0] - 2026-09-30

### Added

- `window.RoamCompass` is frozen `{ focus, isAvailable }`. `isAvailable` is a function. Load fires `roam-compass:ready` and unload fires `roam-compass:unload`.
- Settings Follow main window (off) and Related drawings (on). A drawing centre lists frames then regions. Hover asks for a 480px cache thumbnail and does not render. Dashed edges use the link stroke. Show linked window is a bar button. The three palette commands register on Cmd/Ctrl+P and leave when that palette closes, so idle typing does not pay for them. A keyup does not schedule work until those commands are registered. Related drawings rank shared block refs and element links, and skip the excalidraw syntax page.
- Typing with Compass 0.5.0 and Plexus 0.14.0 loaded measured +0.142 ms/key (five interleaved rounds, 42 keys, 5 s settle, editor closed).

## [0.4.0] - 2026-09-29

### Changed

- Double-click, "Open in sidebar" and "Open in main window" on a drawing or Plexus region node, outline row or centre open through `RoamPlexus.open(uid, {sidebar})` when Plexus reports `apiVersion` 2 or later and exposes `open`. A region opens zoomed with spotlight. The overlay closes before any region open and before a main-window drawing open; a drawing opened in the sidebar leaves the overlay up. The sidecar and the other sidebar windows are not touched. Without Plexus, or when `open` throws synchronously, the plain block opens as before; a rejected promise is only logged.

## [0.3.0] - 2026-09-29

### Changed

- Plexus region nodes, outline rows and the centre title use the entry `label` from `RoamPlexus.regionsOf` (Plexus apiVersion 3) when it is present. The owner drawing comes from the region's `d=` token, and `regionsOf` is called at most once per drawing per neighbourhood build. Without Plexus, or with a Plexus that returns no `label`, the title is the region caption or "Region" as before.

## [0.2.1] - 2026-09-28

### Fixed

- Plexus region and drawing nodes show a readable title (the region caption or "Region"; "Drawing: <first text element>") instead of raw component text.

## [0.2.0] - 2026-09-28

### Added

- Drawings setting (`compass-drawings`, default on). When the Plexus extension is present (`window.RoamPlexus.apiVersion >= 1`), drawing blocks show a cached thumbnail on their node, and search ends with a `New drawing: <query>` row that calls `RoamPlexus.create` and focuses the new drawing's page.
- Drawing thumbnails render once through Plexus on a cache miss, sit inline at 24px, and stay across reloads.
- Compass repulls (one per frame) when Plexus reports a change, and reacts to `roam-plexus:ready` and `roam-plexus:unload`. Without Plexus nothing changes.

### Changed

- Named the extension Compass (`roam-compass`). Log prefix is `[compass]`. Settings tab is Compass. The palette command is `Compass: Open`.
- Replaced the neighborhood model and the overlay. Every typed attribute now places a node: listed attributes go to their side, unlisted ones read as children. Plain links come from the whole outline, nested bullets included; linked references sit north; a two-way link sits west.
- Daily notes show their links, linked references, and the day before and after. Compass: Open falls back to today's note on the daily notes log.
- `BT_attr*` relations are visible and read-only.
- Siblings come from typed parents, co-mentions in the same block, sibling blocks, and namespaces.
- Dragging a typed node to another side renames or splits its one `Name::` block. Dragging a plain link opens its block instead.
- Outline mode expands the center into foldable blocks, and edges leave the card at the block that holds them.
- Nodes glide to their new place on refocus. Edge details list each source block. Search ranks exact, prefix, word, and loose matches.
- Settings ids are now `compass-north`, `compass-south`, `compass-west`, `compass-east`, `compass-previous`, `compass-next`, `compass-hidden`, `compass-links`, `compass-siblings`, `compass-badges`, `compass-sidecar`, `compass-outline`, `compass-max-zone`, and `compass-pins`.

### Removed

- Lenses, the edge annotate form, and the `related` zone.

## [0.1.0] - 2026-08-03

### Added

- Modular source and deterministic browser-ESM build with exactly pinned esbuild.
- Root Depot artifacts and matching GitHub Pages output.
- Idempotent lifecycle helpers for commands, watches, DOM, events, observers, and timers.
- Verified Roam settings panel example.
- Node test suite, CI, and GitHub Pages deployment workflow.
- Node.js 20-compatible build paths and browser-platform dependency enforcement.
- Build-time rejection of unresolved packages, Node built-ins, and remote imports.
- Generated-artifact drift enforcement and an automated secret scanner.
- Immutable GitHub Actions revisions and exact Developer Extension installation guidance.
