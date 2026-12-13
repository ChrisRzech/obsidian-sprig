import { Plugin, WorkspaceLeaf, TextFileView, Notice, TFile, ViewState } from 'obsidian';
import { around } from 'monkey-around';
import { GraphRenderer } from './workspace/GraphRenderer';
import { GraphManager } from './persistence/GraphManager';

export const SPRIG_VIEW_TYPE = 'sprig-workspace';

export default class SprigPlugin extends Plugin {
  private loaded = false;

  async onload(): Promise<void> {
    this.registerView(SPRIG_VIEW_TYPE, leaf => new SprigView(leaf, this));

    this.addCommand({
      id: 'create-new-garden',
      name: 'Create new garden',
      callback: () => { void this.createNewGraph(); }
    });

    // Match Kanban's routing pattern: inspect parsed frontmatter synchronously
    // before allowing Obsidian to construct the native Markdown view.
    const app = this.app;
    const plugin = this;
    this.register(around(WorkspaceLeaf.prototype, {
      setViewState(next: WorkspaceLeaf['setViewState']) {
        return function (
          this: WorkspaceLeaf,
          state: ViewState,
          eState?: Record<string, unknown>
        ): Promise<void> {
          if (!plugin.loaded) return next.call(this, state, eState);

          const filePath = state.type === 'markdown' && state.state?.file;
          if (typeof filePath === 'string') {
            const frontmatter = app.metadataCache.getCache(filePath)?.frontmatter;
            if (frontmatter?.['sprig-plugin'] === 'graph') {
              return next.call(this, { ...state, type: SPRIG_VIEW_TYPE }, eState);
            }
          }

          return next.call(this, state, eState);
        };
      }
    }));

    // If MetadataCache has not parsed the file when it is first clicked,
    // let the native transition finish, then route the still-open leaf.
    this.registerEvent(this.app.metadataCache.on('changed', file => {
      if (this.loaded && this.isGarden(file.path)) this.routeOpenLeavesFor(file.path);
    }));

    // Workspace restoration may have opened notes before this plugin loaded.
    this.app.workspace.onLayoutReady(() => this.routeOpenGardenLeaves());
    this.loaded = true;
  }

  onunload(): void {
    this.loaded = false;
    this.app.workspace.detachLeavesOfType(SPRIG_VIEW_TYPE);
  }

  private isGarden(path: string): boolean {
    return this.app.metadataCache.getCache(path)?.frontmatter?.['sprig-plugin'] === 'graph';
  }

  private routeOpenGardenLeaves(): void {
    this.app.workspace.iterateAllLeaves(leaf => {
      const state = leaf.getViewState();
      const filePath = state.type === 'markdown' && state.state?.file;
      if (typeof filePath === 'string' && this.isGarden(filePath)) {
        this.routeLeaf(leaf, filePath);
      }
    });
  }

  private routeOpenLeavesFor(filePath: string): void {
    this.app.workspace.iterateAllLeaves(leaf => {
      const state = leaf.getViewState();
      if (state.type === 'markdown' && state.state?.file === filePath) {
        this.routeLeaf(leaf, filePath);
      }
    });
  }

  private routeLeaf(leaf: WorkspaceLeaf, filePath: string): void {
    // Obsidian drops nested setViewState calls while a leaf is transitioning.
    window.setTimeout(() => {
      const current = leaf.getViewState();
      if (current.type !== 'markdown' || current.state?.file !== filePath || !this.isGarden(filePath)) return;
      void leaf.setViewState({ ...current, type: SPRIG_VIEW_TYPE });
    }, 0);
  }

  private async createNewGraph(): Promise<void> {
    try {
      const manager = new GraphManager(this.app);
      const file = await manager.createNew();
      await this.openGraph(file);
    } catch (error) {
      new Notice(`Sprig could not create a garden: ${String(error)}`);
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
      state: { file: file.path },
      active: true
    });
    this.app.workspace.revealLeaf(leaf);
  }
}

class SprigView extends TextFileView {
  private manager: GraphManager;
  private renderer: GraphRenderer | null = null;
  private workspaceEl: HTMLDivElement | null = null;
  private titleEl: HTMLDivElement | null = null;
  private subtitleEl: HTMLDivElement | null = null;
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
    this.contentEl.empty();
    this.contentEl.addClass('sprig-view');

    const header = this.contentEl.createDiv({ cls: 'sprig-header' });
    this.titleEl = header.createDiv({ cls: 'sprig-header-title', text: 'Sprig' });
    this.subtitleEl = header.createDiv({
      cls: 'sprig-header-subtitle',
      text: 'Explore the connections between your thoughts.'
    });
    this.workspaceEl = this.contentEl.createDiv({ cls: 'sprig-workspace' });
    this.updateHeader();

    // TextFileView can deliver file data before or after onOpen. Keep parse
    // errors until the graphical container exists so they are never invisible.
    if (this.pendingLoadError) {
      this.showError(this.pendingLoadError);
    } else if (this.manager.graph) {
      await this.renderGraph();
    }
  }

  getViewData(): string {
    return this.manager.getData();
  }

  setViewData(data: string, clear: boolean): void {
    if (clear) this.clear();

    try {
      this.manager.setData(data);
      this.pendingLoadError = null;
      if (this.workspaceEl) void this.renderGraph(this.renderer !== null);
    } catch (error) {
      this.pendingLoadError = error instanceof Error ? error.message : String(error);
      this.renderer?.unload();
      this.renderer = null;
      this.showError(this.pendingLoadError);
    }

    this.updateHeader();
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

  private async renderGraph(preserveViewport = false): Promise<void> {
    if (!this.workspaceEl || !this.manager.graph) return;

    try {
      if (!this.renderer) {
        this.renderer = new GraphRenderer(this.plugin, () => this.requestSave());
      }
      await this.renderer.render(this.workspaceEl, this.manager.graph, preserveViewport);
    } catch (error) {
      this.showError(String(error));
    }
  }

  private updateHeader(): void {
    if (this.titleEl) this.titleEl.setText(this.file?.basename ?? 'Sprig');
    if (this.subtitleEl) this.subtitleEl.setText(this.file?.path ?? 'No garden selected');
  }

  private showError(message: string): void {
    this.pendingLoadError = message;
    if (!this.workspaceEl) return;
    this.workspaceEl.empty();
    this.workspaceEl.createEl('p', { cls: 'sprig-graph-error', text: message });
  }
}
