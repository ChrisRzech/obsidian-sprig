import {
  App,
  Component,
  MarkdownRenderer,
  Menu,
  Modal,
  Platform,
  Notice,
  setIcon,
  setTooltip,
} from 'obsidian';
import type SprigPlugin from '../main';
import type { Graph, LayoutOrientation } from '../graph/Graph';
import { THOUGHT_OUTLINE_COLORS, type ThoughtOutlineColor } from '../graph/Thought';
import type { Thought } from '../graph/Thought';
import { GraphHistory, type GraphSnapshot } from '../graph/GraphHistory';
import {
  validateGraph,
  createChild,
  deleteThought,
  reparentThought,
  getDescendants,
  deleteAllChildren,
  calculateTreeLayout,
} from '../graph/GraphOperations';

const NODE_WIDTH = 300;
const WORLD_PADDING = 220;
const MIN_ZOOM = 0.35;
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
  save: HTMLButtonElement;
  cancel: HTMLButtonElement;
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
        const save = node?.querySelector<HTMLButtonElement>('.sprig-node-save-button');
        const cancel = node?.querySelector<HTMLButtonElement>('.sprig-node-cancel-button');
        if (content && edit && save && cancel) {
          this.beginEditing(content, root, { edit, save, cancel });
        }
      }
    }
  }

  organizeGraph(): void {
    if (!this.graph || !this.world || this.graph.nodes.size < 2) {
      new Notice('Add more thoughts before organizing this Garden.');
      return;
    }

    new OrganizeGardenModal(
      this.plugin.app,
      this.graph.nodes.size,
      this.graph.layoutOrientation ?? 'left-to-right',
      () => {
        if (!this.graph || !this.world) return;
        const heights = new Map<string, number>();
        this.world.querySelectorAll<HTMLElement>('.sprig-thought-node').forEach((node) => {
          const id = node.dataset.thoughtId;
          if (id) heights.set(id, node.offsetHeight);
        });

        const positions = calculateTreeLayout(this.graph, heights);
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
          new Notice(`Organized ${positions.size} thoughts.`);
        });
      },
    ).open();
  }

  private switchLayoutOrientation(): void {
    if (!this.graph || !this.world || this.graph.nodes.size < 2) {
      new Notice('Add more thoughts before changing the layout.');
      return;
    }
    const current = this.graph.layoutOrientation ?? 'left-to-right';
    const target: LayoutOrientation =
      current === 'left-to-right' ? 'top-to-bottom' : 'left-to-right';
    new OrganizeGardenModal(
      this.plugin.app,
      this.graph.nodes.size,
      target,
      () => {
        if (!this.graph || !this.world) return;
        const heights = new Map<string, number>();
        this.world.querySelectorAll<HTMLElement>('.sprig-thought-node').forEach((node) => {
          const id = node.dataset.thoughtId;
          if (id) heights.set(id, node.offsetHeight);
        });
        this.history.record(this.graph);
        this.graph.layoutOrientation = target;
        const positions = calculateTreeLayout(this.graph, heights, 180, 36, undefined, target);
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
      },
      true,
    ).open();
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
        MIN_ZOOM,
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
      attr: { type: 'button', 'aria-label': 'Create child thought' },
    });
    setIcon(add, 'plus');
    setTooltip(add, 'Create Child Thought');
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

    const save = actions.createEl('button', {
      cls: 'sprig-node-button sprig-node-save-button',
      attr: { type: 'button', 'aria-label': 'Save thought' },
    });
    save.hidden = true;

    const cancel = actions.createEl('button', {
      cls: 'sprig-node-button sprig-node-cancel-button',
      attr: { type: 'button', 'aria-label': 'Cancel editing' },
    });
    cancel.hidden = true;

    setIcon(edit, 'pencil');
    setIcon(save, 'check');
    setIcon(cancel, 'x');
    setTooltip(edit, 'Edit Thought');
    setTooltip(save, 'Save Changes');
    setTooltip(cancel, 'Cancel Editing');

    const more = actions.createEl('button', {
      cls: 'sprig-node-button',
      attr: { type: 'button', 'aria-label': 'More thought actions' },
    });
    setIcon(more, 'ellipsis');
    setTooltip(more, 'More Actions');
    for (const button of [edit, colorToggle, save, cancel, more]) {
      button.addEventListener('pointerdown', (e) => e.stopPropagation());
    }
    edit.addEventListener('click', (e) => {
      e.stopPropagation();
      const content = node.querySelector<HTMLElement>('.sprig-thought-content');
      if (content) this.beginEditing(content, thought, { edit, save, cancel });
    });
    save.addEventListener('click', (e) => {
      e.stopPropagation();
      const content = node.querySelector<HTMLElement>('.sprig-thought-content');
      const editor = content?.querySelector<HTMLTextAreaElement>('.sprig-thought-editor');
      if (content && editor) this.saveEditing(content, thought, editor, { edit, save, cancel });
    });
    cancel.addEventListener('click', (e) => {
      e.stopPropagation();
      const content = node.querySelector<HTMLElement>('.sprig-thought-content');
      if (content) this.cancelEditing(content, thought, { edit, save, cancel });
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
          .setTitle('Create child thought')
          .setIcon('plus')
          .onClick(() => void this.addChild(thought)),
      );
      const descendantCount = this.graph ? getDescendants(this.graph, thought.id).length : 0;
      menu.addItem((item) =>
        item
          .setTitle('Organize children')
          .setIcon('git-branch')
          .setDisabled(descendantCount === 0)
          .onClick(() => this.confirmOrganizeChildren(thought)),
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
          .setTitle('Delete all children')
          .setIcon('trash-2')
          .setDisabled(descendantCount === 0)
          .onClick(() => this.confirmDeleteAllChildren(thought)),
      );
      menu.addSeparator();
      menu.addItem((item) =>
        item
          .setTitle('Delete thought')
          .setIcon('trash')
          .onClick(() => this.confirmDeleteThought(thought)),
      );
      menu.showAtMouseEvent(e as MouseEvent);
    });

    const content = node.createDiv({ cls: 'sprig-thought-content' });
    await this.renderContent(content, thought);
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
        this.cancelEditing(content, thought, controls);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        this.saveEditing(content, thought, editor, controls);
      }
    });

    controls.edit.hidden = true;
    controls.save.hidden = false;
    controls.cancel.hidden = false;
    editor.focus();
    editor.setSelectionRange(editor.value.length, editor.value.length);
  }

  private async saveEditing(
    content: HTMLElement,
    thought: Thought,
    editor: HTMLTextAreaElement,
    controls: NodeEditControls,
  ): Promise<void> {
    if (thought.content !== editor.value && this.graph) this.history.record(this.graph);
    thought.content = editor.value;
    content.removeClass('is-editing');
    controls.edit.hidden = false;
    controls.save.hidden = true;
    controls.cancel.hidden = true;
    this.requestSave();
    await this.renderContent(content, thought);
  }

  private async cancelEditing(
    content: HTMLElement,
    thought: Thought,
    controls: NodeEditControls,
  ): Promise<void> {
    content.removeClass('is-editing');
    controls.edit.hidden = false;
    controls.save.hidden = true;
    controls.cancel.hidden = true;
    await this.renderContent(content, thought);
  }

  private async addChild(parent: Thought): Promise<void> {
    if (!this.graph || !this.world) return;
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
    const save = node?.querySelector<HTMLButtonElement>('.sprig-node-save-button');
    const cancel = node?.querySelector<HTMLButtonElement>('.sprig-node-cancel-button');
    if (content && edit && save && cancel) {
      this.beginEditing(content, child, { edit, save, cancel });
    }
  }

  private confirmOrganizeChildren(thought: Thought): void {
    if (!this.graph) return;
    const descendantCount = getDescendants(this.graph, thought.id).length;
    if (descendantCount === 0) return;

    new OrganizeChildrenModal(
      this.plugin.app,
      descendantCount,
      this.graph.layoutOrientation ?? 'left-to-right',
      () => {
        if (!this.graph || !this.world || !this.graph.nodes.has(thought.id)) return;
        const heights = new Map<string, number>();
        this.world.querySelectorAll<HTMLElement>('.sprig-thought-node').forEach((node) => {
          const id = node.dataset.thoughtId;
          if (id) heights.set(id, node.offsetHeight);
        });

        // The selected thought stays exactly where it is. Only its descendants
        // receive new positions, following the Garden's selected orientation.
        const positions = calculateTreeLayout(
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
          new Notice(`Organized ${descendantCount} thoughts beneath this thought.`);
        });
      },
    ).open();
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

  private confirmDeleteAllChildren(thought: Thought): void {
    if (!this.graph) return;
    const descendantCount = getDescendants(this.graph, thought.id).length;
    if (descendantCount === 0) return;

    new DeleteDescendantsModal(this.plugin.app, descendantCount, () => {
      if (!this.graph || !this.graph.nodes.has(thought.id)) return;
      if (getDescendants(this.graph, thought.id).length === 0) return;
      this.history.record(this.graph);
      const deletedCount = deleteAllChildren(this.graph, thought.id);
      if (deletedCount === 0) return;
      this.requestSave();
      void this.refresh();
      new Notice(`Deleted ${deletedCount} ${deletedCount === 1 ? 'descendant' : 'descendants'}.`);
    }).open();
  }

  private confirmDeleteThought(thought: Thought): void {
    if (!this.graph || this.graph.nodes.size <= 1) {
      new Notice('The root thought cannot be deleted while it is the only thought.');
      return;
    }
    if (thought.parentId === null) {
      new Notice('The root thought cannot be deleted.');
      return;
    }

    const directChildCount = [...this.graph.nodes.values()].filter(
      (candidate) => candidate.parentId === thought.id,
    ).length;

    new DeleteThoughtModal(this.plugin.app, directChildCount, () => {
      if (!this.graph || !this.graph.nodes.has(thought.id) || thought.parentId === null) return;
      this.history.record(this.graph);
      deleteThought(this.graph, thought);
      this.selectedThoughtIds.delete(thought.id);
      this.requestSave();
      void this.refresh();
    }).open();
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

  private updateSelectedNodes(): void {
    this.world?.querySelectorAll<HTMLElement>('.sprig-thought-node').forEach((node) => {
      node.toggleClass('is-selected', this.selectedThoughtIds.has(node.dataset.thoughtId ?? ''));
    });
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

  private updateEdges(): void {
    if (!this.svg || !this.graph || !this.world) return;
    while (this.svg.firstChild) this.svg.removeChild(this.svg.firstChild);

    const nodeHeights = new Map<string, number>();
    this.world.querySelectorAll<HTMLElement>('.sprig-thought-node').forEach((node) => {
      const id = node.dataset.thoughtId;
      if (id) nodeHeights.set(id, node.offsetHeight);
    });

    for (const thought of this.graph.nodes.values()) {
      if (!thought.parentId) continue;
      const parent = this.graph.nodes.get(thought.parentId);
      if (!parent) continue;

      const parentHeight = nodeHeights.get(parent.id);
      const thoughtHeight = nodeHeights.get(thought.id);
      if (parentHeight === undefined || thoughtHeight === undefined) continue;

      const vertical = this.graph.layoutOrientation === 'top-to-bottom';
      const x1 = parent.position.x + this.offsetX + (vertical ? NODE_WIDTH / 2 : NODE_WIDTH);
      const y1 = parent.position.y + this.offsetY + (vertical ? parentHeight : parentHeight / 2);
      const x2 = thought.position.x + this.offsetX + (vertical ? NODE_WIDTH / 2 : 0);
      const y2 = thought.position.y + this.offsetY + (vertical ? 0 : thoughtHeight / 2);
      const curve = Math.max(45, Math.abs(vertical ? y2 - y1 : x2 - x1) * 0.45);

      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute(
        'd',
        vertical
          ? `M ${x1} ${y1} C ${x1} ${y1 + curve}, ${x2} ${y2 - curve}, ${x2} ${y2}`
          : `M ${x1} ${y1} C ${x1 + curve} ${y1}, ${x2 - curve} ${y2}, ${x2} ${y2}`,
      );
      path.classList.add('sprig-edge');
      this.svg.appendChild(path);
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
    const nextZoom = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, this.zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1)),
    );
    this.zoom = nextZoom;
    this.translateX = px - worldX * nextZoom;
    this.translateY = py - worldY * nextZoom;
    this.updateTransform();
  };
}

