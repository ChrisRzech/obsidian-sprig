import { TFile, normalizePath, type App, Notice } from 'obsidian';
import type { Graph } from '../graph/Graph';
import type { Thought } from '../graph/Thought';
import {
  serializeGraph,
  parseGraph,
  isSprigFile,
  getGraphFrontmatter,
  getNoteBody,
  type SprigFrontmatter
} from './GraphFile';

export class GraphManager {
  file: TFile | null = null;
  graph: Graph | null = null;
  private frontmatter: SprigFrontmatter = {};
  private lastSavedContent = '';
  private saveTimer: number | null = null;
  private writing = false;

  constructor(private app: App) {}

  static isGraphContent(content: string): boolean {
    return isSprigFile(content);
  }

  get isWriting(): boolean {
    return this.writing;
  }

  async createNew(): Promise<TFile> {
    const folder = 'Sprig';
    if (!this.app.vault.getAbstractFileByPath(folder)) {
      await this.app.vault.createFolder(folder);
    }

    let path = normalizePath('Sprig/Thoughts.md');
    let suffix = 2;
    while (this.app.vault.getAbstractFileByPath(path)) {
      path = normalizePath(`Sprig/Thoughts ${suffix++}.md`);
    }

    const root: Thought = {
      id: crypto.randomUUID(),
      parentId: null,
      position: { x: 0, y: 0 },
      content: ''
    };
    const graph: Graph = { id: crypto.randomUUID(), nodes: new Map([[root.id, root]]) };
    const file = await this.app.vault.create(path, serializeGraph(graph));
    return file;
  }

  async convert(file: TFile): Promise<Graph> {
    const content = await this.app.vault.cachedRead(file);
    if (isSprigFile(content)) {
      try {
        return await this.load(file);
      } catch {
        // A note with the marker but without initialized graph metadata is
        // initialized below rather than being left in a half-converted state.
      }
    }

    const frontmatter = getGraphFrontmatter(content);
    const root: Thought = {
      id: crypto.randomUUID(),
      parentId: null,
      position: { x: 0, y: 0 },
      content: getNoteBody(content)
    };
    const graph: Graph = { id: crypto.randomUUID(), nodes: new Map([[root.id, root]]) };
    const serialized = serializeGraph(graph, frontmatter);

    this.file = file;
    this.graph = graph;
    this.frontmatter = {
      ...frontmatter,
      'sprig-plugin': 'graph',
      sprig: { version: 1, id: graph.id }
    };
    await this.writeInitial(serialized);
    return graph;
  }

  async load(file: TFile): Promise<Graph> {
    const content = await this.app.vault.cachedRead(file);
    if (!isSprigFile(content)) {
      throw new Error('This note is not marked as a Sprig graph. Convert it first using the Sprig command.');
    }

    this.file = file;
    this.frontmatter = getGraphFrontmatter(content);
    this.graph = parseGraph(content);
    this.lastSavedContent = content;
    return this.graph;
  }

  async reload(): Promise<Graph> {
    if (!this.file) throw new Error('No Sprig file is currently open.');
    return this.load(this.file);
  }

  clear(): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.file = null;
    this.graph = null;
    this.frontmatter = {};
    this.lastSavedContent = '';
  }

  scheduleSave(): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.save().catch(error => {
        new Notice(`Sprig could not save this graph: ${String(error)}`);
      });
    }, 450);
  }

  async save(): Promise<void> {
    if (!this.file || !this.graph) return;
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }

    const current = await this.app.vault.cachedRead(this.file);
    if (current !== this.lastSavedContent) {
      this.frontmatter = getGraphFrontmatter(current);
      this.graph = parseGraph(current);
      this.lastSavedContent = current;
      throw new Error('The Markdown file changed outside the graph view. Its latest content was reloaded; please retry your graph change.');
    }

    const serialized = serializeGraph(this.graph, this.frontmatter);
    if (serialized === current) return;

    this.writing = true;
    try {
      await this.app.vault.modify(this.file, serialized);
      this.lastSavedContent = serialized;
    } finally {
      this.writing = false;
    }
  }

  private async writeInitial(content: string): Promise<void> {
    if (!this.file) return;
    this.writing = true;
    try {
      await this.app.vault.modify(this.file, content);
      this.lastSavedContent = content;
    } finally {
      this.writing = false;
    }
  }
}
