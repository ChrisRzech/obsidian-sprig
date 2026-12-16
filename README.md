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

1. Clone the repository and install dependencies with `npm ci`.
2. Run `npm run build`.
3. Copy `main.js`, `manifest.json`, and `styles.css` into your vault's `.obsidian/plugins/sprig/` directory (create the directory if necessary).
4. In Obsidian, open **Settings → Community plugins** and enable **Sprig**.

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

### Build

```bash
npm run build
```

The build generates `main.js` in the repository root. Copy `main.js`, `manifest.json`, and `styles.css` into `.obsidian/plugins/sprig/` in a test vault to install the local build.

### Release

Sprig uses a tag-driven release process. Merging changes into `trunk` does not publish a release. A release is prepared locally, validated by GitHub Actions, and published manually after reviewing the generated draft.

#### Before releasing

1. Confirm that the changes intended for the release are merged into `trunk`.
2. Decide that the current build is ready for distribution. Early public feedback releases should use a `0.x` version; they are opportunities to gather feedback, not a claim that the plugin is feature-complete.
3. Choose a new stable Semantic Version (`MAJOR.MINOR.PATCH`) greater than the current plugin version. For example, use `0.2.0` when moving from `0.1.0`.

#### Prepare the release

Start from a clean, up-to-date `trunk` checkout:

```bash
git fetch
git switch trunk
git reset --hard origin/trunk
```

Preview the release first:

```bash
npm ci
npm run release -- 0.2.0 --dry-run
```

The dry run fetches remote refs and checks that local `trunk` is synchronized. It validates the requested version and previews the files, commit, tag, and push without changing files or creating commits, tags, or remote refs.

If the preview is correct and you are ready to create the release, run the command without `--dry-run`:

```bash
npm run release -- 0.2.0
```

The script requires a clean, synchronized `trunk` checkout and a version greater than the current version. It updates the versions in `manifest.json`, `package.json`, and `package-lock.json`, creates a release commit and annotated Git tag, and atomically pushes the `trunk` commit and tag to GitHub. It asks for confirmation before making these changes. Treat this as the release-creation step: do not reuse a version or tag that has already been pushed.

#### Validate and publish the draft

Pushing the tag starts the GitHub Actions release workflow. Monitor the workflow run in the repository's **Actions** tab. It validates that the tag matches the versions in the plugin files, runs the quality checks, builds the plugin, generates provenance attestations, and creates a **draft GitHub Release**.

Once the workflow succeeds:

1. Open the draft release in the repository's **Releases** page.
2. Review the generated release notes.
3. Confirm that `main.js`, `manifest.json`, and `styles.css` are attached.
4. Publish the draft when the notes and assets are correct.

The workflow creates a draft; it does not publish the release automatically.

#### Distribute and collect feedback

After publishing, share the release with early testers. One option is to distribute it through [BRAT](https://github.com/TfTHacker/obsidian42-brat), using the Sprig repository as the beta plugin source. Invite testers to install it, report problems, and share feedback. Use that feedback to guide subsequent fixes and releases.

## License

Sprig is released under the [MIT License](LICENSE). Third-party dependencies remain subject to their respective licenses.
