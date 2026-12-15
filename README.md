# Sprig

**Let your thoughts grow.**

Sprig is an Obsidian plugin for capturing thoughts, connecting them, and exploring how ideas develop. Each Garden is an independent, visual workspace where thoughts live as editable Markdown nodes connected by parent-child relationships.

Sprig is built around a simple principle: **think first, organize later.**

## Overview

A **Garden** is a thinking workspace stored in a standalone Markdown file in your Obsidian vault. Within a Garden, each **thought** is a node containing Markdown content. **Branches** connect thoughts to their parent, preserving the structure and context of an idea as it grows.

Because each Garden is a regular Markdown file, your thinking remains stored in your vault rather than in a separate database or cloud service.

## Features

- Capture a new thought as a child of an existing thought.
- Write and edit thought content using Markdown.
- Freely move thoughts and groups of selected thoughts around the canvas.
- Pan the canvas and zoom to explore a Garden.
- Organize a Garden or an individual subtree into a left-to-right layout.
- Reparent a thought by choosing a new parent directly in the canvas.
- Search the current Garden using exact and typo-tolerant fuzzy matching.
- Navigate to the Garden root or fit the entire Garden in the viewport.
- Undo and redo thought edits and graph operations.
- Keep multiple independent Gardens in the same vault.

## Getting Started

### Install a local build

1. From the repository root, run `npm install` and then `npm run package`.
2. Open the generated archive under `dist/` (for example, `dist/sprig-0.1.0.zip`).
3. Extract it into your vault's plugin directory:
   `.obsidian/plugins/`
4. Confirm the extracted folder is named `sprig` and contains `manifest.json`, `main.js`, and `styles.css`.
5. In Obsidian, open **Settings → Community plugins** and enable **Sprig**.

This project does not yet publish a downloadable release. The local packaging process creates the same plugin folder structure needed for manual installation.

### Create a Garden

1. Open Obsidian's Command Palette with `Ctrl + P` (or `Cmd + P` on macOS).
2. Run **Sprig: Create new garden**.

Sprig creates a uniquely named Markdown file at the root of your vault and opens it in the Garden workspace. Each invocation creates a separate Garden. Existing Garden files can be opened from Obsidian's File Explorer.

## Using a Garden

### Capture and edit thoughts

- Select a thought's **+** button to create a child thought. The new thought opens in edit mode.
- Select **Edit** on an existing thought to modify its Markdown content.
- Use **Save** to commit an edit or **Cancel** to discard it.

Thoughts have content rather than a separate title field. Use a sentence, question, fragment, or longer Markdown as the thought itself.

### Navigate and arrange

- Drag the empty canvas to pan.
- Use the mouse wheel to zoom.
- Drag a thought's top bar to move it. Select multiple thoughts to move them together.
- Use **Organize Garden** to arrange the complete Garden, or **Organize children** to arrange a thought's descendants. Both apply immediately and can be undone.
- Use **Move under…** in a thought's menu to change its parent.
- Use the workspace controls or the pane's options menu to return to the root, fit the Garden to the view, undo, redo, or organize the Garden.

### Search and delete

- Search from the field in the upper-left of the workspace. Results are limited to the currently open Garden and can be selected to navigate to a thought.
- Use a thought's ellipsis menu for actions such as reparenting and deletion.
- Deleting a thought reconnects its direct children to that thought's parent. Descendants and their content are preserved. Deletion can be undone.
- **Delete All Children** immediately removes the selected thought's entire descendant subtree while keeping the selected thought. Deletion can be undone.

## Garden File Format

Each Garden is stored in one Markdown file. The YAML frontmatter identifies the file and declares its data-format version and stable identity:

```yaml
---
sprig-plugin: garden
sprig:
  version: 1
  id: <garden-uuid>
---
```

- `sprig-plugin: garden` identifies the file as a Sprig Garden.
- `sprig.version` declares the Garden data format. It is independent of the plugin's release version.
- `sprig.id` is the stable identity of the Garden and remains unchanged when the file is renamed or moved.

Thought content, parent relationships, and canvas positions are stored in delimited Markdown comment blocks below the frontmatter. The Markdown file is the source of truth.

Format version 1 is the initial supported format. Sprig rejects missing or unsupported format versions rather than guessing how to interpret the file. Future format changes should preserve compatibility with version 1 where possible; any incompatible change requires an explicit migration.

Ordinary Markdown notes are not routed to the Garden workspace.

## Development

### Requirements

- Node.js and npm
- The `zip` command-line utility for packaging

### Install dependencies

Run once after cloning the repository, or whenever dependencies change:

```bash
npm install
```

### Code quality and tests

Run the configured static analysis and verify source formatting:

```bash
npm run lint
npm run format:check
```

Apply the configured formatting rules when making source changes:

```bash
npm run format
```

Run the automated graph-core unit tests:

```bash
npm test
```

### Build

Compile and bundle the plugin:

```bash
npm run build
```

### Package for Obsidian

Create a deployable, versioned ZIP archive:

```bash
npm run package
```

The package command runs the build, validates the required deployment files, and creates:

```text
dist/sprig-<version>.zip
```

The archive contains a top-level `sprig/` directory with only `manifest.json`, `main.js`, and `styles.css`. It is ready to extract into `.obsidian/plugins/`. Intermediate staging files are kept under the ignored `dist/` directory and cleaned up automatically.

## License

Sprig is released under the [MIT License](LICENSE). Third-party dependencies remain subject to their respective licenses.
