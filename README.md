# Sprig (development build)

This project builds the Sprig Obsidian plugin.

## Build

Requires Node.js and npm.

```bash
npm install
npm run build
```

The build produces `main.js` alongside `manifest.json` and `styles.css`.

## Install in Obsidian

Copy `manifest.json`, `main.js`, and `styles.css` into:

```text
<Vault>/.obsidian/plugins/sprig/
```

Enable Sprig in Obsidian's Community Plugins settings.

## Creating and opening gardens

Sprig has one command: **Sprig: Create new garden**. Run it from Obsidian's Command Palette (`Ctrl + P`) whenever you want a new, independent thinking space.

Each invocation creates a standalone Markdown-based `.sprig` file at the vault root:

- `untitled-sprig-garden.sprig`
- `untitled-sprig-garden-2.sprig`
- `untitled-sprig-garden-3.sprig`
- and so on.

The new garden opens immediately in its graphical workspace. Opening any existing `.sprig` file from Obsidian's File Explorer also opens the graphical workspace automatically. Obsidian selects Sprig's TextFileView through native extension registration; ordinary Markdown notes continue to open normally.

Each garden file stores the complete graph: its identity, thought content, parent relationships, and node positions. The file contents remain readable Markdown and are the source of truth. A dedicated text-view toggle may be considered separately in the future.

## Garden interactions

- Create child thoughts from a node's plus button; new children enter inline editing immediately.
- Edit existing thoughts with the explicit Edit button, then Save or Cancel.
- Drag thoughts from their top bar; pan from empty canvas; zoom with the wheel.
- Delete non-root thoughts and reparent their children to the deleted thought's parent.
- Use **Delete All Children** in a node's ellipsis menu to remove its entire descendant subtree after confirmation.
- Graph changes and node positions are saved to the same `.sprig` file.

This is an early implementation. External edits to a garden's Markdown serialization are not intended as a normal workflow.