class DeleteThoughtModal extends Modal {
  constructor(
    app: App,
    private directChildCount: number,
    private onConfirm: () => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl('h2', { text: 'Delete this thought?' });

    const impact =
      this.directChildCount > 0
        ? `Its ${this.directChildCount} direct ${this.directChildCount === 1 ? 'child' : 'children'} will be reconnected to its parent. All descendant thoughts and their content will be preserved.`
        : 'No other thoughts will be deleted.';
    contentEl.createEl('p', {
      text: `This will permanently delete the selected thought. ${impact} You can undo this action with Undo.`,
    });

    const buttons = contentEl.createDiv({ cls: 'modal-button-container' });
    const cancel = buttons.createEl('button', { text: 'Cancel' });
    cancel.addEventListener('click', () => this.close());

    const confirm = buttons.createEl('button', { text: 'Delete thought', cls: 'mod-warning' });
    confirm.addEventListener('click', () => {
      this.close();
      this.onConfirm();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

class DeleteDescendantsModal extends Modal {
  constructor(
    app: App,
    private descendantCount: number,
    private onConfirm: () => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl('h2', { text: 'Delete all children?' });
    const noun = this.descendantCount === 1 ? 'thought' : 'thoughts';
    contentEl.createEl('p', {
      text: `This will permanently delete all ${this.descendantCount} descendant ${noun} beneath this thought, including descendants at every depth. The selected thought will be kept.`,
    });

    const buttons = contentEl.createDiv({ cls: 'modal-button-container' });
    const cancel = buttons.createEl('button', { text: 'Cancel' });
    cancel.addEventListener('click', () => this.close());

    const confirm = buttons.createEl('button', { text: 'Delete all children', cls: 'mod-warning' });
    confirm.addEventListener('click', () => {
      this.close();
      this.onConfirm();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

class OrganizeChildrenModal extends Modal {
  constructor(
    app: App,
    private descendantCount: number,
    private orientation: LayoutOrientation,
    private onConfirm: () => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl('h2', { text: 'Organize children?' });
    const noun = this.descendantCount === 1 ? 'thought' : 'thoughts';
    contentEl.createEl('p', {
      text: `This will arrange all ${this.descendantCount} descendant ${noun} beneath the selected thought into a ${this.orientation === 'top-to-bottom' ? 'top-to-bottom' : 'left-to-right'} layout. The selected thought will remain in its current position; only the positions of its descendants will change. Thought content and parent-child relationships will remain unchanged.`,
    });

    const buttons = contentEl.createDiv({ cls: 'modal-button-container' });
    const cancel = buttons.createEl('button', { text: 'Cancel' });
    cancel.addEventListener('click', () => this.close());

    const confirm = buttons.createEl('button', { text: 'Organize children', cls: 'mod-cta' });
    confirm.addEventListener('click', () => {
      this.close();
      this.onConfirm();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

class OrganizeGardenModal extends Modal {
  constructor(
    app: App,
    private thoughtCount: number,
    private orientation: LayoutOrientation,
    private onConfirm: () => void,
    private isOrientationChange = false,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl('h2', {
      text: this.isOrientationChange ? 'Change layout orientation?' : 'Organize this Garden?',
    });
    contentEl.createEl('p', {
      text: `This will arrange all ${this.thoughtCount} thoughts into a ${this.orientation === 'top-to-bottom' ? 'top-to-bottom' : 'left-to-right'} layout, with the root thought anchored at coordinate (0, 0). Your current manual node positions will be replaced; thought content and parent-child relationships will remain unchanged. The selected orientation will be saved with this Garden.`,
    });

    const buttons = contentEl.createDiv({ cls: 'modal-button-container' });
    const cancel = buttons.createEl('button', { text: 'Cancel' });
    cancel.addEventListener('click', () => this.close());

    const confirm = buttons.createEl('button', {
      text: this.isOrientationChange ? 'Change layout' : 'Organize Garden',
      cls: 'mod-cta',
    });
    confirm.addEventListener('click', () => {
      this.close();
      this.onConfirm();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
