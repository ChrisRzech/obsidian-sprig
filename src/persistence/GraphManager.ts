import { TFile, normalizePath, type App } from 'obsidian';
import type { Graph } from '../graph/Graph';
import type { Thought } from '../graph/Thought';
import { serializeGraph, parseGraph, isSprigFile } from './GraphFile';

const DEFAULT_PATH = 'Sprig/Thoughts.md';
export class GraphManager {
  file: TFile | null = null;
  graph: Graph | null = null;
  private saveTimer: number | null = null;
  constructor(private app: App) {}

  async loadOrCreate(): Promise<Graph> {
    const files = this.app.vault.getMarkdownFiles();
    for (const file of files) {
      const text = await this.app.vault.cachedRead(file);
      if (isSprigFile(text)) {
        try { this.graph = parseGraph(text); this.file = file; return this.graph; } catch { /* continue searching for a valid graph */ }
      }
    }
    const folder = 'Sprig';
    if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
    let path = normalizePath(DEFAULT_PATH);
    let suffix = 2;
    while (this.app.vault.getAbstractFileByPath(path)) path = `Sprig/Thoughts ${suffix++}.md`;
    const root: Thought = { id: crypto.randomUUID(), parentId: null, position: { x: 0, y: 0 }, content: 'Start with a thought…' };
    this.graph = { id: crypto.randomUUID(), nodes: new Map([[root.id, root]]) };
    this.file = await this.app.vault.create(path, serializeGraph(this.graph));
    return this.graph;
  }

  scheduleSave(): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => { void this.save(); }, 450);
  }

  async save(): Promise<void> {
    if (!this.file || !this.graph) return;
    if (this.saveTimer !== null) { window.clearTimeout(this.saveTimer); this.saveTimer = null; }
    await this.app.vault.modify(this.file, serializeGraph(this.graph));
  }
}
