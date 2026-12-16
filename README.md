# Sprig

**Let your thoughts grow.**

Sprig is an Obsidian plugin for capturing thoughts, connecting them, and exploring how ideas develop. Each Garden is an independent visual workspace where thoughts are editable Markdown nodes connected by branches.

Sprig is built around a simple principle: **think first, organize later.**

## Features

- Capture thoughts quickly by creating branches from existing thoughts.
- Write thought content in Markdown.
- Freely position individual thoughts or move selected thoughts together.
- Navigate a Garden with canvas panning, zooming, and Fit Garden.
- Organize an entire Garden or the branches beneath an individual thought.
- Choose left-to-right or top-to-bottom automatic layouts.
- Reparent a thought without recreating its descendants.
- Search the current Garden with exact and typo-tolerant fuzzy matching.
- Use undo and redo for edits and graph operations, including deletion and layout changes.
- Give individual thoughts a colored outline.
- Keep multiple independent Gardens in the same Obsidian vault.

## Getting started

### Create a Garden

1. Open Obsidian's Command Palette with `Ctrl+P` (or `Cmd+P` on macOS).
2. Run **Sprig: Create new garden**.

You can also create a Garden from the vault root folder's context menu using **New Sprig Garden**.

Each Garden is stored as a separate Markdown file in your vault. Open an existing Garden from Obsidian's File Explorer.

### Install a local development build

For now, the repository can be packaged for manual installation:

1. Clone the repository and install dependencies with `npm ci`.
2. Run `npm run package`.
3. Extract the generated `dist/sprig-<version>.zip` archive into your vault's `.obsidian/plugins/` directory.
4. Confirm the extracted plugin folder is named `sprig` and contains `manifest.json`, `main.js`, and `styles.css`.
5. In Obsidian, open **Settings → Community plugins** and enable **Sprig**.

A public release and Community Plugin installation instructions will be provided when distribution is ready.

## Working with thoughts

### Create and edit

- Use a thought's **Create branch** action to create a child thought. A newly created thought enters edit mode immediately.
- To edit an existing thought, use its **Edit** action or double-click the thought.
- Changes are saved automatically when you leave the editor (blur).
- Press `Escape` while editing to cancel the current edit.
- Thought content is Markdown. A thought does not have a separate title field.

### Move and organize

- Drag the empty canvas to pan around the Garden.
- Use the mouse wheel to zoom.
- Drag a thought's top bar to move it. Select multiple thoughts to move them together.
- Use **Organize Garden** to automatically arrange the whole Garden.
- Use **Organize branches** on a thought to arrange the branches beneath it.
- Choose the layout orientation to arrange thoughts left-to-right or top-to-bottom.
- Use **Move under…** in a thought's menu to select a different parent.
- Use **Fit Garden** to frame the complete Garden, or **Go to Garden root** to return to the root thought.

Automatic organization and layout changes apply immediately and can be undone.

### Select and delete

- Select a thought to access its actions.
- Select multiple thoughts to move or delete them together.
- Use the **Delete** key or the workspace's delete-selected action to delete the selected thoughts.
- The root thought is protected from deletion.
- Deleting a thought preserves its descendants by reconnecting its direct children to the deleted thought's parent.
- Use **Delete all branches** to remove all descendants beneath a thought while keeping that thought.
- Deletion operations can be undone and redone.

### Search

- Use the search field in the Garden workspace to find thoughts in the current Garden.
- Press `Ctrl+F` (or `Cmd+F` on macOS) while a Garden is active to focus its search field.
- Search supports exact and typo-tolerant fuzzy matching. Use the previous/next controls or Enter and Shift+Enter to cycle through results.
- Selecting a result navigates to the corresponding thought.

### Undo and redo

Use the workspace controls or the Garden pane's options menu to undo and redo supported changes. Undo history is maintained per Garden while the plugin is loaded, including when a Garden is closed and reopened during the same Obsidian session. Reloading Obsidian or the plugin starts a fresh undo history.

## Garden files and data

Each Garden is stored in a Markdown file in your vault. Sprig identifies Garden files using YAML frontmatter:

```yaml
---
sprig-plugin: garden
sprig:
  version: 1
  id: <garden-uuid>
  orientation: left-to-right
---
```

- `sprig-plugin: garden` identifies the file as a Sprig Garden.
- `sprig.version` identifies the Garden data format. It is independent of the plugin's release version.
- `sprig.id` is the Garden's stable identity and remains unchanged when the file is renamed or moved.
- `sprig.orientation` stores the Garden's automatic layout orientation.

Thought content, parent relationships, positions, and optional outline colors are stored in delimited Markdown comment blocks in the same file. The Markdown file is the source of truth; Sprig does not require a separate database or cloud service.

The current Garden data format is version 1. Sprig does not guess how to interpret missing or unsupported format versions. Any future incompatible format change will require an explicit migration strategy.

Ordinary Markdown notes are not routed to the Sprig workspace.

## Development

### Requirements

- Node.js 22
- npm
- The `zip` command-line utility for packaging

### Install dependencies

```bash
npm ci
```

### Run checks

```bash
npm run format:check
npm run lint
npm test
```

Apply formatting when needed:

```bash
npm run format
```

### Build and package

Build the plugin:

```bash
npm run build
```

Create a versioned deployment archive:

```bash
npm run package
```

The package command builds the plugin, validates the required deployment files, and creates `dist/sprig-<version>.zip`. The archive contains a top-level `sprig/` directory with `manifest.json`, `main.js`, and `styles.css`, ready to extract into `.obsidian/plugins/`.

## License

Sprig is released under the [MIT License](LICENSE). Third-party dependencies remain subject to their respective licenses.
