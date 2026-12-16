import { Component, MarkdownRenderer, Menu, Platform, Notice, setIcon, setTooltip } from 'obsidian';
import type SprigPlugin from '../main';
import type { Graph, LayoutOrientation } from '../graph/Graph';
import { THOUGHT_OUTLINE_COLORS, type ThoughtOutlineColor } from '../graph/Thought';
import type { Thought } from '../graph/Thought';
import { GraphHistory, type GraphSnapshot } from '../graph/GraphHistory';
import {
  validateGraph,
  createChild,
  createCombinedThought,
  getParentIds,
  deleteThought,
  deleteThoughts,
  reparentThought,
  getDescendants,
  deleteAllChildren,
  calculateHybridGraphLayout,
} from '../graph/GraphOperations';

const NODE_WIDTH = 300;
const WORLD_PADDING = 220;
const MIN_ZOOM = 0.15;
const MIN_FIT_ZOOM = 0.001;
const MAX_ZOOM = 2;
type Interaction =
  | { kind: 'pan'; pointerId: number; x: number; y: number; startX: number; startY: number }
  | {
      kind: 'node';
      pointerId: number;
      x: number;
      y: number;
      thoughts: Array<{ thought: Thought; startX: number; startY: number }>;
      before: GraphSnapshot;
    }
  | {
      kind: 'marquee';
      pointerId: number;
      x: number;
      y: number;
      additive: boolean;
      initialSelection: Set<string>;
    }
  | null;
interface NodeEditControls {
  edit: HTMLButtonElement;
}

export class GraphRenderer {
  private component = new Component();
  private viewport: HTMLDivElement | null = null;
  private world: HTMLDivElement | null = null;
  private graph: Graph | null = null;
  private svg: SVGSVGElement | null = null;
  private offsetX = WORLD_PADDING;
  private offsetY = WORLD_PADDING;
  private translateX = 0;
  private translateY = 0;
  private zoom = 1;
  private interaction: Interaction = null;
  private selectedThoughtIds = new Set<string>();
  private moveThoughtId: string | null = null;
  private textSelectionPointerId: number | null = null;
  private textSelectionThoughtId: string | null = null;
  private marqueeElement: HTMLDivElement | null = null;
  private pendingCenterObserver: ResizeObserver | null = null;
  private nodeResizeObserver: ResizeObserver | null = null;
  private searchMatches: Thought[] = [];
  private activeSearchResultIndex = -1;
  private searchResultPosition: HTMLElement | null = null;
  private searchNavigation: HTMLElement | null = null;

  constructor(
    private plugin: SprigPlugin,
    private onChange: () => void,
    private history: GraphHistory,
  ) {
    this.component.load();
  }

  focusSearch(): void {
    const searchInput = this.viewport?.querySelector<HTMLInputElement>('.sprig-search-input');
    searchInput?.focus();
    searchInput?.select();
  }

  get canUndo(): boolean {
    return this.history.canUndo;
  }
  get canRedo(): boolean {
    return this.history.canRedo;
  }

  undo(): void {
    if (!this.graph || !this.history.undo(this.graph)) return;
    this.selectedThoughtIds = new Set(
      [...this.selectedThoughtIds].filter((id) => this.graph?.nodes.has(id)),
    );
    this.requestSave();
    void this.refresh();
  }

  redo(): void {
    if (!this.graph || !this.history.redo(this.graph)) return;
    this.selectedThoughtIds = new Set(
      [...this.selectedThoughtIds].filter((id) => this.graph?.nodes.has(id)),
    );
    this.requestSave();
    void this.refresh();
  }

