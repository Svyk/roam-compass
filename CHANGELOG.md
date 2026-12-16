# Changelog

All notable changes to this project follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Colorblind-safe light and dark palettes for side hues (`--compass-side-*`) and eight type hues (`--compass-hue-*`), plus shared floating panel classes (`compass-panel`, `compass-panel-title`, `compass-panel-actions`, `compass-btn-primary`).
- Deterministic node type icons (Roam Blueprint icons for periodic pages, blocks, drawings, boards, groups, and pages) and 3 px leading hue bars across Compass, Mind Map, Facets, pins, search results, and Footprints, with optional JSON overrides in the new `compass-type-styles` setting.
- Floating edge hover tooltips (`Relation · declared on Page · N blocks` / `Plain link from Page`), automatic hiding of overlapping or card-covered edge labels, and a `compass-hover-dim` setting (`always`, `alt`, `never`).
- Toolbar segmented view switch (`Compass | Mind Map | Facets`), **Labels** (`compass-labels`) and **Sidecar** toggles, **Layout** popover, automatic folding into **More** under 720 px, corner `−`/`+` zoom buttons, and center card type chip with hover **Outline** and **Peek** actions.
- **Relation words panel** (More → Relation words, or Compass command palette): manage sides, paired words, display labels, descriptions, colors, and new words in one table, with on-demand **Scan graph** usage discovery (cancellable, cached for the session, single-use words sorted last) and lock marks on read-only attributes.
- **Not a relation**: attributes marked Not a relation never place neighbors and show their values (including page titles) as badges on the center card.
- **Assign side… from the map**: neighbors linked through unassigned attributes offer an inline chip row in their node menu and in "Why is this here?" (one row per unassigned word).
- **Compass: Relation word…** block context menu entry opens the Relation words panel on the block's page, focused on that block's attribute.
- **Compass: Insert relation word** Roam command opens a zero-idle-cost picker anchored to the focused block (`Enter` writes `Word:: ` in place on an empty block or as a child block on a non-empty block; `Shift+Enter` focuses the page's existing attribute or creates it in `roam/meta::` / at the end of the page).
- Calendar popover (`Alt+C`) at the start of the pin row (`compass-calendar`) with week numbers, filled dots for days with notes, hollow dots for referenced-only days, today ring, centered highlight, keyboard navigation (arrows, PageUp, PageDown, Home, Enter, Esc), and create-after-confirm for missing day, week, or month pages.
- Skip empty days (`compass-skip-empty-days`, on by default) jumps west and east on daily notes to the nearest earlier and later days with notes, labelled with relative offsets ("Yesterday", "Tomorrow", "5 days earlier", "12 days later").
- Computed week, month, and four-digit year page hierarchy: daily notes show existing week and month pages as parents, week pages show days with notes in date order, month pages show their year parent plus weeks and days with notes, and year pages show existing months.
- On this day (`compass-on-this-day`, on by default) shows the same date one year earlier as a friend labelled "A year ago" when that page has notes.
- Task block state (`todo` / `done`) with checkbox icons and stripped TODO/DONE macros so date reminders (`Due on::`, `BT_attrDue::`) appear on their due date's map, plus a **Done tasks** (`compass-done-tasks`, off by default) setting to include or hide completed task blocks everywhere.
- Daily page context menus offer **Link to previous day with notes…** and **Link to next day with notes…**, opening the Add Relation popover with owner, target, and side prefilled.
- Unified Add Relation popover (`add` feature) with a live `Owner · word · Target` sentence, paired-word swap, side word chips, inline **All words** search and **New word** creation, already-linked and empty-owner handling, **On the page** vs **In today's note** write destination, session-remembered **Stay / Go there / Open in sidebar** after-saving actions, and a **Show** status button when a filter hides the newly added node.
- New entry points into the Add Relation popover: hover edge handles on the center card, dragging a node onto another node or the center, dropping a Roam block bullet or same-graph page/block link onto a side (with `Center` and side drop hints), dragging a pin onto a side, **Add relation…** in any page or block node's menu, and **Add another relation…** in "Why is this here?".
- **Show** visibility switches in **Views and lenses** (Plain links, Mentions `compass-mentions`, Siblings, Cross-links, Empty pages `compass-empty-pages`, Blocks `compass-blocks`, Drawings, Boards, Done tasks) with **All** / **None** shortcuts, plus **Plain links side** (`compass-links-side`: `children` or `friends`).
- Windowed scrolling stacks for crowded sides: wheel/trackpad scrolling inside a stack without zooming the map, Arrow and PageUp/PageDown keyboard navigation, per-side inline filter via the quiet count header (`12 of 87` → `4 of 87 match`), outer-edge drag resize persisted in `compass-side-sizes` (double-click to reset), clipped SVG edges, and zero Roam API calls while scrolling.
- **Hide here** in node and edge menus (`compass-hidden-here`, capped at 200 centers and 500 uids per center, graph untouched) with a **Hidden here (N)** restore list in **Views and lenses**.
- Edge context menu (right-click, `ContextMenu`, or `Shift+F10` on a focused edge) with **Why is this here?**, **Unlink** (writable typed relations), and **Hide here**.
- Relation word colors applied to edge labels as well as lines, and relationship-scoped Style lenses coloring matching edge lines and labels with precedence Lens > Word > Side.
- Neighbor counts on the four sides of a neighbor card after a 400 ms hover or on selection (single lightweight pull, session-cached, zero layout shift).
- Honest hub backlink total line under the center card (`Showing 1,000 of N links to this page`) when the center hits Roam's 1,000-backlink pull cap, queried once per center with a scalar count query and cached for the session.
- **Peek card** (`peek` feature): floating, draggable, resizable Roam editor (`renderPage` / `renderBlock` / `unmountNode`) opening beside a page or block node from a hover/selection node button, the center card's `Peek` button, `Space` on the selected node (when no type-to-select phrase is active), or the node menu **Peek** entry. Includes header type icon, plain title, **Keep open** pin toggle, **Center this**, **Open in sidebar**, **Close**, overlay clamping, session size/position memory, explicit keyboard/wheel/pointer ownership with two-step `Esc` from editors, 600 ms debounced map refresh on edit, and balanced mount/unmount across replace, close, Compass close, and unload.
- **Why is this here?** routes **Open block** into an open Peek card (zoomed with `zoom-path?`) and falls back to the right sidebar when no Peek card is open.
- **Node menu additions**: **Rename…** (inline rename on non-daily page nodes with empty, duplicate, and daily-page refusals plus read-back verification), **Copy link** (`[[Title]]` or `((uid))` with "Copied" confirmation), and **Wander from here**.
- **Types tab in Relation words**: second tab (`Type | Uses | Icon | Color`) listing built-in types read-only at the top and user types below, with on-demand cancellable **Scan graph**, a 48-icon Blueprint popover (`TYPE_ICONS` + `Default`), and 8 hue swatches (`Default` clears), saving to `compass-type-styles` and redrawing the map immediately.
- **`Set type…` in page node menus**: filterable picker of in-use types plus `New type`, writing through `host.writeAttribute` in the graph's dominant form (`Type:: [[Page]]` vs `Type:: Text`, page ref when no evidence), replacing single values in place or adding on multi-value pages (`"Added. This page now has N types."`), with a toast offering **Undo** that restores the exact previous block text.
- **Trail strip** (`compass-trail-strip`, on by default): slim bottom bar backed by the existing trail model (newest first, de-duplicated on revisit, type icon + title, current center marked, quiet `+N` opening Footprints), shrinking stage height cleanly above it, with click-to-center and drag-to-side / drag-to-node into the Add Relation popover.
- **Extended Layout popover**: density (`compact`, `regular`, `roomy`), parent columns (`1–6`), child columns (`1–8`), node width (`120–300 px`), two-line label wrapping (with safe vertical padding for descenders and CJK), curved or straight edges, per-control reset, and **Reset all**, backed by validated settings (`compass-layout-density`, `compass-layout-north-columns`, `compass-layout-south-columns`, `compass-layout-node-width`, `compass-layout-wrap`, `compass-layout-edges`).
- **Lenses and Facets presets by prompt**: **Copy prompt** (generated directly from `LENS_SCHEMA` / `FACET_SCHEMA` with worked examples and session words/sides/types) and **Paste** (clipboard read with refused-clipboard textarea fallback, first-JSON extraction including fenced blocks, live preview of name/matches/effect/errors, nothing saved until **Add**, and **Replace** / **Keep both** on name clashes).
- **Interactive map (HTML) export** (More or canvas context menu → **Export interactive map (HTML)…**): five-step export panel (Scope, What goes in, Review with per-page checkboxes, type counts, warnings and review gate, Reader options, and Blob download) that builds one self-contained, zero-network offline HTML file (`default-src 'none'` CSP) with Compass, Mind Map, Facets, search, pins, back/forward, calendar (when daily pages are exported), light/dark/automatic theme, inline SVG icons, and `#page=...&view=...` URL hash navigation.
- Host capability contract (`host.can`: `write`, `sidebar`, `mount`, `boards`, `drawings`, `scan`, `export`) and read-only static host (`src/viewer/static-host.js`) plus standalone reader build artifacts (`viewer.js`, `viewer.css`).
- **Facets preset form editor**: configure name, source, attribute (with current-neighbor value suggestions), categories (label, values, eight hue swatches, drag-to-reorder, delete, **Add category**), layout, center position, unmatched neighbors, and **Show order** flow captions without writing JSON, with an **Edit as JSON** toggle that round-trips valid edits.
- **Facets drag-to-set**: drag a neighbor card into another category on writable `attribute` presets to update that attribute with a before/after confirmation, ref/text preservation, multi-value single-entry moves, mixed-sentence refusal, re-read and read-back verification, and an **Undo** toast.
- **Facets category resize, flow arrows, and per-category filter**: drag category borders to resize (saved per preset in `sizes`, double-click to reset), draw neutral ordered **flow** arrows with captions between categories without crossing cards, and scroll crowded categories with a clickable `N of M` filter header (`Esc` clears).
- **Mind Map directional unfolding, repeat highlights, and cross-links**: unfold parents upward and friends/challengers outward within the 300-node cap; mark repeated pages with a **Repeated** caption, linked hover/selection highlights across all copies, and a jump button to the first appearance; draw non-tree relations between visible nodes as thin side-hue cross-links behind the tree (respecting `compass-cross-links`, capped at 200 with a count notice).

### Changed

- Compass now reads a page several times faster and no longer slows typing when it sits beside the page being edited.
- Redesigned the toolbar into grouped icon-only buttons, gave node cards 8 px corners with diagonal hatching on empty pages, styled small-caps side labels with filtered `X of Y` counts and paper-colored backing, and added 120 ms panel fade-ins respecting `prefers-reduced-motion: reduce`.
- `+` buttons and Ctrl/Cmd+Arrow no longer hardcode `Parent`/`Child`/`Friend`/`Challenger`; they default to the first writable word assigned to that side and open inline **New word** with the classic name suggested when a side has no words.
- Adding a relation value respects the existing block's shape so existing values stay intact (inline append on references-only tails, new child block on blank tails with value children, inline write on empty attributes, new sibling block after text tails), looks up existing attributes across `roam/meta::` and single-reference parents, creates new blocks inside `roam/meta::` when present, and checks that every relation write reads back as intended.

### Fixed

- Attributes (`Name::` blocks) are now derived and read on graphs that do not hold Roam's `:harc/*` attribute records, while still using harcs where they exist.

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
