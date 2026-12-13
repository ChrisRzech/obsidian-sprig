import { Plugin, WorkspaceLeaf, TextFileView, Notice, TFile } from 'obsidian';
import { around } from 'monkey-around';
import { GraphRenderer } from './workspace/GraphRenderer';
import { GraphManager } from './persistence/GraphManager';
import { hasLegacySprigMetadata, isSprigGardenFrontmatter, isSprigFile } from './persistence/GraphFile';

export const SPRIG_VIEW_TYPE = 'sprig-workspace';

export default class SprigPlugin extends Plugin {
  async onload(): Promise<void> {
    this.registerView(SPRIG_VIEW_TYPE, leaf => new SprigView(leaf, this));
    this.registerMarkdownGardenRouting();

    this.addCommand({
      id: 'create-new-garden',
      name: 'Create new garden',
      callback: () => { void this.createNewGraph(); }
    });

    this.addCommand({
      id: 'organize-current-garden',
      name: 'Organize current Garden',
      checkCallback: checking => {
        const view = this.app.workspace.getActiveViewOfType(SprigView);
        if (!view) return false;
        if (!checking) view.organizeGraph();
        return true;
      }
    });

    this.addCommand({
      id: 'fit-current-garden',
      name: 'Fit current Garden to view',
      checkCallback: checking => {
        const view = this.app.workspace.getActiveViewOfType(SprigView);
        if (!view) return false;
        if (!checking) view.fitGarden();
        return true;
      }
    });

    this.addCommand({
      id: 'go-to-garden-root',
      name: 'Go to Garden root',
      checkCallback: checking => {
        const view = this.app.workspace.getActiveViewOfType(SprigView);
        if (!view) return false;
        if (!checking) view.goToRoot();
        return true;
      }
    });
  }

  onunload(): void {
    this.app.workspace.detachLeavesOfType(SPRIG_VIEW_TYPE);
  }

  /**
   * Route only Sprig Garden files to the custom view. New files use the
   * explicit sprig-plugin discriminator. Older files are checked against
   * their historical metadata and thought-block signature before routing.
   */
  private registerMarkdownGardenRouting(): void {
    const app = this.app;
    this.register(around(WorkspaceLeaf.prototype as any, {
      setViewState: (next: (...args: any[]) => Promise<void>) =>
        async function (this: WorkspaceLeaf, state: any, ...args: any[]): Promise<void> {
          if (state?.type === 'markdown') {
            const filePath = state.state?.file;
            const abstractFile = typeof filePath === 'string'
              ? app.vault.getAbstractFileByPath(filePath)
              : null;

            if (abstractFile instanceof TFile) {
              const cache = app.metadataCache.getFileCache(abstractFile);
              const frontmatter = cache?.frontmatter;
              let isGarden = isSprigGardenFrontmatter(frontmatter);

              // Only read legacy candidates (or files not indexed yet). This
              // keeps ordinary Markdown notes on Obsidian's normal path.
              if (!isGarden && (!cache || hasLegacySprigMetadata(frontmatter))) {
                try {
                  isGarden = isSprigFile(await app.vault.cachedRead(abstractFile));
                } catch {
                  // A failed read must not prevent Obsidian opening the note.
                }
              }

              if (isGarden) {
                state = { ...state, type: SPRIG_VIEW_TYPE };
              }
            }
          }

          return next.call(this, state, ...args);
        }
    }));
  }

  private async createNewGraph(): Promise<void> {
    try {
      const manager = new GraphManager(this.app);
      const file = await manager.createNew();
      await this.openGraph(file);
    } catch (error) {
      new Notice('Sprig could not create a garden: ' + String(error));
    }
  }

  private async openGraph(file: TFile): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(SPRIG_VIEW_TYPE)
      .find(leaf => leaf.view instanceof SprigView && leaf.view.file?.path === file.path);
    if (existing) {
      this.app.workspace.revealLeaf(existing);
      return;
    }

    const leaf = this.app.workspace.getLeaf(true);
    await leaf.setViewState({
      type: SPRIG_VIEW_TYPE,
      state: { file: file.path }
    });
    this.app.workspace.revealLeaf(leaf);
  }
}

class SprigView extends TextFileView {
  private manager: GraphManager;
  private renderer: GraphRenderer | null = null;
  private workspaceEl: HTMLDivElement | null = null;
  private pendingLoadError: string | null = null;

  constructor(leaf: WorkspaceLeaf, private plugin: SprigPlugin) {
    super(leaf);
    this.manager = new GraphManager(plugin.app);
    this.navigation = true;
  }

  getViewType(): string { return SPRIG_VIEW_TYPE; }
  getDisplayText(): string { return this.file?.basename ?? 'Sprig'; }
  getIcon(): string { return 'git-branch'; }

  async onOpen(): Promise<void> {
    if (!this.workspaceEl) this.renderView();
  }

  getViewData(): string {
    return this.manager.getData();
  }

  setViewData(data: string, clear: boolean): void {
    if (clear) this.clear();
    try {
      this.manager.setData(data);
      this.pendingLoadError = null;
    } catch (error) {
      this.pendingLoadError = error instanceof Error ? error.message : String(error);
      this.renderer?.unload();
      this.renderer = null;
    }
    this.renderView();
  }

  clear(): void {
    this.renderer?.unload();
    this.renderer = null;
    this.manager.clear();
    this.pendingLoadError = null;
    this.workspaceEl?.empty();
  }

  async onClose(): Promise<void> {
    this.clear();
    this.workspaceEl = null;
    this.contentEl.empty();
  }

  organizeGraph(): void {
    this.renderer?.organizeGraph();
  }

  fitGarden(): void {
    this.renderer?.fitGarden();
  }

  goToRoot(): void {
    this.renderer?.goToRoot();
  }

  private renderView(): void {
    this.contentEl.empty();
    this.contentEl.addClass('sprig-view');
    this.workspaceEl = this.contentEl.createDiv({ cls: 'sprig-workspace' });
    if (this.pendingLoadError) {
      this.showError(this.pendingLoadError);
    } else if (this.manager.graph) {
      void this.renderGraph();
    } else {
      this.workspaceEl.createEl('p', { cls: 'sprig-graph-error', text: 'No garden data is loaded.' });
    }
  }

  private async renderGraph(preserveViewport = false): Promise<void> {
    if (!this.workspaceEl || !this.manager.graph) return;
    try {
      if (!this.renderer) this.renderer = new GraphRenderer(this.plugin, () => this.requestSave());
      await this.renderer.render(this.workspaceEl, this.manager.graph, preserveViewport);
    } catch (error) {
      this.showError(error instanceof Error ? error.message : String(error));
    }
  }

  private showError(message: string): void {
    this.pendingLoadError = message;
    if (!this.workspaceEl) return;
    this.workspaceEl.empty();
    this.workspaceEl.createEl('p', { cls: 'sprig-graph-error', text: message });
  }
}
