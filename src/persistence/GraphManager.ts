import { TFile, normalizePath, type App } from 'obsidian';
import type { Graph } from '../graph/Graph';
import type { Thought } from '../graph/Thought';
import { serializeGraph, parseGraph, isSprigFile, getGraphFrontmatter, type SprigFrontmatter } from './GraphFile';

export class GraphManager {
  graph: Graph | null = null;
  private frontmatter: SprigFrontmatter = {};

  constructor(private app: App) {}

  static isGraphContent(content: string): boolean {
    return isSprigFile(content);
  }

  static isGraphFrontmatter(frontmatter: unknown): boolean {
    if (typeof frontmatter !== 'object' || frontmatter === null || Array.isArray(frontmatter)) {
      return false;
    }
    const data = frontmatter as Record<string, unknown>;
    if (data['sprig-plugin'] === 'graph') return true;
    const sprig = data.sprig;
    return typeof sprig === 'object' && sprig !== null &&
      typeof (sprig as Record<string, unknown>).id === 'string';
  }

  async createNew(): Promise<TFile> {
    let path = normalizePath('untitled-sprig-garden.md');
    let suffix = 2;
    while (this.app.vault.getAbstractFileByPath(path)) {
      path = normalizePath('untitled-sprig-garden-' + suffix++ + '.md');
    }
    const root: Thought = { id: crypto.randomUUID(), parentId: null, position: { x: 0, y: 0 }, content: '' };
    const graph: Graph = { id: crypto.randomUUID(), nodes: new Map([[root.id, root]]) };
    return this.app.vault.create(path, serializeGraph(graph));
  }

  setData(content: string): void {
    if (!isSprigFile(content)) throw new Error('This file is not a Sprig garden.');
    this.frontmatter = getGraphFrontmatter(content);
    this.graph = parseGraph(content);
  }

  getData(): string {
    if (!this.graph) return '';
    return serializeGraph(this.graph, this.frontmatter);
  }

  clear(): void {
    this.graph = null;
    this.frontmatter = {};
  }
}
