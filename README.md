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

## Working with gardens

A garden is an ordinary Markdown file with this YAML property:

```yaml
---
sprig-plugin: graph
---
```

Use **Sprig: Create new garden** in Obsidian's Command Palette (`Ctrl + P`) to create a new garden in the `Sprig/` folder, or open any Markdown note and run **Sprig: Convert current note to garden**. Conversion keeps the note's existing frontmatter properties and uses its current Markdown body as the root thought.

Use **Sprig: Open current note as garden** to open an already-designated graph in the graph workspace. The **Open Sprig workspace** command opens the active note if it is a Sprig graph; otherwise, it creates a new graph.

Each garden is stored in its own Markdown file. Repeating the creation command creates another independent garden (for example, `Garden.md`, `Garden 2.md`, and so on). Its YAML frontmatter stores the graph identity, and JSON thought-boundary comments store node IDs, parent relationships, and positions. The graph workspace and Obsidian's Markdown view operate on that same file.

Older Sprig garden files created before the `sprig-plugin: graph` property was introduced remain supported. The next save adds the explicit marker.

## Garden interactions

- Create child thoughts from a node's plus button; new children enter inline editing immediately.
- Edit existing thoughts with the explicit Edit button, then Save or Cancel.
- Drag thoughts from their top bar; pan from empty canvas; zoom with the wheel.
- Delete non-root thoughts and reparent their children to the deleted thought's parent.
- Use **Delete All Children** in a node's ellipsis menu to remove its entire descendant subtree after confirmation.
- Graph changes and node positions are saved to the same Markdown file.

This is an early implementation. External edits made in the Markdown view are reloaded into an open graph view when Obsidian reports the file modification. Concurrent edits from both views are guarded against overwriting newer file content.