  async render(container: HTMLElement, graph: Graph, preserveViewport = false): Promise<void> {
    const hadViewport = preserveViewport && this.world !== null;
    const previousOffsetX = this.offsetX;
    const previousOffsetY = this.offsetY;
    const previousTranslateX = this.translateX;
    const previousTranslateY = this.translateY;
    const previousZoom = this.zoom;

    this.detachInteractions();
    this.pendingCenterObserver?.disconnect();
    this.pendingCenterObserver = null;
    this.nodeResizeObserver?.disconnect();
    this.nodeResizeObserver = null;

    this.graph = graph;
    this.searchMatches = [];
    this.activeSearchResultIndex = -1;
    this.searchResultPosition = null;
    this.searchNavigation = null;
    container.empty();
    container.addClass('sprig-graph-viewport');
    this.viewport = container as HTMLDivElement;

    const errors = validateGraph(graph);
    if (errors.length) {
      const error = container.createDiv({ cls: 'sprig-graph-error' });
      error.createEl('h3', { text: 'Unable to display graph' });
      errors.forEach((e) => error.createEl('p', { text: e }));
      this.world = null;
      this.svg = null;
      return;
    }

    // Search is always visible and searches only the currently open Garden.
    const search = container.createDiv({ cls: 'sprig-search' });
    const searchBar = search.createDiv({ cls: 'sprig-search-bar' });
    const searchInput = searchBar.createEl('input', {
      cls: 'sprig-search-input',
      attr: {
        type: 'search',
        placeholder: 'Search thoughts…',
        'aria-label': 'Search thoughts in this Garden',
      },
    });
    const clearSearch = searchBar.createEl('button', {
      cls: 'sprig-search-clear',
      text: '×',
      attr: { type: 'button', 'aria-label': 'Clear search', title: 'Clear search' },
    });
    clearSearch.hidden = true;
    this.searchNavigation = searchBar.createDiv({ cls: 'sprig-search-navigation' });
    this.searchNavigation.hidden = true;
    const shortcutHint = searchBar.createSpan({
      cls: 'sprig-search-shortcut',
      attr: { 'aria-hidden': 'true' },
    });
    shortcutHint.setText(Platform.isMacOS ? '⌘ + F' : 'Ctrl + F');
    const previousResult = this.searchNavigation.createEl('button', {
      cls: 'sprig-search-nav-button',
      attr: { type: 'button', 'aria-label': 'Previous search result', title: 'Previous result' },
    });
    setIcon(previousResult, 'chevron-left');
    this.searchResultPosition = this.searchNavigation.createSpan({ cls: 'sprig-search-position' });
    const nextResult = this.searchNavigation.createEl('button', {
      cls: 'sprig-search-nav-button',
      attr: { type: 'button', 'aria-label': 'Next search result', title: 'Next result' },
    });
    setIcon(nextResult, 'chevron-right');
    previousResult.addEventListener('pointerdown', (event) => event.stopPropagation());
    nextResult.addEventListener('pointerdown', (event) => event.stopPropagation());
    previousResult.addEventListener('click', (event) => {
      event.stopPropagation();
      this.moveToAdjacentSearchResult(-1);
    });
    nextResult.addEventListener('click', (event) => {
      event.stopPropagation();
      this.moveToAdjacentSearchResult(1);
    });
    const searchResults = search.createDiv({ cls: 'sprig-search-results' });
    searchResults.hidden = true;
    searchInput.addEventListener('input', () => {
      clearSearch.hidden = !searchInput.value.length;
      this.updateSearchResults(searchInput.value, searchResults);
    });
    clearSearch.addEventListener('pointerdown', (event) => event.stopPropagation());
    clearSearch.addEventListener('click', (event) => {
      event.stopPropagation();
      searchInput.value = '';
      clearSearch.hidden = true;
      this.updateSearchResults('', searchResults);
      searchInput.focus();
    });
    searchInput.addEventListener('focus', () => {
      if (searchInput.value.trim()) searchResults.hidden = false;
    });
    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!searchResults.hidden) {
          searchResults.hidden = true;
        } else if (searchInput.value) {
          searchInput.value = '';
          clearSearch.hidden = true;
          this.updateSearchResults('', searchResults);
        }
      } else if (event.key === 'ArrowDown') {
        const firstResult = searchResults.querySelector<HTMLButtonElement>('.sprig-search-result');
        if (firstResult) {
          event.preventDefault();
          firstResult.focus();
        }
      } else if (event.key === 'Enter') {
        if (this.searchMatches.length > 0) {
          event.preventDefault();
          this.moveToAdjacentSearchResult(event.shiftKey ? -1 : 1);
        }
      }
    });

    // Keep essential workspace navigation visible and self-explanatory.
    // These controls are intentionally compact so they remain discoverable
    // without competing with the Garden itself.
    if (this.moveThoughtId) {
      const movePrompt = container.createDiv({ cls: 'sprig-move-prompt' });
      movePrompt.createSpan({ text: 'Select a new parent thought' });
      const cancelMove = movePrompt.createEl('button', {
        text: 'Cancel',
        attr: { type: 'button', 'aria-label': 'Cancel moving thought' },
      });
      cancelMove.addEventListener('pointerdown', (event) => event.stopPropagation());
      cancelMove.addEventListener('click', (event) => {
        event.stopPropagation();
        this.cancelMoveThought();
      });
    }

    const actions = container.createDiv({ cls: 'sprig-workspace-actions' });
    const addAction = (label: string, icon: string, onClick: () => void): HTMLButtonElement => {
      const button = actions.createEl('button', {
        cls: 'sprig-workspace-action',
        attr: { type: 'button', 'aria-label': label },
      });
      setIcon(button, icon);
      setTooltip(button, label);
      button.addEventListener('pointerdown', (event) => event.stopPropagation());
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        onClick();
      });
      return button;
    };

    const undoButton = addAction('Undo', 'undo', () => this.undo());
    undoButton.disabled = !this.history.canUndo;
    const redoButton = addAction('Redo', 'redo', () => this.redo());
    redoButton.disabled = !this.history.canRedo;
    addAction('Go to Garden Root', 'crosshair', () => this.goToRoot());
    addAction('Fit Garden to View', 'maximize', () => this.fitGarden());
    addAction('Organize Garden', 'workflow', () => this.organizeGraph());
    const orientation = this.graph?.layoutOrientation ?? 'left-to-right';
    addAction(
      orientation === 'left-to-right'
        ? 'Switch to top-to-bottom layout'
        : 'Switch to left-to-right layout',
      'arrow-down-up',
      () => this.switchLayoutOrientation(),
    );
    const deleteSelectedButton = addAction('Delete Selected Thoughts', 'trash-2', () =>
      this.handleDeleteSelectedThoughts(),
    );
    deleteSelectedButton.disabled = this.getDeletableSelectedThoughtIds().length === 0;
    deleteSelectedButton.addClass('sprig-workspace-action-delete');

    const bounds = this.getBounds();
    const worldWidth = Math.max(1100, bounds.maxX - bounds.minX + WORLD_PADDING * 2);
    const worldHeight = Math.max(700, bounds.maxY - bounds.minY + WORLD_PADDING * 2);
    this.offsetX = WORLD_PADDING - bounds.minX;
    this.offsetY = WORLD_PADDING - bounds.minY;

    const world = container.createDiv({ cls: 'sprig-graph-world' });
    this.world = world;
    world.style.width = `${worldWidth}px`;
    world.style.height = `${worldHeight}px`;

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg = svg;
    svg.classList.add('sprig-edges');
    svg.setAttribute('width', `${worldWidth}`);
    svg.setAttribute('height', `${worldHeight}`);
    svg.setAttribute('viewBox', `0 0 ${worldWidth} ${worldHeight}`);
    world.appendChild(svg);

    const layer = world.createDiv({ cls: 'sprig-nodes-layer' });
    this.nodeResizeObserver = new ResizeObserver(() => this.updateEdges());
    for (const thought of graph.nodes.values()) await this.renderNode(layer, thought);

    if (hadViewport) {
      // Compensate for a changed world origin so surviving nodes stay at the
      // exact same screen coordinates after graph mutations such as deletion.
      this.zoom = previousZoom;
      this.translateX = previousTranslateX + (previousOffsetX - this.offsetX) * previousZoom;
      this.translateY = previousTranslateY + (previousOffsetY - this.offsetY) * previousZoom;
    } else {
      // The view may not have completed layout yet. Positioning against a
      // zero-sized viewport can put the root outside the visible canvas.
      this.translateX = 0;
      this.translateY = 0;
    }

    this.updateTransform();
    this.updateEdges();
    this.attachInteractions();

    if (!hadViewport) {
      const root = [...graph.nodes.values()].find((thought) => thought.parentId === null);
      if (root) this.centerOnRootWhenReady(container, root);
    }

    // A newly designated empty note starts with its root ready for capture.
    if (graph.nodes.size === 1) {
      const root = [...graph.nodes.values()].find((thought) => thought.parentId === null);
      if (root && !root.content.trim()) {
        const node = world.querySelector<HTMLElement>(`[data-thought-id="${CSS.escape(root.id)}"]`);
        const content = node?.querySelector<HTMLElement>('.sprig-thought-content');
        const edit = node?.querySelector<HTMLButtonElement>('.sprig-node-edit-button');
        if (content && edit) this.beginEditing(content, root, { edit });
      }
    }
  }

  organizeGraph(): void {
    if (!this.graph || !this.world || this.graph.nodes.size < 2) {
      new Notice('Add more thoughts before organizing this Garden.');
      return;
    }

    const heights = new Map<string, number>();
    this.world.querySelectorAll<HTMLElement>('.sprig-thought-node').forEach((node) => {
      const id = node.dataset.thoughtId;
      if (id) heights.set(id, node.offsetHeight);
    });

    const positions = calculateHybridGraphLayout(this.graph, heights);
    if (
      [...positions].some(([id, position]) => {
        const current = this.graph?.nodes.get(id)?.position;
        return current && (current.x !== position.x || current.y !== position.y);
      })
    ) {
      this.history.record(this.graph);
    }
    for (const [id, position] of positions) {
      const thought = this.graph.nodes.get(id);
      if (thought) thought.position = position;
    }

    this.requestSave();
    const container = this.viewport;
    void this.refresh().then(() => {
      if (container) this.fitGardenToViewportWhenReady(container);
      new Notice('Garden organized.');
    });
  }

  private switchLayoutOrientation(): void {
    if (!this.graph || !this.world || this.graph.nodes.size < 2) {
      new Notice('Add more thoughts before changing the layout.');
      return;
    }
    const current = this.graph.layoutOrientation ?? 'left-to-right';
    const target: LayoutOrientation =
      current === 'left-to-right' ? 'top-to-bottom' : 'left-to-right';

    const heights = new Map<string, number>();
    this.world.querySelectorAll<HTMLElement>('.sprig-thought-node').forEach((node) => {
      const id = node.dataset.thoughtId;
      if (id) heights.set(id, node.offsetHeight);
    });
    this.history.record(this.graph);
    this.graph.layoutOrientation = target;
    const positions = calculateHybridGraphLayout(this.graph, heights, 180, 36, undefined, target);
    for (const [id, position] of positions) {
      const thought = this.graph.nodes.get(id);
      if (thought) thought.position = position;
    }
    this.requestSave();
    const container = this.viewport;
    void this.refresh().then(() => {
      if (container) this.fitGardenToViewportWhenReady(container);
      new Notice(
        `Switched to ${target === 'top-to-bottom' ? 'top-to-bottom' : 'left-to-right'} layout.`,
      );
    });
  }

  fitGarden(): void {
    if (this.viewport) this.fitGardenToViewportWhenReady(this.viewport);
  }

  goToRoot(): void {
    if (!this.viewport || !this.graph) return;
    const root = [...this.graph.nodes.values()].find((thought) => thought.parentId === null);
    if (root) this.centerOnRootWhenReady(this.viewport, root);
  }

  unload(): void {
    this.detachInteractions();
    this.pendingCenterObserver?.disconnect();
    this.pendingCenterObserver = null;
    this.nodeResizeObserver?.disconnect();
    this.nodeResizeObserver = null;
    this.component.unload();
    this.viewport = null;
    this.world = null;
    this.svg = null;
    this.graph = null;
    this.marqueeElement?.remove();
    this.marqueeElement = null;
    this.selectedThoughtIds.clear();
    this.moveThoughtId = null;
  }

  private centerOnRootWhenReady(container: HTMLElement, root: Thought): void {
    this.centerOnThoughtWhenReady(container, root);
  }

  private centerOnThoughtWhenReady(container: HTMLElement, thought: Thought): void {
    const center = (): boolean => {
      if (this.viewport !== container || !this.world) return false;
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width <= 0 || height <= 0) return false;
      const node = this.world.querySelector<HTMLElement>(
        `[data-thought-id="${CSS.escape(thought.id)}"]`,
      );
      const nodeHeight = node?.offsetHeight || 180;
      const thoughtCenterX = thought.position.x + this.offsetX + NODE_WIDTH / 2;
      const thoughtCenterY = thought.position.y + this.offsetY + nodeHeight / 2;
      this.translateX = width / 2 - thoughtCenterX * this.zoom;
      this.translateY = height / 2 - thoughtCenterY * this.zoom;
      this.updateTransform();
      return true;
    };
    this.pendingCenterObserver?.disconnect();
    this.pendingCenterObserver = null;
    if (center()) return;
    const observer = new ResizeObserver(() => {
      if (center()) {
        observer.disconnect();
        if (this.pendingCenterObserver === observer) this.pendingCenterObserver = null;
      }
    });
    this.pendingCenterObserver = observer;
    observer.observe(container);
    requestAnimationFrame(() => {
      if (center()) {
        observer.disconnect();
        if (this.pendingCenterObserver === observer) this.pendingCenterObserver = null;
      }
    });
  }

  private updateSearchResults(query: string, results: HTMLElement): void {
    results.empty();
    this.searchMatches = [];
    this.activeSearchResultIndex = -1;
    const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    if (terms.length === 0 || !this.graph) {
      results.hidden = true;
      this.updateSearchNavigation();
      return;
    }
    results.hidden = false;

    // Exact substring matches retain priority. If a term is not present
    // verbatim, allow a small edit distance against individual words so
    // common typing errors do not hide an otherwise relevant thought.
    const matches = [...this.graph.nodes.values()]
      .map((thought, index) => {
        const content = thought.content.toLocaleLowerCase();
        const words = content.match(/[\p{L}\p{N}]+/gu) ?? [];
        let fuzzyScore = 0;

        for (const term of terms) {
          if (content.includes(term)) continue;
          const maxDistance = term.length >= 7 ? 2 : term.length >= 4 ? 1 : 0;
          if (maxDistance === 0) return null;

          let bestDistance = maxDistance + 1;
          for (const word of words) {
            if (Math.abs(word.length - term.length) > maxDistance) continue;
            const distance = this.getEditDistance(term, word);
            if (distance < bestDistance) bestDistance = distance;
            if (bestDistance === 0) break;
          }
          if (bestDistance > maxDistance) return null;
          fuzzyScore += bestDistance;
        }

        return { thought, index, fuzzyScore };
      })
      .filter(
        (match): match is { thought: Thought; index: number; fuzzyScore: number } => match !== null,
      )
      .sort((a, b) => a.fuzzyScore - b.fuzzyScore || a.index - b.index);

    this.searchMatches = matches.map(({ thought }) => thought);
    this.updateSearchNavigation();
    if (matches.length === 0) {
      results.createDiv({ cls: 'sprig-search-empty', text: 'No matching thoughts' });
      return;
    }
    for (const [index, { thought }] of matches.entries()) {
      const result = results.createEl('button', {
        cls: 'sprig-search-result',
        attr: { type: 'button', 'aria-label': 'Go to matching thought' },
      });
      result.createDiv({
        cls: 'sprig-search-result-text',
        text: this.getSearchSnippet(thought.content, terms),
      });
      result.addEventListener('click', () => {
        this.goToSearchResult(index);
        const resultList = this.viewport?.querySelector<HTMLElement>('.sprig-search-results');
        if (resultList) resultList.hidden = true;
      });
    }
  }

  private updateSearchNavigation(): void {
    if (!this.searchNavigation || !this.searchResultPosition) return;
    const count = this.searchMatches.length;
    this.searchNavigation.hidden = count === 0;
    this.searchResultPosition.setText(
      this.activeSearchResultIndex < 0
        ? `1 of ${count}`
        : `${this.activeSearchResultIndex + 1} of ${count}`,
    );
    this.searchNavigation
      .querySelectorAll<HTMLButtonElement>('.sprig-search-nav-button')
      .forEach((button) => {
        button.disabled = count <= 1;
      });
  }

  private moveToAdjacentSearchResult(direction: -1 | 1): void {
    const count = this.searchMatches.length;
    if (count === 0) return;
    const nextIndex =
      this.activeSearchResultIndex < 0
        ? direction > 0
          ? 0
          : count - 1
        : (this.activeSearchResultIndex + direction + count) % count;
    this.goToSearchResult(nextIndex);
  }

  private goToSearchResult(index: number): void {
    const thought = this.searchMatches[index];
    const viewport = this.viewport;
    if (!thought || !viewport) return;
    this.activeSearchResultIndex = index;
    this.updateSearchNavigation();
    this.selectThought(thought.id, false);
    this.centerOnThoughtWhenReady(viewport, thought);
  }

  private getEditDistance(a: string, b: string): number {
    const rows = a.length + 1;
    const columns = b.length + 1;
    const distance: number[][] = Array.from({ length: rows }, () => Array(columns).fill(0));

    for (let i = 0; i < rows; i++) distance[i][0] = i;
    for (let j = 0; j < columns; j++) distance[0][j] = j;

    for (let i = 1; i < rows; i++) {
      for (let j = 1; j < columns; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let value = Math.min(
          distance[i - 1][j] + 1,
          distance[i][j - 1] + 1,
          distance[i - 1][j - 1] + cost,
        );
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          value = Math.min(value, distance[i - 2][j - 2] + 1);
        }
        distance[i][j] = value;
      }
    }

    return distance[a.length][b.length];
  }

  private getSearchSnippet(content: string, terms: string[]): string {
    const normalized = content.replace(/\s+/g, ' ').trim();
    if (normalized.length <= 110) return normalized || '(Empty thought)';
    const lower = normalized.toLocaleLowerCase();
    const positions = terms
      .map((term) => {
        const exactPosition = lower.indexOf(term);
        if (exactPosition >= 0) return exactPosition;

        const maxDistance = term.length >= 7 ? 2 : term.length >= 4 ? 1 : 0;
        if (maxDistance === 0) return -1;

        let bestPosition = -1;
        let bestDistance = maxDistance + 1;
        const wordPattern = /[\p{L}\p{N}]+/gu;
        let word: RegExpExecArray | null;
        while ((word = wordPattern.exec(lower)) !== null) {
          if (Math.abs(word[0].length - term.length) > maxDistance) continue;
          const distance = this.getEditDistance(term, word[0]);
          if (distance < bestDistance) {
            bestDistance = distance;
            bestPosition = word.index;
          }
        }
        return bestDistance <= maxDistance ? bestPosition : -1;
      })
      .filter((position) => position >= 0);
    const firstMatch = positions.length ? Math.min(...positions) : 0;
    const start = Math.max(0, firstMatch - 42);
    const end = Math.min(normalized.length, start + 110);
    return `${start > 0 ? '…' : ''}${normalized.slice(start, end)}${end < normalized.length ? '…' : ''}`;
  }

  private getBounds() {
    const nodes = [...(this.graph?.nodes.values() ?? [])];
    const getHeight = (id: string): number => {
      const element = this.world?.querySelector<HTMLElement>(
        `[data-thought-id="${CSS.escape(id)}"]`,
      );
      return element?.offsetHeight || 180;
    };
    return nodes.length
      ? {
          minX: Math.min(...nodes.map((n) => n.position.x)),
          minY: Math.min(...nodes.map((n) => n.position.y)),
          maxX: Math.max(...nodes.map((n) => n.position.x + NODE_WIDTH)),
          maxY: Math.max(...nodes.map((n) => n.position.y + getHeight(n.id))),
        }
      : { minX: 0, minY: 0, maxX: NODE_WIDTH, maxY: 180 };
  }

  private fitGardenToViewportWhenReady(container: HTMLElement): void {
    const fit = (): boolean => {
      if (this.viewport !== container || !this.world || !this.graph) return false;

      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width <= 0 || height <= 0) return false;

      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;

      for (const thought of this.graph.nodes.values()) {
        const node = this.world.querySelector<HTMLElement>(
          `[data-thought-id="${CSS.escape(thought.id)}"]`,
        );
        const nodeHeight = node?.offsetHeight || 180;
        minX = Math.min(minX, thought.position.x);
        minY = Math.min(minY, thought.position.y);
        maxX = Math.max(maxX, thought.position.x + NODE_WIDTH);
        maxY = Math.max(maxY, thought.position.y + nodeHeight);
      }

      const padding = 48;
      const availableWidth = Math.max(1, width - padding * 2);
      const availableHeight = Math.max(1, height - padding * 2);
      const gardenWidth = Math.max(1, maxX - minX);
      const gardenHeight = Math.max(1, maxY - minY);
      this.zoom = Math.max(
        MIN_FIT_ZOOM,
        Math.min(MAX_ZOOM, availableWidth / gardenWidth, availableHeight / gardenHeight),
      );
      this.translateX = width / 2 - ((minX + maxX) / 2 + this.offsetX) * this.zoom;
      this.translateY = height / 2 - ((minY + maxY) / 2 + this.offsetY) * this.zoom;
      this.updateTransform();
      return true;
    };

    if (fit()) return;

    const observer = new ResizeObserver(() => {
      if (fit()) {
        observer.disconnect();
        if (this.pendingCenterObserver === observer) this.pendingCenterObserver = null;
      }
    });
    this.pendingCenterObserver = observer;
    observer.observe(container);

    requestAnimationFrame(() => {
      if (fit()) {
        observer.disconnect();
        if (this.pendingCenterObserver === observer) this.pendingCenterObserver = null;
      }
    });
  }

  private async renderNode(layer: HTMLElement, thought: Thought): Promise<void> {
    const node = layer.createDiv({ cls: 'sprig-thought-node' });
    node.dataset.thoughtId = thought.id;
    if (thought.outlineColor) node.dataset.outlineColor = thought.outlineColor;
    this.nodeResizeObserver?.observe(node);
    if (this.selectedThoughtIds.has(thought.id)) node.addClass('is-selected');
    if (this.moveThoughtId && this.graph) {
      const descendants = new Set(
        getDescendants(this.graph, this.moveThoughtId).map((item) => item.id),
      );
      const currentParentId = this.graph.nodes.get(this.moveThoughtId)?.parentId;
      if (thought.id === this.moveThoughtId) node.addClass('is-move-source');
      else if (descendants.has(thought.id) || thought.id === currentParentId)
        node.addClass('is-move-unavailable');
      else node.addClass('is-move-target');
    }
    node.style.left = `${thought.position.x + this.offsetX}px`;
    node.style.top = `${thought.position.y + this.offsetY}px`;
    node.style.width = `${NODE_WIDTH}px`;
    if (thought.parentId === null) node.addClass('sprig-root-node');

    const bar = node.createDiv({ cls: 'sprig-node-bar' });
    bar.createSpan({ cls: 'sprig-drag-grip', text: '⠿' });
    const actions = bar.createDiv({ cls: 'sprig-node-actions' });

    const add = actions.createEl('button', {
      cls: 'sprig-node-button',
      attr: { type: 'button', 'aria-label': 'Create branch' },
    });
    setIcon(add, 'plus');
    setTooltip(add, 'Create branch');
    add.addEventListener('pointerdown', (e) => e.stopPropagation());
    add.addEventListener('click', (e) => {
      e.stopPropagation();
      void this.addChild(thought);
    });

    const edit = actions.createEl('button', {
      cls: 'sprig-node-button sprig-node-edit-button',
      attr: { type: 'button', 'aria-label': 'Edit thought' },
    });

    const colorToggle = actions.createEl('button', {
      cls: 'sprig-node-button sprig-outline-color-toggle',
      attr: {
        type: 'button',
        'aria-label': 'Change thought outline color',
        'aria-expanded': 'false',
      },
    });
    setIcon(colorToggle, 'palette');
    setTooltip(colorToggle, 'Change Outline Color');

    setIcon(edit, 'pencil');
    setTooltip(edit, 'Edit Thought');

    const more = actions.createEl('button', {
      cls: 'sprig-node-button',
      attr: { type: 'button', 'aria-label': 'More thought actions' },
    });
    setIcon(more, 'ellipsis');
    setTooltip(more, 'More Actions');
    for (const button of [edit, colorToggle, more]) {
      button.addEventListener('pointerdown', (e) => e.stopPropagation());
    }
    edit.addEventListener('click', (e) => {
      e.stopPropagation();
      const content = node.querySelector<HTMLElement>('.sprig-thought-content');
      if (content) this.beginEditing(content, thought, { edit });
    });

    const colorPane = node.createDiv({
      cls: 'sprig-outline-color-pane',
      attr: { hidden: '', role: 'group', 'aria-label': 'Choose thought outline color' },
    });
    colorPane.createDiv({ cls: 'sprig-outline-color-pane-title', text: 'Choose outline color' });
    const colorOptions: Array<{ color: ThoughtOutlineColor | undefined; label: string }> = [
      { color: undefined, label: 'Default' },
      ...THOUGHT_OUTLINE_COLORS.map((color) => ({
        color,
        label: color.charAt(0).toUpperCase() + color.slice(1),
      })),
    ];
    for (const option of colorOptions) {
      const optionButton = colorPane.createEl('button', {
        cls: 'sprig-outline-color-swatch-button',
        attr: {
          type: 'button',
          'aria-label': `${option.label} outline`,
          'aria-pressed': String(thought.outlineColor === option.color),
          'data-color': option.color ?? 'default',
          title: option.label,
        },
      });
      if (thought.outlineColor === option.color) optionButton.addClass('is-active');
      optionButton.createSpan({
        cls: 'sprig-outline-color-swatch',
        attr: { 'data-color': option.color ?? 'default', 'aria-hidden': 'true' },
      });
      optionButton.addEventListener('pointerdown', (event) => event.stopPropagation());
      optionButton.addEventListener('click', (event) => {
        event.stopPropagation();
        this.setThoughtOutlineColor(thought.id, option.color);
        colorPane.hidden = true;
        colorToggle.setAttribute('aria-expanded', 'false');
      });
    }

    colorToggle.addEventListener('click', (event) => {
      event.stopPropagation();
      const shouldOpen = colorPane.hidden;
      this.world?.querySelectorAll<HTMLElement>('.sprig-outline-color-pane').forEach((pane) => {
        pane.hidden = true;
      });
      this.world
        ?.querySelectorAll<HTMLButtonElement>('.sprig-outline-color-toggle')
        .forEach((button) => button.setAttribute('aria-expanded', 'false'));
      colorPane.hidden = !shouldOpen;
      colorToggle.setAttribute('aria-expanded', String(shouldOpen));
    });

    more.addEventListener('click', (e) => {
      e.stopPropagation();
      const menu = new Menu();
      menu.addItem((item) =>
        item
          .setTitle('Create branch')
          .setIcon('plus')
          .onClick(() => void this.addChild(thought)),
      );
      const descendantCount = this.graph ? getDescendants(this.graph, thought.id).length : 0;
      menu.addItem((item) =>
        item
          .setTitle('Organize branches')
          .setIcon('git-branch')
          .setDisabled(descendantCount === 0)
          .onClick(() => this.organizeChildren(thought)),
      );
      menu.addItem((item) =>
        item
          .setTitle('Move under…')
          .setIcon('corner-down-right')
          .setDisabled(thought.parentId === null)
          .onClick(() => this.confirmMoveThought(thought)),
      );
      menu.addItem((item) =>
        item
          .setTitle('Delete all branches')
          .setIcon('trash-2')
          .setDisabled(descendantCount === 0)
          .onClick(() => this.handleDeleteAllChildren(thought)),
      );
      menu.addSeparator();
      menu.addItem((item) =>
        item
          .setTitle('Delete thought')
          .setIcon('trash')
          .onClick(() => this.handleDeleteThought(thought)),
      );
      menu.showAtMouseEvent(e as MouseEvent);
    });

    const content = node.createDiv({ cls: 'sprig-thought-content' });
    await this.renderContent(content, thought);
    node.addEventListener('dblclick', (event) => {
      const target = event.target as HTMLElement;
      if (target.closest('button, a, input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      this.beginEditing(content, thought, { edit });
    });
    bar.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      this.startNodeDrag(e, thought);
    });
  }

  private setThoughtOutlineColor(thoughtId: string, color: ThoughtOutlineColor | undefined): void {
    if (!this.graph) return;
    const thought = this.graph.nodes.get(thoughtId);
    if (!thought || thought.outlineColor === color) return;

    this.history.record(this.graph);
    if (color) thought.outlineColor = color;
    else delete thought.outlineColor;

    const node = this.world?.querySelector<HTMLElement>(
      `[data-thought-id="${CSS.escape(thoughtId)}"]`,
    );
    if (node) {
      if (color) node.dataset.outlineColor = color;
      else delete node.dataset.outlineColor;

      // The palette remains mounted while the thought is open. Keep its
      // selected state synchronized with the graph model after each choice.
      node
        .querySelectorAll<HTMLButtonElement>('.sprig-outline-color-swatch-button')
        .forEach((button) => {
          const isActive = button.dataset.color === (color ?? 'default');
          button.classList.toggle('is-active', isActive);
          button.setAttribute('aria-pressed', String(isActive));
        });
    }
    this.requestSave();
  }

  private async renderContent(content: HTMLElement, thought: Thought): Promise<void> {
    content.empty();
    content.addClass('is-rendered');
    if (!thought.content.trim()) {
      content.createDiv({ cls: 'sprig-thought-placeholder', text: 'Write a thought…' });
    } else {
      await MarkdownRenderer.render(this.plugin.app, thought.content, content, '', this.component);
    }
  }

  private beginEditing(content: HTMLElement, thought: Thought, controls: NodeEditControls): void {
    if (content.querySelector('textarea')) return;

    const renderedHeight = content.offsetHeight;
    const originalContent = thought.content;
    let finished = false;
    content.empty();
    content.removeClass('is-rendered');
    content.addClass('is-editing');

    const editor = content.createEl('textarea', { cls: 'sprig-thought-editor' });
    editor.value = originalContent;
    editor.placeholder = 'Write a thought…';
    editor.rows = 1;
    const minimumHeight = Math.max(64, renderedHeight);
    editor.style.minHeight = `${minimumHeight}px`;

    const resizeEditor = (): void => {
      editor.style.height = 'auto';
      editor.style.height = `${Math.max(minimumHeight, editor.scrollHeight)}px`;
    };
    resizeEditor();
    editor.addEventListener('input', resizeEditor);
    editor.addEventListener('pointerdown', (e) => e.stopPropagation());
    editor.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (finished) return;
        finished = true;
        void this.cancelEditing(content, thought, controls);
      }
    });
    editor.addEventListener('blur', () => {
      if (finished) return;
      finished = true;
      void this.saveEditing(content, thought, editor, controls);
    });

    controls.edit.hidden = true;
    editor.focus();
    editor.setSelectionRange(editor.value.length, editor.value.length);
  }

  private async saveEditing(
    content: HTMLElement,
    thought: Thought,
    editor: HTMLTextAreaElement,
    controls: NodeEditControls,
  ): Promise<void> {
    const updatedContent = editor.value;
    if (thought.content !== updatedContent && this.graph) {
      this.history.record(this.graph);
      thought.content = updatedContent;
      this.requestSave();
    }
    content.removeClass('is-editing');
    controls.edit.hidden = false;
    await this.renderContent(content, thought);
  }

  private async cancelEditing(
    content: HTMLElement,
    thought: Thought,
    controls: NodeEditControls,
  ): Promise<void> {
    content.removeClass('is-editing');
    controls.edit.hidden = false;
    await this.renderContent(content, thought);
  }

  private async addChild(parent: Thought): Promise<void> {
    if (!this.graph || !this.world) return;

    // When Create branch is invoked on a selected thought, extend that
    // action to the full selection. A thought outside the selection remains
    // a normal single-parent branch.
    if (this.selectedThoughtIds.size > 1 && this.selectedThoughtIds.has(parent.id)) {
      await this.createCombinedThoughtFromSelection();
      return;
    }

    this.history.record(this.graph);
    const child = createChild(this.graph, parent);
    if (this.graph.layoutOrientation === 'top-to-bottom') {
      const parentNode = this.world.querySelector<HTMLElement>(
        `[data-thought-id="${CSS.escape(parent.id)}"]`,
      );
      if (parentNode) child.position.y = parent.position.y + parentNode.offsetHeight + 180;
    }
    const layer = this.world.querySelector<HTMLElement>('.sprig-nodes-layer');
    if (!layer) return;
    await this.renderNode(layer, child);
    this.updateEdges();
    this.requestSave();

    // Creating a child is itself an explicit capture action, so open its editor
    // immediately even though ordinary node content requires the Edit button.
    const node = layer.querySelector<HTMLElement>(`[data-thought-id="${CSS.escape(child.id)}"]`);
    const content = node?.querySelector<HTMLElement>('.sprig-thought-content');
    const edit = node?.querySelector<HTMLButtonElement>('.sprig-node-edit-button');
    if (content && edit) this.beginEditing(content, child, { edit });
  }

  private async createCombinedThoughtFromSelection(): Promise<void> {
    if (!this.graph || !this.world || this.selectedThoughtIds.size < 2) return;
    this.history.record(this.graph);
    const thought = createCombinedThought(this.graph, [...this.selectedThoughtIds]);
    if (!thought) return;
    this.selectedThoughtIds.clear();
    this.selectedThoughtIds.add(thought.id);
    const layer = this.world.querySelector<HTMLElement>('.sprig-nodes-layer');
    if (!layer) return;
    await this.renderNode(layer, thought);
    this.updateSelectedNodes();
    this.updateEdges();
    this.requestSave();
    const node = layer.querySelector<HTMLElement>(`[data-thought-id="${CSS.escape(thought.id)}"]`);
    const content = node?.querySelector<HTMLElement>('.sprig-thought-content');
    const edit = node?.querySelector<HTMLButtonElement>('.sprig-node-edit-button');
    if (content && edit) this.beginEditing(content, thought, { edit });
    new Notice('Combined thought created.');
  }

  private organizeChildren(thought: Thought): void {
    if (!this.graph || !this.world || !this.graph.nodes.has(thought.id)) return;
    const descendantCount = getDescendants(this.graph, thought.id).length;
    if (descendantCount === 0) return;

    const heights = new Map<string, number>();
    this.world.querySelectorAll<HTMLElement>('.sprig-thought-node').forEach((node) => {
      const id = node.dataset.thoughtId;
      if (id) heights.set(id, node.offsetHeight);
    });

    // The selected thought stays exactly where it is. Only its descendants
    // receive new positions, following the Garden's selected orientation.
    const positions = calculateHybridGraphLayout(
      this.graph,
      heights,
      180,
      36,
      thought.id,
      this.graph.layoutOrientation ?? 'left-to-right',
    );
    if (
      [...positions].some(([id, position]) => {
        if (id === thought.id) return false;
        const current = this.graph?.nodes.get(id)?.position;
        return current && (current.x !== position.x || current.y !== position.y);
      })
    ) {
      this.history.record(this.graph);
    }
    for (const [id, position] of positions) {
      if (id === thought.id) continue;
      const descendant = this.graph.nodes.get(id);
      if (descendant) descendant.position = position;
    }

    this.requestSave();
    void this.refresh().then(() => {
      new Notice('Thoughts beneath this thought organized.');
    });
  }

  private confirmMoveThought(thought: Thought): void {
    if (!this.graph || thought.parentId === null || !this.graph.nodes.has(thought.id)) return;
    const descendants = new Set(getDescendants(this.graph, thought.id).map((item) => item.id));
    const hasValidTarget = [...this.graph.nodes.values()].some(
      (candidate) =>
        candidate.id !== thought.id &&
        candidate.id !== thought.parentId &&
        !descendants.has(candidate.id),
    );
    if (!hasValidTarget) {
      new Notice('There are no other valid parent thoughts for this thought.');
      return;
    }
    this.moveThoughtId = thought.id;
    this.updateMoveTargetStyles();
    if (this.viewport && !this.viewport.querySelector('.sprig-move-prompt')) {
      const prompt = this.viewport.createDiv({ cls: 'sprig-move-prompt' });
      prompt.createSpan({ text: 'Select a new parent thought' });
      const cancel = prompt.createEl('button', {
        text: 'Cancel',
        attr: { type: 'button', 'aria-label': 'Cancel moving thought' },
      });
      cancel.addEventListener('pointerdown', (event) => event.stopPropagation());
      cancel.addEventListener('click', (event) => {
        event.stopPropagation();
        this.cancelMoveThought();
      });
    }
    this.viewport?.addClass('is-moving-thought');
    new Notice('Select a valid parent thought in the Garden. Press Escape to cancel.');
  }

  private updateMoveTargetStyles(): void {
    if (!this.graph || !this.world || !this.moveThoughtId) return;
    const descendants = new Set(
      getDescendants(this.graph, this.moveThoughtId).map((item) => item.id),
    );
    const currentParentId = this.graph.nodes.get(this.moveThoughtId)?.parentId;
    this.world.querySelectorAll<HTMLElement>('.sprig-thought-node').forEach((node) => {
      const id = node.dataset.thoughtId ?? '';
      node.removeClass('is-move-source', 'is-move-target', 'is-move-unavailable');
      if (id === this.moveThoughtId) node.addClass('is-move-source');
      else if (descendants.has(id) || id === currentParentId) node.addClass('is-move-unavailable');
      else node.addClass('is-move-target');
    });
  }

  private cancelMoveThought(): void {
    if (!this.moveThoughtId) return;
    this.moveThoughtId = null;
    this.viewport?.removeClass('is-moving-thought');
    this.viewport?.querySelector('.sprig-move-prompt')?.remove();
    this.world?.querySelectorAll<HTMLElement>('.sprig-thought-node').forEach((node) => {
      node.removeClass('is-move-source', 'is-move-target', 'is-move-unavailable');
    });
  }

  private completeMoveThought(parentId: string): void {
    if (!this.graph || !this.moveThoughtId) return;
    const thoughtId = this.moveThoughtId;
    const beforeMove = this.history.capture(this.graph);
    if (!reparentThought(this.graph, thoughtId, parentId)) {
      new Notice('That thought cannot be used as the new parent.');
      return;
    }
    this.cancelMoveThought();
    this.history.recordSnapshot(beforeMove);
    this.requestSave();
    void this.refresh();
    new Notice('Thought moved. Its content, descendants, and positions were preserved.');
  }

  private handleDeleteAllChildren(thought: Thought): void {
    if (!this.graph || !this.graph.nodes.has(thought.id)) return;
    if (getDescendants(this.graph, thought.id).length === 0) return;

    this.history.record(this.graph);
    const deletedCount = deleteAllChildren(this.graph, thought.id);
    if (deletedCount === 0) return;
    this.requestSave();
    void this.refresh();
    new Notice(`Deleted ${deletedCount} ${deletedCount === 1 ? 'descendant' : 'descendants'}.`);
  }

  private handleDeleteThought(thought: Thought): void {
    if (!this.graph || this.graph.nodes.size <= 1) {
      new Notice('The root thought cannot be deleted while it is the only thought.');
      return;
    }
    if (thought.parentId === null) {
      new Notice('The root thought cannot be deleted.');
      return;
    }

    this.history.record(this.graph);
    deleteThought(this.graph, thought);
    this.selectedThoughtIds.delete(thought.id);
    this.requestSave();
    void this.refresh();
  }

  private handleDeleteSelectedThoughts(): void {
    if (!this.graph) return;
    const selectedIds = this.getDeletableSelectedThoughtIds();
    if (selectedIds.length === 0) return;

    this.history.record(this.graph);
    const deletedCount = deleteThoughts(this.graph, selectedIds);
    if (deletedCount === 0) return;

    this.selectedThoughtIds.clear();
    this.requestSave();
    void this.refresh();
    new Notice(`Deleted ${deletedCount} selected ${deletedCount === 1 ? 'thought' : 'thoughts'}.`);
  }

  private async refresh(): Promise<void> {
    if (this.viewport && this.graph) {
      const container = this.viewport;
      await this.render(container, this.graph, true);
    }
  }

  private requestSave(): void {
    this.updateHistoryControls();
    // TextFileView owns save scheduling. Request the save immediately so a
    // pending renderer timer cannot be lost (or fire after the view is closed).
    this.onChange();
  }

  private updateHistoryControls(): void {
    const undo = this.viewport?.querySelector<HTMLButtonElement>(
      '.sprig-workspace-actions button[aria-label="Undo"]',
    );
    const redo = this.viewport?.querySelector<HTMLButtonElement>(
      '.sprig-workspace-actions button[aria-label="Redo"]',
    );
    if (undo) undo.disabled = !this.history.canUndo;
    if (redo) redo.disabled = !this.history.canRedo;
  }

  private clearSelection(): void {
    if (this.selectedThoughtIds.size === 0) return;
    this.selectedThoughtIds.clear();
    this.updateSelectedNodes();
  }

  private selectThought(thoughtId: string, additive: boolean): void {
    if (!thoughtId) return;
    if (additive) {
      if (this.selectedThoughtIds.has(thoughtId)) this.selectedThoughtIds.delete(thoughtId);
      else this.selectedThoughtIds.add(thoughtId);
    } else {
      this.selectedThoughtIds.clear();
      this.selectedThoughtIds.add(thoughtId);
    }
    this.updateSelectedNodes();
  }

  private getDeletableSelectedThoughtIds(): string[] {
    if (!this.graph) return [];
    return [...this.selectedThoughtIds].filter((id) => {
      const thought = this.graph?.nodes.get(id);
      return thought !== undefined && thought.parentId !== null;
    });
  }

  private updateSelectedNodes(): void {
    this.world?.querySelectorAll<HTMLElement>('.sprig-thought-node').forEach((node) => {
      node.toggleClass('is-selected', this.selectedThoughtIds.has(node.dataset.thoughtId ?? ''));
    });
    const deleteSelected = this.viewport?.querySelector<HTMLButtonElement>(
      '.sprig-workspace-action[aria-label="Delete Selected Thoughts"]',
    );
    if (deleteSelected) {
      deleteSelected.disabled = this.getDeletableSelectedThoughtIds().length === 0;
    }
  }

  private startMarquee(event: PointerEvent, additive: boolean): void {
    if (!this.viewport) return;
    const initialSelection = additive ? new Set(this.selectedThoughtIds) : new Set<string>();
    if (!additive) {
      this.selectedThoughtIds.clear();
      this.updateSelectedNodes();
    }
    this.marqueeElement = this.viewport.createDiv({ cls: 'sprig-selection-marquee' });
    this.interaction = {
      kind: 'marquee',
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      additive,
      initialSelection,
    };
    this.updateMarquee(event.clientX, event.clientY);
    event.preventDefault();
  }

  private updateMarquee(clientX: number, clientY: number): void {
    if (!this.viewport || !this.marqueeElement || this.interaction?.kind !== 'marquee') return;
    const interaction = this.interaction;
    const viewportRect = this.viewport.getBoundingClientRect();
    const left = Math.min(interaction.x, clientX) - viewportRect.left;
    const top = Math.min(interaction.y, clientY) - viewportRect.top;
    const width = Math.abs(clientX - interaction.x);
    const height = Math.abs(clientY - interaction.y);
    Object.assign(this.marqueeElement.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`,
    });

    const selectionRect = {
      left: Math.min(interaction.x, clientX),
      right: Math.max(interaction.x, clientX),
      top: Math.min(interaction.y, clientY),
      bottom: Math.max(interaction.y, clientY),
    };
    this.selectedThoughtIds = new Set(interaction.initialSelection);
    this.world?.querySelectorAll<HTMLElement>('.sprig-thought-node').forEach((node) => {
      const rect = node.getBoundingClientRect();
      const intersects =
        rect.left <= selectionRect.right &&
        rect.right >= selectionRect.left &&
        rect.top <= selectionRect.bottom &&
        rect.bottom >= selectionRect.top;
      if (intersects && node.dataset.thoughtId) this.selectedThoughtIds.add(node.dataset.thoughtId);
    });
    this.updateSelectedNodes();
  }

  private finishMarquee(): void {
    this.marqueeElement?.remove();
    this.marqueeElement = null;
  }

  private updateTransform(): void {
    if (this.world) {
      this.world.style.transform = `translate(${this.translateX}px, ${this.translateY}px) scale(${this.zoom})`;
    }
  }

  // prettier-ignore
  private updateEdges(): void {
    if (!this.svg || !this.graph || !this.world) return;
    while (this.svg.firstChild) this.svg.removeChild(this.svg.firstChild);

    const nodeHeights = new Map<string, number>();
    this.world.querySelectorAll<HTMLElement>('.sprig-thought-node').forEach((node) => {
      const id = node.dataset.thoughtId;
      if (id) nodeHeights.set(id, node.offsetHeight);
    });
    const obstacles = [...this.graph.nodes.values()].map((thought) => ({
      id: thought.id,
      x: thought.position.x + this.offsetX,
      y: thought.position.y + this.offsetY,
      width: NODE_WIDTH,
      height: nodeHeights.get(thought.id) ?? 180,
    }));

    for (const thought of this.graph.nodes.values()) {
      const thoughtHeight = nodeHeights.get(thought.id);
      if (thoughtHeight === undefined) continue;
      for (const parentId of getParentIds(thought)) {
        const parent = this.graph.nodes.get(parentId);
        if (!parent) continue;
        const parentHeight = nodeHeights.get(parent.id);
        if (parentHeight === undefined) continue;
        const vertical = this.graph.layoutOrientation === 'top-to-bottom';
        const forward = vertical
          ? thought.position.y + thoughtHeight / 2 >= parent.position.y + parentHeight / 2
          : thought.position.x + NODE_WIDTH / 2 >= parent.position.x + NODE_WIDTH / 2;
        const x1 =
          parent.position.x +
          this.offsetX +
          (vertical ? NODE_WIDTH / 2 : forward ? NODE_WIDTH : 0);
        const y1 =
          parent.position.y +
          this.offsetY +
          (vertical ? (forward ? parentHeight : 0) : parentHeight / 2);
        const x2 =
          thought.position.x +
          this.offsetX +
          (vertical ? NODE_WIDTH / 2 : forward ? 0 : NODE_WIDTH);
        const y2 =
          thought.position.y +
          this.offsetY +
          (vertical ? (forward ? 0 : thoughtHeight) : thoughtHeight / 2);
        const mainDistance = vertical ? y2 - y1 : x2 - x1;
        const direction = Math.sign(mainDistance) || 1;
        const curve = Math.max(45, Math.abs(mainDistance) * 0.45);
        const offsets = [0, 60, -60, 120, -120, 180, -180, 240, -240];
        let bestPath = '';
        let bestCollisions = Number.POSITIVE_INFINITY;

        for (const offset of offsets) {
          const c1x = vertical ? x1 + offset : x1 + direction * curve;
          const c1y = vertical ? y1 + direction * curve : y1 + offset;
          const c2x = vertical ? x2 + offset : x2 - direction * curve;
          const c2y = vertical ? y2 - direction * curve : y2 + offset;
          let collisions = 0;

          // Sample the Bézier curve and prefer the smallest detour that clears
          // every unrelated thought rectangle.
          for (let sample = 1; sample < 16; sample++) {
            const t = sample / 16;
            const inverse = 1 - t;
            const x =
              inverse ** 3 * x1 +
              3 * inverse ** 2 * t * c1x +
              3 * inverse * t ** 2 * c2x +
              t ** 3 * x2;
            const y =
              inverse ** 3 * y1 +
              3 * inverse ** 2 * t * c1y +
              3 * inverse * t ** 2 * c2y +
              t ** 3 * y2;
            if (
              obstacles.some(
                (obstacle) =>
                  obstacle.id !== parent.id &&
                  obstacle.id !== thought.id &&
                  x >= obstacle.x - 10 &&
                  x <= obstacle.x + obstacle.width + 10 &&
                  y >= obstacle.y - 10 &&
                  y <= obstacle.y + obstacle.height + 10,
              )
            ) {
              collisions++;
            }
          }

          if (collisions < bestCollisions) {
            bestCollisions = collisions;
            bestPath = `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`;
          }
          if (collisions === 0) break;
        }

        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', bestPath);
        path.classList.add('sprig-edge');
        this.svg.appendChild(path);
      }
    }
  }

  private startNodeDrag(event: PointerEvent, thought: Thought): void {
    // Shift-clicking a selected node toggles it out of the selection; do not
    // immediately begin dragging that now-deselected node.
    if (event.button !== 0 || !this.selectedThoughtIds.has(thought.id)) return;
    const selectedThoughts = [...(this.graph?.nodes.values() ?? [])]
      .filter((candidate) => this.selectedThoughtIds.has(candidate.id))
      .map((candidate) => ({
        thought: candidate,
        startX: candidate.position.x,
        startY: candidate.position.y,
      }));
    // Defensive fallback: a drag should always include its initiating thought.
    if (!selectedThoughts.some((item) => item.thought.id === thought.id)) {
      selectedThoughts.push({ thought, startX: thought.position.x, startY: thought.position.y });
    }
    this.interaction = {
      kind: 'node',
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      thoughts: selectedThoughts,
      before: this.graph ? this.history.capture(this.graph) : { id: '', nodes: [] },
    };
    event.preventDefault();
    event.stopPropagation();
  }

  private attachInteractions(): void {
    if (!this.viewport) return;
    this.viewport.addEventListener('pointerdown', this.onPointerDown, true);
    document.addEventListener('pointermove', this.onPointerMove, true);
    document.addEventListener('pointerup', this.onPointerUp, true);
    document.addEventListener('pointercancel', this.onPointerUp, true);
    document.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('blur', this.onWindowBlur);
    this.viewport.addEventListener('wheel', this.onWheel, { passive: false, capture: true });
  }

  private detachInteractions(): void {
    this.endTextSelectionTracking();
    this.viewport?.removeEventListener('pointerdown', this.onPointerDown, true);
    document.removeEventListener('pointermove', this.onPointerMove, true);
    document.removeEventListener('pointerup', this.onPointerUp, true);
    document.removeEventListener('pointercancel', this.onPointerUp, true);
    document.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('blur', this.onWindowBlur);
    this.viewport?.removeEventListener('wheel', this.onWheel, true);
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (!this.viewport || event.defaultPrevented || event.isComposing) return;
    if (event.key === 'Escape') {
      const openPanes = this.world?.querySelectorAll<HTMLElement>(
        '.sprig-outline-color-pane:not([hidden])',
      );
      if (openPanes?.length) {
        openPanes.forEach((pane) => (pane.hidden = true));
        this.world
          ?.querySelectorAll<HTMLButtonElement>('.sprig-outline-color-toggle')
          .forEach((button) => button.setAttribute('aria-expanded', 'false'));
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
    if (this.moveThoughtId && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.cancelMoveThought();
      return;
    }

    // Keep graph undo/redo scoped to the active Garden and leave native
    // editing shortcuts alone when focus is in an input or editor.
    const activeView = this.plugin.app.workspace.activeLeaf?.view;
    if (!activeView?.containerEl.contains(this.viewport)) return;

    const target = event.target;
    const activeElement = document.activeElement;
    const isEditable = (element: EventTarget | Element | null): boolean =>
      element instanceof HTMLElement &&
      !!element.closest(
        'input, textarea, select, [contenteditable="true"], [role="textbox"], .cm-content',
      );
    if (isEditable(target) || isEditable(activeElement)) return;

    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    const isUndo = key === 'z' && !event.shiftKey;
    const isRedo = key === 'y' || (key === 'z' && event.shiftKey);
    if (!isUndo && !isRedo) return;

    event.preventDefault();
    event.stopPropagation();
    if (isUndo) this.undo();
    else this.redo();
  };

  private beginTextSelectionTracking(pointerId: number, sourceNode: HTMLElement): void {
    this.endTextSelectionTracking();
    const thoughtId = sourceNode.dataset.thoughtId;
    if (!thoughtId || !this.viewport) return;

    this.textSelectionPointerId = pointerId;
    this.textSelectionThoughtId = thoughtId;
    sourceNode.addClass('is-text-selection-source');
    this.viewport.addClass('is-selecting-thought-text');
  }

  private endTextSelectionTracking(): void {
    if (this.textSelectionThoughtId) {
      this.world
        ?.querySelector<HTMLElement>(
          `[data-thought-id="${CSS.escape(this.textSelectionThoughtId)}"]`,
        )
        ?.removeClass('is-text-selection-source');
    }
    this.viewport?.removeClass('is-selecting-thought-text');
    this.textSelectionPointerId = null;
    this.textSelectionThoughtId = null;
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (!this.viewport || event.button !== 0 || this.interaction) return;
    const target = event.target as HTMLElement;
    if (!target.closest('.sprig-outline-color-pane, .sprig-outline-color-toggle')) {
      this.world?.querySelectorAll<HTMLElement>('.sprig-outline-color-pane').forEach((pane) => {
        pane.hidden = true;
      });
      this.world
        ?.querySelectorAll<HTMLButtonElement>('.sprig-outline-color-toggle')
        .forEach((button) => button.setAttribute('aria-expanded', 'false'));
    }
    const searchResults = this.viewport.querySelector<HTMLElement>('.sprig-search-results');
    // Clicking outside search dismisses results without clearing the query.
    if (searchResults && !target.closest('.sprig-search') && !searchResults.hidden) {
      searchResults.hidden = true;
    }
    // Let editors and rendered Markdown retain native text selection and input behavior.
    if (
      target.closest(
        '.sprig-search, .sprig-workspace-actions, .sprig-move-prompt, .sprig-outline-color-pane, .sprig-outline-color-toggle, textarea, input, select, [contenteditable="true"], .cm-content',
      )
    )
      return;

    const node = target.closest<HTMLElement>('.sprig-thought-node');
    if (this.moveThoughtId && node) {
      event.preventDefault();
      event.stopPropagation();
      const targetId = node.dataset.thoughtId ?? '';
      const descendants = this.graph
        ? new Set(getDescendants(this.graph, this.moveThoughtId).map((item) => item.id))
        : new Set<string>();
      const currentParentId = this.graph?.nodes.get(this.moveThoughtId)?.parentId;
      if (
        targetId !== this.moveThoughtId &&
        targetId !== currentParentId &&
        !descendants.has(targetId)
      ) {
        this.completeMoveThought(targetId);
      } else {
        new Notice('Choose a different thought outside the selected thought’s subtree.');
      }
      return;
    }
    if (node) {
      // The dedicated node bar remains the only node-movement handle.
      // Its own pointer handler starts a node drag after this capture handler returns.
      const thoughtId = node.dataset.thoughtId ?? '';
      const additive = event.shiftKey || event.ctrlKey || event.metaKey;
      // Preserve an existing multi-selection when pressing an already-selected
      // thought so its drag bar can move the whole group.
      if (additive) this.selectThought(thoughtId, true);
      else if (!this.selectedThoughtIds.has(thoughtId)) this.selectThought(thoughtId, false);
      // A native text-selection gesture is temporarily confined to its
      // originating thought. Other nodes become non-selectable until release.
      if (target.closest('.sprig-thought-content')) {
        this.beginTextSelectionTracking(event.pointerId, node);
      }
      // The dedicated node bar starts movement in its bubbling pointer handler.
      return;
    }

    const additive = event.shiftKey || event.ctrlKey || event.metaKey;
    const shouldMarquee = event.shiftKey;
    if (shouldMarquee) {
      this.startMarquee(event, additive);
      return;
    }

    // Defer deselection until pointer-up so a background drag only pans.
    this.interaction = {
      kind: 'pan',
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      startX: this.translateX,
      startY: this.translateY,
    };
    this.viewport.addClass('is-panning');
  };
  private onPointerMove = (event: PointerEvent): void => {
    const interaction = this.interaction;
    if (!interaction || event.pointerId !== interaction.pointerId || !this.world) return;

    if (interaction.kind === 'marquee') {
      this.updateMarquee(event.clientX, event.clientY);
    } else if (interaction.kind === 'node') {
      const deltaX = (event.clientX - interaction.x) / this.zoom;
      const deltaY = (event.clientY - interaction.y) / this.zoom;
      for (const item of interaction.thoughts) {
        item.thought.position.x = item.startX + deltaX;
        item.thought.position.y = item.startY + deltaY;
        const element = this.world.querySelector<HTMLElement>(
          `[data-thought-id="${CSS.escape(item.thought.id)}"]`,
        );
        if (element) {
          element.style.left = `${item.thought.position.x + this.offsetX}px`;
          element.style.top = `${item.thought.position.y + this.offsetY}px`;
        }
      }
      this.updateEdges();
    } else {
      this.translateX = interaction.startX + event.clientX - interaction.x;
      this.translateY = interaction.startY + event.clientY - interaction.y;
      this.updateTransform();
    }
  };

  private onPointerUp = (event: PointerEvent): void => {
    if (this.textSelectionPointerId === event.pointerId) {
      // Let the browser finish its native pointer-up selection update before
      // restoring selectability on the other thought nodes.
      requestAnimationFrame(() => {
        if (this.textSelectionPointerId === event.pointerId) this.endTextSelectionTracking();
      });
    }
    if (!this.interaction || event.pointerId !== this.interaction.pointerId) return;
    if (this.interaction.kind === 'node') this.finishNodeMove(this.interaction);
    if (this.interaction.kind === 'marquee') this.finishMarquee();
    if (this.interaction.kind === 'pan') {
      const distance = Math.hypot(
        event.clientX - this.interaction.x,
        event.clientY - this.interaction.y,
      );
      if (distance <= 4) this.clearSelection();
    }
    this.interaction = null;
    this.viewport?.removeClass('is-panning');
  };

  private finishNodeMove(interaction: Extract<Interaction, { kind: 'node' }>): void {
    const moved = interaction.thoughts.some(
      (item) => item.thought.position.x !== item.startX || item.thought.position.y !== item.startY,
    );
    if (!moved) return;
    this.history.recordSnapshot(interaction.before);
    this.requestSave();
  }

  private onWindowBlur = (): void => {
    this.endTextSelectionTracking();
    if (this.moveThoughtId) this.cancelMoveThought();
    if (this.interaction?.kind === 'marquee') this.finishMarquee();
    // A window losing focus can interrupt the normal pointer-up lifecycle.
    // Persist any movement completed up to this point before clearing it.
    if (this.interaction?.kind === 'node') this.finishNodeMove(this.interaction);
    this.interaction = null;
    this.viewport?.removeClass('is-panning');
  };

  private onWheel = (event: WheelEvent): void => {
    if (!this.viewport) return;
    // Search results are their own scrollable surface; let the browser scroll
    // that list instead of intercepting the wheel gesture as canvas zoom.
    if ((event.target as HTMLElement).closest('.sprig-search-results')) return;
    event.preventDefault();
    const rect = this.viewport.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const worldX = (px - this.translateX) / this.zoom;
    const worldY = (py - this.translateY) / this.zoom;
    const zoomFactor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
    // Fit Garden may place the viewport below the manual zoom floor. Allow
    // smooth zoom-in from that fitted scale, but clamp manual zoom-out.
    const minimumZoom = event.deltaY < 0 ? MIN_FIT_ZOOM : MIN_ZOOM;
    const nextZoom = Math.min(MAX_ZOOM, Math.max(minimumZoom, this.zoom * zoomFactor));
    this.zoom = nextZoom;
    this.translateX = px - worldX * nextZoom;
    this.translateY = py - worldY * nextZoom;
    this.updateTransform();
  };
}
