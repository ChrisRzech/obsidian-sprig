# Sprig Roadmap

This document is the authoritative record of Sprig milestones, current priorities, design decisions, and deferred work. Items are marked complete only after implementation and verification.

## Product direction

Sprig is an Obsidian plugin for capturing, connecting, and revisiting thoughts. A thought is an individual node; parent-child links preserve the reasoning and context behind it. The graph is the workspace, not merely a visualization.

Core principle: **think first, organize later**. Capturing a thought should be immediate and should not require manually managing graph structure, files, or titles.

## Confirmed product and interaction decisions

- The graph workspace is strictly 2D and uses a dedicated Obsidian workspace view.
- The Garden view should be distraction-free: remove the filename banner and avoid persistent interface chrome that competes with the Garden and its thought nodes.
- Opening a graph starts at its root thought, centered in the viewport.
- A thought node has content, not a separate title field. Content may be a sentence, question, fragment, or longer Markdown.
- Thought content is real selectable and editable text, not a rasterized image.
- Existing thoughts can enter edit mode through the explicit Edit action or by double-clicking the thought card; a single click or drag over the body must not enter edit mode.
- Existing thoughts support both the explicit Edit action and double-click-to-edit. Edits save automatically when the editor loses focus; Escape cancels the current uncommitted edit. New thoughts enter edit mode immediately.
- Creating a child from a node-local plus button places it to the right of its parent, spaces siblings, and immediately enters editing mode as a direct capture action.
- Nodes grow to accommodate content within reasonable layout limits.
- Nodes can be freely repositioned; positions persist.
- Automatic layout supports left-to-right (default) and top-to-bottom orientations, selected through a workspace toggle and persisted per Garden.
- Whole-Garden organization, subtree organization, layout-orientation switching, individual thought deletion, Delete All Branches, and multi-node deletion apply immediately without confirmation dialogs. Each operation is undoable; undo/redo is the recovery mechanism.
- Multi-node deletion removes selected non-root thoughts in one operation. Surviving descendants of deleted thoughts reconnect to their nearest surviving ancestor; the root is always preserved.
- A dedicated node drag bar separates node movement from text selection and editing.
- Node action buttons remain visible. The plus button is labeled “Create branch”; the ellipsis menu contains secondary actions.
- Clicking a thought or its dedicated top bar selects it; dragging the top bar also moves the thought.
- Dragging empty canvas pans the workspace; holding Shift while dragging empty canvas marquee-selects thoughts. Shift-click adds or toggles thoughts in the selection.
- Clicking empty background without dragging clears the selection; dragging the background pans while preserving selection. Escape does not clear workspace selection. There are no persistent interaction modes or mode toolbar.
- Editing, text selection, node dragging, and canvas panning must have deliberate interaction boundaries. Do not globally disable text selection.
- Deleting a non-root node reconnects its children to its parent. For multiple children, each is reparented to the deleted node's parent.
- Root deletion requires separate behavior and is not part of the current prototype.
- Notifications are reserved for errors and rejected or unavailable operations; successful actions remain silent. Guided interactions use inline instructions instead of transient notifications. Whole-Garden organization and layout-orientation switching remain available in a root-only Garden.
- The “Move under…” action changes a node's parent while preserving its subtree.
- A Garden is an independent thought graph stored in its own readable Markdown .md file. Sprig selectively routes files marked with `sprig-plugin: garden` frontmatter to its custom TextFileView.
- Users create Gardens from Obsidian's Command Palette using Sprig: Create new garden. This is the only Command Palette action intended to remain. Each invocation creates a new, uniquely named .md file at the vault root; multiple Gardens may coexist.
- Garden-level actions should be discoverable through visible workspace controls or the Garden view's existing Obsidian pane ellipsis menu. Do not add Command Palette commands without the user's explicit approval.
- Each file independently stores one graph, including thought content, relationships, and node positions. The file is the source of truth.
- Garden files open in the graphical workspace automatically when selected in Obsidian's File Explorer; ordinary .md notes remain unaffected.
- Renaming or moving a Garden file should not break its graph identity.
- Garden metadata is standardized: `sprig-plugin: garden` is the required file discriminator; `sprig.version` is the required data-format version; `sprig.id` is the stable Garden identifier.
- New Garden files use data-format version 1. Files must declare a supported version; unsupported or missing versions are rejected with a clear error instead of being interpreted as version 1.
- Future format changes must preserve compatibility with version 1 where possible. If a future change cannot remain compatible, it must use an explicit, deliberate migration rather than silently reinterpret existing data.
- Initial graph structure has exactly one root and one parent per non-root thought. Multiple-parent thoughts are deferred.

