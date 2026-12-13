import { Plugin, WorkspaceLeaf, FileView, Notice, TFile, ViewState } from 'obsidian';
import { around } from 'monkey-around';
import { GraphRenderer } from './workspace/GraphRenderer';
import { GraphManager } from './persistence/GraphManager';

export const SPRIG_VIEW_TYPE = 'sprig-workspace';

export default class SprigPlugin extends Plugin {
  async onload(): Promise<void> {
    this.registerView(SPRIG_VIEW_TYPE, leaf => new SprigView(leaf, this));

    // Garden creation is the only user-facing Sprig command.
    this.addCommand({
      id: 'create-new-garden',
      name: 'Create new garden',
      callback: () => { void this.createNewGraph(); }
    });

    // Obsidian does not expose a frontmatter-conditional view registration API.
    // Route marked Markdown files before the Markdown view is constructed.
    // MetadataCache is a fast positive lookup; read the file when it has no
    // confirmed marker so startup/cache timing cannot silently bypass Sprig.
    const app = this.app;
    this.register(around(WorkspaceLeaf.prototype, {
      setViewState(next: WorkspaceLeaf['setViewState']) {
        return async function (
          this: WorkspaceLeaf,
          state: ViewState,
          eState?: Record<string, unknown>
        ): Promise<void> {
          const filePath = state.type === 'markdown' && state.state?.file;
          if (typeof filePath === 'string') {
            const cachedFrontmatter = app.metadataCache.getCache(filePath)?.frontmatter;
            let isGarden = cachedFrontmatter?.['sprig-plugin'] === 'graph';

            if (!isGarden) {
              const abstractFile = app.vault.getAbstractFileByPath(filePath);
              if (abstractFile instanceof TFile) {
                try {
                  const content = await app.vault.cachedRead(abstractFile);
                  isGarden = GraphManager.isGraphContent(content);
                } catch (error) {
                  // A failed detection must not prevent an ordinary Markdown
                  // file from opening in Obsidian's native view.
                  console.error('Sprig could not inspect a Markdown file:', filePath, error);
                }
              }
            }

            if (isGarden) {
              const sprigState: ViewState = { ...state, type: SPRIG_VIEW_TYPE };
              await next.call(this, sprigState, eState);
              return;
            }
          }

          await next.call(this, state, eState);
        };
      }
    }));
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

    const leaf: WorkspaceLeaf = this.app.workspace.getLeaf(true);
    await leaf.setViewState({
      type: SPRIG_VIEW_TYPE,
      state: { file: file.path },
      active: true
    });
    this.app.workspace.revealLeaf(leaf);
  }
}

class SprigView extends FileView {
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
        this.renderer?.unload();
        this.renderer = null;
        this.manager.clear();
        this.showError('This Sprig file was deleted.');
      }
    }));

    // FileView may deliver the file before or after onOpen, depending on the
    // workspace restoration path. onLoadFile also renders when the view exists.
    if (this.file) await this.loadFile(this.file);
  }

  async onLoadFile(file: TFile): Promise<void> {
    await this.loadFile(file);
  }

  async onUnloadFile(file: TFile): Promise<void> {
    if (this.file !== file) return;
    try {
      await this.manager.save();
    } catch (error) {
      new Notice(`Sprig could not save: ${String(error)}`);
    }
    this.renderer?.unload();
    this.renderer = null;
    this.manager.clear();
  }

  async onRename(file: TFile): Promise<void> {
    if (this.file === file) this.updateHeader();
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
      this.showError(`The garden file could not be read: ${String(error)}`);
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
