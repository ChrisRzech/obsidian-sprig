import { Plugin, WorkspaceLeaf, ItemView, Notice, TFile } from 'obsidian';
import { GraphRenderer } from './workspace/GraphRenderer';
import { GraphManager } from './persistence/GraphManager';

export const SPRIG_VIEW_TYPE = 'sprig-workspace';

export default class SprigPlugin extends Plugin {
  async onload(): Promise<void> {
    this.registerView(SPRIG_VIEW_TYPE, leaf => new SprigView(leaf, this));

    this.addRibbonIcon('git-branch', 'Open Sprig workspace', () => {
      void this.openCurrentOrCreate();
    });

    this.addCommand({
      id: 'open-sprig-workspace',
      name: 'Open Sprig workspace',
      callback: () => { void this.openCurrentOrCreate(); }
    });

    this.addCommand({
      id: 'create-sprig-graph',
      name: 'Create new Sprig graph',
      callback: () => { void this.createNewGraph(); }
    });

    this.addCommand({
      id: 'convert-current-note-to-sprig',
      name: 'Convert current note to Sprig graph',
      callback: () => { void this.convertCurrentNote(); }
    });

    this.addCommand({
      id: 'open-current-sprig-graph',
      name: 'Open current note as Sprig graph',
      callback: () => { void this.openCurrentGraph(); }
    });
  }

  onunload(): void {
    this.app.workspace.detachLeavesOfType(SPRIG_VIEW_TYPE);
  }

  private async openCurrentOrCreate(): Promise<void> {
    const file = this.app.workspace.getActiveFile();
    if (file?.extension === 'md') {
      const content = await this.app.vault.cachedRead(file);
      if (GraphManager.isGraphContent(content)) {
        await this.openGraph(file);
        return;
      }
    }
    await this.createNewGraph();
  }

  private async createNewGraph(): Promise<void> {
    try {
      const manager = new GraphManager(this.app);
      const file = await manager.createNew();
      await this.openGraph(file);
    } catch (error) {
      new Notice(`Sprig could not create a graph: ${String(error)}`);
    }
  }

  private async convertCurrentNote(): Promise<void> {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== 'md') {
      new Notice('Open a Markdown note before converting it to a Sprig graph.');
      return;
    }

    try {
      const manager = new GraphManager(this.app);
      await manager.convert(file);
      await this.openGraph(file);
      new Notice(`Converted "${file.basename}" into a Sprig graph.`);
    } catch (error) {
      new Notice(`Sprig could not convert this note: ${String(error)}`);
    }
  }

  private async openCurrentGraph(): Promise<void> {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== 'md') {
      new Notice('Open a Sprig Markdown file first.');
      return;
    }

    const content = await this.app.vault.cachedRead(file);
    if (!GraphManager.isGraphContent(content)) {
      new Notice('The current note is not marked as a Sprig graph. Use "Convert current note to Sprig graph" first.');
      return;
    }

    await this.openGraph(file);
  }

  private async openGraph(file: TFile): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(SPRIG_VIEW_TYPE)
      .find(leaf => leaf.view instanceof SprigView && leaf.view.file?.path === file.path);

    if (existing) {
      this.app.workspace.revealLeaf(existing);
      return;
    }

    const leaf: WorkspaceLeaf = this.app.workspace.getLeaf(true);
    await leaf.setViewState({
      type: SPRIG_VIEW_TYPE,
      state: { file: file.path },
      active: true
    });
    this.app.workspace.revealLeaf(leaf);
  }
}

class SprigView extends ItemView {
  file: TFile | null = null;
  private manager: GraphManager;
  private renderer: GraphRenderer | null = null;
  private workspaceEl: HTMLDivElement | null = null;
  private titleEl: HTMLDivElement | null = null;
  private subtitleEl: HTMLDivElement | null = null;

  constructor(leaf: WorkspaceLeaf, private plugin: SprigPlugin) {
    super(leaf);
    this.manager = new GraphManager(plugin.app);
    this.navigation = true;
  }

  getViewType(): string { return SPRIG_VIEW_TYPE; }
  getDisplayText(): string { return this.file?.basename ?? 'Sprig'; }
  getIcon(): string { return 'git-branch'; }

  getState(): Record<string, unknown> {
    return { file: this.file?.path ?? null };
  }

  async setState(state: unknown): Promise<void> {
    const path = typeof state === 'object' && state !== null && 'file' in state
      ? (state as { file?: unknown }).file
      : null;
    if (typeof path !== 'string') return;

    const file = this.app.vault.getFileByPath(path);
    if (!file) {
      this.file = null;
      this.showError(`The Sprig file "${path}" could not be found.`);
      return;
    }
    await this.loadFile(file);
  }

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

    this.registerEvent(this.app.vault.on('modify', file => {
      if (file === this.file && !this.manager.isWriting) void this.reloadExternalChanges();
    }));
    this.registerEvent(this.app.vault.on('rename', file => {
      if (file === this.file) this.updateHeader();
    }));
    this.registerEvent(this.app.vault.on('delete', file => {
      if (file === this.file) {
        this.file = null;
        this.renderer?.unload();
        this.renderer = null;
        this.manager.clear();
        this.showError('This Sprig file was deleted.');
      }
    }));

    if (this.file) await this.loadFile(this.file);
  }

  async onClose(): Promise<void> {
    try {
      await this.manager.save();
    } catch (error) {
      new Notice(`Sprig could not save: ${String(error)}`);
    }
    this.renderer?.unload();
    this.renderer = null;
    this.workspaceEl = null;
    this.contentEl.empty();
  }

  private async loadFile(file: TFile): Promise<void> {
    this.file = file;
    this.updateHeader();
    if (!this.workspaceEl) return;

    try {
      const graph = await this.manager.load(file);
      this.renderer?.unload();
      this.renderer = new GraphRenderer(this.plugin, () => this.manager.scheduleSave());
      await this.renderer.render(this.workspaceEl, graph);
    } catch (error) {
      this.renderer?.unload();
      this.renderer = null;
      this.showError(String(error));
    }
  }

  private async reloadExternalChanges(): Promise<void> {
    if (!this.file || !this.workspaceEl) return;
    try {
      const graph = await this.manager.reload();
      if (this.renderer) await this.renderer.render(this.workspaceEl, graph, true);
    } catch (error) {
      this.showError(`The Markdown file could not be read as a Sprig graph: ${String(error)}`);
    }
  }

  private updateHeader(): void {
    if (this.titleEl) this.titleEl.setText(this.file?.basename ?? 'Sprig');
    if (this.subtitleEl) this.subtitleEl.setText(this.file?.path ?? 'No graph selected');
  }

  private showError(message: string): void {
    if (!this.workspaceEl) return;
    this.workspaceEl.empty();
    this.workspaceEl.createEl('p', { cls: 'sprig-graph-error', text: message });
  }
}
