# Sprig (development build)

This project builds the Sprig Obsidian plugin.

## Build and package

Requires Node.js, npm, and the `zip` command.

Run `npm install` once after cloning or updating dependencies. To build and package a deployable plugin archive, run:

```bash
npm run package
```

This command runs the TypeScript checks and production build, then creates a versioned archive at `dist/sprig-<version>.zip`. The archive contains the required `sprig/` plugin directory with `manifest.json`, `main.js`, and `styles.css`. The `dist/` directory is generated output and is not committed.

The ZIP is ready to extract into an Obsidian vault's `.obsidian/plugins/` directory or attach to a GitHub Release. The script does not publish a release or create a Git tag; those remain deliberate release actions.

## Install in Obsidian

Extract the generated `dist/sprig-<version>.zip` into:

```text
<Vault>/.obsidian/plugins/
```

This creates `<Vault>/.obsidian/plugins/sprig/`. Reload Obsidian and enable Sprig in Community Plugins if it is not already enabled.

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
- Drag thoughts from their top bar; pan from empty canvas; zoom with the wheel.
- Delete non-root thoughts and reparent their children to the deleted thought's parent.
- Use **Delete All Children** in a node's ellipsis menu to remove its entire descendant subtree after confirmation.
- Graph changes and node positions are saved to the same `.md` file.
