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

Enable Sprig in Obsidian's Community Plugins settings, then run **Open Sprig workspace** from the command palette.

## Current behavior

- Creates a graph at `Sprig/Thoughts.md` if no valid Sprig graph exists in the vault.
- Stores the graph as Markdown with YAML graph metadata and JSON thought-boundary comments.
- Creates child thoughts from a node's plus button and immediately opens inline editing.
- Click a thought's content to edit it; blur commits the edit.
- Drag thoughts from their top bar; pan from empty canvas; zoom with the wheel.
- Deletes non-root thoughts and reparents their children to the deleted thought's parent.
- Saves graph content and node positions back to the Markdown file.

This is an early implementation. It currently opens the first valid Sprig graph found in the vault; graph selection and external-file-change reconciliation are not implemented yet.
