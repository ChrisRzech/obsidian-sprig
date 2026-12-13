import { Plugin, WorkspaceLeaf, TextFileView, Notice, TFile } from 'obsidian';
import { GraphRenderer } from './workspace/GraphRenderer';
import { GraphManager } from './persistence/GraphManager';

export const SPRIG_VIEW_TYPE = 'sprig-workspace';

export default class SprigPlugin extends Plugin {
  async onload(): Promise<void> {
    this.registerView(SPRIG_VIEW_TYPE, leaf => new SprigView(leaf, this));
    // Let Obsidian select the custom view natively for every .sprig file.
    this.registerExtensions(['sprig'], SPRIG_VIEW_TYPE);

    this.addCommand({
      id: 'create-new-garden',
      name: 'Create new garden',
      callback: () => { void this.createNewGraph(); }
    });
  }

  onunload(): void {
    this.app.workspace.detachLeavesOfType(SPRIG_VIEW_TYPE);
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
    // openFile delegates extension-based view selection to Obsidian.
    await leaf.openFile(file);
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
    // If setViewData ran first, its render is already mounted. Avoid starting
    // a second asynchronous GraphRenderer render over the same container.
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
    // Parse and render directly from TextFileView's data callback, following
    // the same lifecycle pattern as Kanban's custom file view.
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
    this.titleEl = null;
    this.subtitleEl = null;
    this.contentEl.empty();
  }

  private renderView(): void {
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
