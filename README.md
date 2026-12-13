# Sprig (development build)

This project builds the Sprig Obsidian plugin.

## Build and package

Requires Node.js, npm, and the `zip` command-line utility.

Install dependencies once with:

```bash
npm install
```

Build the plugin without packaging:

```bash
npm run build
```

Create a deployable Obsidian plugin archive:

```bash
npm run package
```

The packaging command builds the plugin, validates the required deployment files, and creates a versioned archive at `dist/sprig-<version>.zip`. The archive contains a top-level `sprig/` directory with only `manifest.json`, `main.js`, and `styles.css`, ready to extract into `.obsidian/plugins/`. Intermediate staging files remain under the ignored `dist/` directory and are cleaned up automatically.

To install manually, extract the archive into:

```text
<Vault>/.obsidian/plugins/
```

The resulting plugin directory should be `.obsidian/plugins/sprig/`. Enable Sprig in Obsidian's Community Plugins settings.

## Creating and opening Gardens

Sprig has one command: **Sprig: Create new garden**. Run it from Obsidian's Command Palette (`Ctrl + P`) whenever you want a new, independent thinking space.

Each invocation creates a standalone Markdown file at the vault root:

- `untitled-sprig-garden.md`
- `untitled-sprig-garden-2.md`
- `untitled-sprig-garden-3.md`
- and so on.

The new Garden opens immediately in its graphical workspace. Opening an existing Sprig Garden from Obsidian's File Explorer also opens the graphical workspace automatically. Sprig selectively routes Garden files to its custom TextFileView; ordinary Markdown notes continue to open normally.

## Garden file format

Every newly created or saved Garden uses this YAML frontmatter:

```yaml
---
sprig-plugin: garden
sprig:
  version: 1
  id: <garden-uuid>
---
```

- `sprig-plugin: garden` identifies the file as a Sprig Garden.
- `sprig.version` identifies the Garden data format, independently of the Sprig plugin version.
- `sprig.id` is the stable identity of the Garden and is preserved when the file is renamed or moved.

Thought content, parent relationships, and node positions are stored in delimited Markdown comment blocks below the frontmatter. The Markdown file is the source of truth.

Older Garden files created before the explicit `sprig-plugin` marker remain supported when their historical Sprig metadata and thought-block structure are present. Sprig adds the canonical marker the next time it saves such a file. A declared data-format version that Sprig does not support is reported as an error rather than being interpreted as version 1.

A dedicated text-view toggle may be considered separately in the future. External edits to the serialized Garden structure are not intended as a normal workflow.

## Garden interactions

- Create child thoughts from a node's plus button; new children enter inline editing immediately.
- Edit existing thoughts with the explicit Edit button, then Save or Cancel.
- Drag empty canvas to pan the workspace.
- Click a thought or its top bar to select it; hold Shift and drag empty canvas to marquee-select. Shift-click adds or toggles thoughts in the selection.
- Click empty background (without dragging) to clear the selection; dragging the background pans without changing selection. Escape does not clear workspace selection. Drag a thought from its top bar to move it. Zoom with the wheel.
- Delete non-root thoughts and reparent their children to the deleted thought's parent.
- Use **Delete All Children** in a node's ellipsis menu to remove its entire descendant subtree after confirmation.
- Graph changes and node positions are saved to the same `.md` file.