## Milestones

### Milestone 1 — Core functionality stabilization
**Status: Complete; the user reports no outstanding issues with the current integrated implementation and has approved moving on.**

- [x] Preserve the viewport when nodes are deleted (user-tested).
- [x] Keep node dimensions from shrinking when editing long content (user-tested).
- [x] Provide explicit Edit, Save, and Cancel actions for editing existing thought content (original workflow; Save and Cancel were later removed by PR #46 in favor of blur autosave and Escape cancellation).
- [x] Preserve the intended boundaries between text editing, text selection, node dragging, and canvas panning, including confining text-selection gestures to their originating thought (PR #23; user-tested).
- [x] Verify graph integrity after create, edit, delete, and reparent operations (user sign-off on current implementation).
- [x] Remove the redundant renderer-side save timer and hand save requests immediately to Obsidian's TextFileView lifecycle (PR #7, user-tested).
- [x] Verify that edits, child creation, deletion, and node movement persist when the Garden is closed immediately after the operation and reopened (user-tested).
- [x] Re-test existing working behavior: graph rendering, child creation, sibling spacing, inline editing, deletion, and child reconnection (user reports no outstanding issues).

### Milestone 2 — Descendant management
**Status: Implemented and user-verified in Obsidian.**

- [x] Add “Delete All Branches” to the node ellipsis menu (user-verified).
- [x] Delete every descendant at every depth while preserving the selected node (user-verified).
- [x] Preserve valid graph structure and Markdown serialization (user-verified through the tested cases).
- [x] Make individual thought deletion and Delete All Branches apply immediately without confirmation; both operations remain undoable (PR #44; awaiting user verification).
- [x] Keep individual thought deletion undoable through the existing per-Garden history system (PR #20; user-tested).

### Milestone 3 — Multiple Gardens
**Status: Complete; implemented in PR #5 and exercised successfully in the user's ongoing Obsidian use. Garden creation and persistence, renaming, and moving a Garden file have been verified.**

- [x] Register Sprig's TextFileView with Obsidian's registerView().
- [x] Keep graph data in Markdown frontmatter and thought-boundary blocks.
- [x] Create new Gardens as uniquely named .md files at the vault root.
- [x] Open newly created Gardens directly in Sprig's custom view.
- [x] Add lifecycle-managed WorkspaceLeaf.setViewState() interception using monkey-around, selectively routing Sprig Garden files.
- [x] Define one canonical discriminator, a required data-format version, and Garden identity metadata.
- [x] Validate the canonical Garden discriminator and supported format version when loading a Garden.
- [x] User-built and tested the updated branch in Obsidian; no issues were observed with the tested Garden creation, Markdown routing, metadata, and persistence workflow.
- [x] Verify renaming a Garden preserves its graph identity (user-tested).
- [x] Verify moving a Garden preserves its graph identity (user-tested; the Garden reopened with its graph intact and continued to save changes).

### Milestone 4 — Workspace interactions
**Status: Implemented and user-verified in Obsidian (PR #9 merged).**

- [x] Remove the interaction-mode toolbar; canvas behavior is gesture-driven.
- [x] Drag empty canvas to pan; hold Shift while dragging empty canvas to marquee-select.
- [x] Shift-click adds or toggles thoughts in the selection.
- [x] Select thoughts by clicking their content or top bar; dragging the top bar also moves the thought.
- [x] Clear selection only on a background click; background drags pan without deselecting.
- [x] Keep node-local controls functional and preserve native text editing/selection.
- [x] User verified selection, panning, click-versus-drag distinction, and interaction boundaries in Obsidian.

### Milestone 5 — Group movement
**Status: Complete; implemented in PR #12 and user-tested successfully in Obsidian.**

- [x] Dragging the top bar of any selected thought moves the entire current selection as a unit.
- [x] Apply one shared displacement to every selected thought, preserving relative positions and parent-child relationships.
- [x] Keep connection lines attached and update them during movement.
- [x] Preserve a multi-selection when pressing an already-selected thought; clicking an unselected thought still replaces the selection.
- [x] Request persistence for all moved positions when the drag ends.
- [x] User built and tested group movement with multiple selected thoughts; reports it works as expected.
- [x] User verified groups containing nodes connected to thoughts outside the selection.
- [x] User verified selection toggling, single-node dragging, canvas panning, and marquee selection remain unaffected.

### Milestone 6 — Automatic graph layout
**Status: User-verified; merged through PR #13.**

- [x] Add an unobtrusive “Organize Garden” button in the upper-right of the Garden viewport.
- [x] Reorganize nodes into a left-to-right tree layout while preserving all parent-child relationships.
- [x] Anchor the root thought at coordinate `(0, 0)`; calculate descendant positions relative to that fixed origin.
- [x] Center each parent’s child group vertically around that parent, including the root, while allocating non-overlapping subtree space.
- [x] Measure rendered thought heights and preserve existing sibling order to reduce unnecessary edge crossings and layout surprises.
- [x] After organizing, recenter the viewport on the Garden and scale the layout to fit the available viewport space, subject to the workspace zoom limits.
- [x] Apply whole-Garden organization immediately without confirmation; record changed positions in undo history.
- [x] Add “Organize branches” to each thought’s ellipsis menu; lay out only that thought’s descendants, preserve the selected thought’s position, and leave all other branches untouched.
- [x] User verification: whole-Garden organization and subtree organization built and tested in Obsidian; user confirmed both work as expected.
- [x] Ensure layout changes can be reversed through undo/redo (PR #17; user-verified).

### Milestone 7 — Distraction-free workspace, navigation, and search
**Status: Complete; workspace cleanup, viewport navigation, local substring search, and typo-tolerant fuzzy search are implemented, merged, and user-verified. Semantic search remains deferred.**

- [x] Remove the Garden filename banner so the Garden and its thought nodes occupy the workspace without unnecessary interface chrome (PR #14; user-verified).
- [x] Provide a visible control and pane-menu action to fit the entire Garden within the current viewport (PR #14; user-verified).
- [x] Provide a visible control and pane-menu action to recenter the viewport on the Garden's root thought (PR #14; user-verified).
- [x] Add Garden-specific actions to the existing Obsidian pane ellipsis menu (Go to Garden root, Fit Garden to view, Organize Garden; PR #14; user-verified).
- [x] Search the text of all thoughts in the current Garden and present matching thoughts as navigable results (local, offline substring search; PR #15 merged and user-verified).
- [x] Add local fuzzy matching for approximate words and misspellings; preserve exact-match priority and rank approximate matches by closeness (PR #18; merged and user-verified).
- [x] Add a Garden-scoped Ctrl/Cmd+F shortcut that focuses and selects the existing search field, with a matching visual keyboard hint (PR #43).
- [x] Defer semantic search unless real usage demonstrates a need that local keyword and fuzzy matching cannot meet; preserve offline operation and avoid a mandatory cloud service.
- [x] Evaluate the initial search approach for local/offline operation, privacy, and responsiveness: substring matching runs in memory against the open Garden, with no external service or indexing dependency. Fuzzy and semantic search remain separate investigations.

### Milestone 8 — Undo and redo
**Status: Complete; implemented in PR #17 and user-verified in Obsidian, including standard keyboard shortcuts. Snapshot-based per-Garden history is retained while the plugin remains loaded, including Garden close/reopen within the same Obsidian session; a plugin/Obsidian restart begins a fresh history.**

- [x] Provide undo and redo for thought-content edits.
- [x] Extend undo and redo to graph operations, including thought creation, deletion, and node movement (including group movement).
- [x] Make whole-Garden and subtree automatic layout operations undoable.
- [x] Preserve parent-child relationships, node positions, and serialized Garden data when operations are undone or redone.
- [x] Retain per-Garden history across saves and Garden close/reopen within the same Obsidian session; history resets when the plugin or Obsidian restarts.
- [x] Add Garden-scoped keyboard shortcuts: Ctrl/Cmd+Z for undo, Ctrl/Cmd+Y and Ctrl/Cmd+Shift+Z for redo. Shortcuts do not intercept input while editing thought text or typing in search.

### Milestone 9 — Thought reparenting
**Status: Complete; implemented in PR #22 and user-verified in Obsidian.**

- [x] Add “Move under…” to a thought’s ellipsis menu and select the new parent directly in the Garden canvas.
- [x] Prevent moving the root, moving a thought beneath itself, or moving it beneath any descendant.
- [x] Preserve the moved thought’s identity, content, descendant relationships, and all node positions.
- [x] Update the parent-child connection and keep the operation undoable/redoable.
- [x] Verify in-canvas target selection, cycle prevention, subtree preservation, persistence, and undo/redo in Obsidian.

### Milestone 10 — Thought-local text selection
**Status: Complete; implemented in PR #23, merged into `trunk`, and user-tested in Obsidian. Issue #2 is closed.**

- [x] Constrain a text-selection gesture to the thought where it began, including when the pointer crosses other thoughts.
- [x] Preserve native text selection within the originating thought, including rendered Markdown.
- [x] Restore text selectability on other thoughts when the gesture ends or is cancelled.
- [x] Preserve editing, node selection, node dragging, canvas panning, and other workspace interactions.
- [x] Verify behavior in Obsidian's embedded Chromium environment (user-tested; PR #23).

## Post-milestone enhancements

### File Explorer Garden creation
**Status: Complete (user-verified).**

- [x] Add **New Sprig Garden** to the File Explorer's vault-root context menu, matching the placement of Kanban's **New kanban board** action.
- [x] Reuse the existing Garden creation workflow; new Gardens continue to be created as uniquely named Markdown files at the vault root and open immediately.
- [x] Keep **Sprig: Create new garden** as the only Command Palette command.
- [x] Do not add the action to individual file, folder, or multi-selection context menus.

### Icon-based Garden actions
**Status: Implemented and user-verified (PR #32).**

- [x] Replace text labels on thought and workspace action buttons with recognizable icons.
- [x] Use native Obsidian-styled tooltips with concise action names, while preserving accessible `aria-label` values.
- [x] Retain existing action behavior and placement.

### Switchable automatic layout orientation
**Status: Merged in PR #42; user-approved after Obsidian testing.**

- [x] Add a workspace toolbar control to switch between left-to-right and top-to-bottom automatic layouts.
- [x] Preserve left-to-right as the default for existing and new Gardens; persist the selected orientation per Garden.
- [x] Switch layout orientation immediately without confirmation; preserve the previous orientation and positions in undo history.
- [x] Apply the selected orientation to whole-Garden organization, subtree organization, new-child placement, and connection anchors.
- [x] Include orientation and node positions in undo/redo history.
- [x] Add graph-core tests for vertical layout geometry and orientation undo/redo.

## Active work

- **Persistence test coverage — Complete (PR #57, merged and user-tested).** The Garden data codec has focused behavioral tests for metadata, serialization/parsing, round-trip preservation, malformed data, and unsupported versions. Continue prioritizing meaningful tests for data integrity and core graph behavior; do not add render/DOM tests or code-coverage tooling.

Notification consistency is complete (PR #54 merged). Successful actions remain silent; errors and rejected or unavailable operations retain notifications, while guided interactions use inline instructions. Root-only Gardens support whole-Garden organization and layout-orientation switching.

Deferred research remains listed below; prioritize any additional feature work with the user before implementation.

## Post-milestone completed enhancements

### Multi-node deletion
**Status: Complete; implemented in PR #48, merged into `trunk`, and user-verified in Obsidian.**

- [x] Add a Delete Selected Thoughts action to the upper-right workspace toolbar; keep it disabled when no deletable thoughts are selected.
- [x] Delete all selected non-root thoughts in one operation while preserving the root.
- [x] Reconnect surviving descendants to their nearest surviving ancestor so the Garden remains a valid rooted tree.
- [x] Record the complete deletion as one undoable/redoable operation, clear the selection, and persist the Garden.
- [x] Verify single-node and multi-node selections, disjoint branches, selected ancestors and descendants, root protection, and undo/redo in Obsidian (user-tested).

## Deferred backlog

- **Semantic thought search — Deferred / research.** Reconsider only if local substring and fuzzy matching prove insufficient. Any future approach should preserve offline operation and avoid a mandatory cloud service.
- **Multiple-parent thoughts — Research / future.** Not part of the initial graph model.

## Proposed enhancements

These items are newly captured from user feedback. They are proposals, not implementation commitments; agree on behavior and priority before scheduling implementation.

- **Center connection-line anchors — Implemented and user-verified (PR #36).** Connections attach to the vertical midpoint of each node's left/right edge, using rendered node heights. A `ResizeObserver` keeps endpoints aligned as thought content changes height, including while editing.
- **Cycle through search results — Implemented and user-verified (PR #39).** Add compact previous/next chevron controls beside the search field and show the result position as “1 of N” without a separate match-count message. Navigation wraps at both ends; changing the query resets the active result. Enter advances to the next match and Shift+Enter moves to the previous match. Search remains local and preserves existing exact/fuzzy ranking.
- **Organize Garden tooltip wording and capitalization — Implemented and user-verified (PR #37).** The workspace action tooltip now reads “Organize Garden” instead of “Optimize garden”. Workspace and thought-action tooltips use consistent title-style capitalization; action behavior is unchanged.
- **Undoable operations without confirmation — Complete; user-verified.** Whole-Garden organization, subtree organization, layout-orientation switching, individual thought deletion, and Delete All Branches apply immediately. Each operation is recoverable through undo/redo rather than confirmation dialogs.
- **Organize Garden icon — Implemented and user-verified (PR #38).** Use Lucide's `workflow` icon for the Organize Garden action in both the workspace action strip and the Garden pane menu. This communicates arranging a connected graph rather than sorting a list.
- **Thought outline color coding — Implemented and user-verified (PR #40).** Add an eight-color preset palette plus Default, opened by a palette icon in the thought action bar. Display the choices in a compact anchored pane directly above the thought rather than an Obsidian modal or ellipsis-menu item. Change only the outer border; preserve fill, text, and connection lines. Keep the chosen outline visible when selected by layering selection styling separately. Use theme-specific opaque palette values, stronger borders when increased contrast is requested, and system colors in forced-colors mode. Persist a palette identifier in each thought's existing metadata; this is an optional additive field compatible with Garden format version 1. Color changes participate in undo/redo, and the anchored palette keeps its active swatch synchronized with the selected thought color.

## Release process

- Releases are initiated explicitly from an up-to-date, clean `trunk` checkout using `npm run release -- <major.minor.patch>`; `--dry-run` previews the operation and `--yes` skips the interactive confirmation.
- The release script updates all three project version records, commits the version bump, creates an annotated version tag, and pushes the branch and tag together using an atomic push.
- GitHub Actions runs the complete quality gate and production build for the tagged commit, attests the three release assets, and creates a draft GitHub Release with generated notes. Publication remains a manual approval step.
- Ordinary pushes and pull-request merges do not create releases.

## Development and verification policy

- Use `trunk` as the default integration branch. Implement changes on focused feature branches and submit pull requests against `trunk`; do not commit directly to `trunk`.
- Preserve the existing Git repository and history unless a separately approved history rewrite is requested.
- Source deliveries must include this `ROADMAP.md` whenever status, priorities, or design decisions change.
- Run `npm run lint` for static code analysis, `npm run format:check` to verify formatting, and `npm test` for focused behavioral tests.
- Keep testing pragmatic: use the existing Node.js test runner, prioritize persistence/data integrity, graph operations, undo/redo, and regression cases. Do not add render/DOM tests, code-coverage tooling, or coverage thresholds. Manual Obsidian testing remains necessary for workspace interactions.
- Use `npm run build` to compile the plugin. For local Obsidian testing, copy `main.js`, `manifest.json`, and `styles.css` into `<vault>/.obsidian/plugins/sprig/`.
- Prepare releases with `npm run release -- <major.minor.patch>`. The script validates the repository state, updates the versions in `manifest.json`, `package.json`, and `package-lock.json`, commits the version bump, creates an annotated tag, and atomically pushes the commit and tag to `origin`.
- A pushed version tag triggers `.github/workflows/release.yml`, which validates versions, runs quality checks, builds the plugin, creates provenance attestations, and opens a draft GitHub Release with the individual plugin files. Review and publish the draft manually.
- Releases use stable `MAJOR.MINOR.PATCH` tags matching all three version files. Creating a tag is the only release trigger; merging to `trunk` does not publish a release.
- Do not mark work complete or claim tests/builds passed unless they were actually run and verified.
