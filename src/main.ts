import { Plugin, WorkspaceLeaf, ItemView, Notice } from 'obsidian';
import { GraphRenderer } from './workspace/GraphRenderer';
import { GraphManager } from './persistence/GraphManager';
export const SPRIG_VIEW_TYPE = 'sprig-workspace';
export default class SprigPlugin extends Plugin {
  async onload(): Promise<void> {
    this.registerView(SPRIG_VIEW_TYPE, leaf => new SprigView(leaf, this));
    this.addRibbonIcon('git-branch', 'Open Sprig workspace', () => { void this.activateView(); });
    this.addCommand({ id: 'open-sprig-workspace', name: 'Open Sprig workspace', callback: () => { void this.activateView(); } });
  }
  onunload(): void { this.app.workspace.detachLeavesOfType(SPRIG_VIEW_TYPE); }
  private async activateView(): Promise<void> {
    const leaves = this.app.workspace.getLeavesOfType(SPRIG_VIEW_TYPE); let leaf: WorkspaceLeaf;
    if (leaves.length) leaf = leaves[0]; else { leaf = this.app.workspace.getLeaf(true); await leaf.setViewState({ type: SPRIG_VIEW_TYPE, active: true }); }
    this.app.workspace.revealLeaf(leaf);
  }
}
class SprigView extends ItemView {
  private renderer: GraphRenderer | null = null;
  private manager: GraphManager;
  constructor(leaf: WorkspaceLeaf, private plugin: SprigPlugin) { super(leaf); this.manager = new GraphManager(plugin.app); }
  getViewType(): string { return SPRIG_VIEW_TYPE; }
  getDisplayText(): string { return 'Sprig'; }
  getIcon(): string { return 'git-branch'; }
  async onOpen(): Promise<void> {
    this.contentEl.empty(); this.contentEl.addClass('sprig-view');
    const header = this.contentEl.createDiv({ cls: 'sprig-header' });
    header.createEl('div', { cls: 'sprig-header-title', text: 'Sprig' });
    header.createEl('div', { cls: 'sprig-header-subtitle', text: 'Explore the connections between your thoughts.' });
    const workspace = this.contentEl.createDiv({ cls: 'sprig-workspace' });
    try {
      const graph = await this.manager.loadOrCreate();
      this.renderer = new GraphRenderer(this.plugin, () => this.manager.scheduleSave());
      await this.renderer.render(workspace, graph);
    } catch (error) {
      new Notice(`Sprig could not open the graph: ${String(error)}`);
      workspace.createEl('p', { text: 'Unable to open a Sprig graph. Check the console for details.' });
    }
  }
  async onClose(): Promise<void> {
    try { await this.manager.save(); } catch (error) { new Notice(`Sprig could not save: ${String(error)}`); }
    this.renderer?.unload(); this.renderer = null; this.contentEl.empty();
  }
}
