import { Component, MarkdownRenderer, Menu, Notice } from 'obsidian';
import type SprigPlugin from '../main';
import type { Graph } from '../graph/Graph';
import type { Thought } from '../graph/Thought';
import { validateGraph, createChild, deleteThought } from '../graph/GraphOperations';

const NODE_WIDTH = 300;
const WORLD_PADDING = 220;
const MIN_ZOOM = 0.35;
const MAX_ZOOM = 2;
type Interaction = { kind: 'pan' | 'node'; pointerId: number; x: number; y: number; startX: number; startY: number; thought?: Thought } | null;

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
  private saveQueued = false;
  constructor(private plugin: SprigPlugin, private onChange: () => void) { this.component.load(); }

  async render(container: HTMLElement, graph: Graph): Promise<void> {
    this.graph = graph; container.empty(); container.addClass('sprig-graph-viewport'); this.viewport = container as HTMLDivElement;
    const errors = validateGraph(graph);
    if (errors.length) { const error = container.createDiv({ cls: 'sprig-graph-error' }); error.createEl('h3', { text: 'Unable to display graph' }); errors.forEach(e => error.createEl('p', { text: e })); return; }
    const bounds = this.getBounds();
    const worldWidth = Math.max(1100, bounds.maxX - bounds.minX + WORLD_PADDING * 2);
    const worldHeight = Math.max(700, bounds.maxY - bounds.minY + WORLD_PADDING * 2);
    this.offsetX = WORLD_PADDING - bounds.minX; this.offsetY = WORLD_PADDING - bounds.minY;
    const world = container.createDiv({ cls: 'sprig-graph-world' }); this.world = world;
    world.style.width = `${worldWidth}px`; world.style.height = `${worldHeight}px`;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); this.svg = svg;
    svg.classList.add('sprig-edges'); svg.setAttribute('width', `${worldWidth}`); svg.setAttribute('height', `${worldHeight}`); svg.setAttribute('viewBox', `0 0 ${worldWidth} ${worldHeight}`); world.appendChild(svg);
    const layer = world.createDiv({ cls: 'sprig-nodes-layer' });
    for (const thought of graph.nodes.values()) await this.renderNode(layer, thought);
    this.translateX = (container.clientWidth - worldWidth) / 2; this.translateY = (container.clientHeight - worldHeight) / 2;
    this.updateTransform(); this.updateEdges(); this.attachInteractions();
  }

  unload(): void { this.detachInteractions(); this.component.unload(); this.viewport = null; this.world = null; this.svg = null; this.graph = null; }
  private getBounds() {
    const nodes = [...(this.graph?.nodes.values() ?? [])];
    return nodes.length ? { minX: Math.min(...nodes.map(n => n.position.x)), minY: Math.min(...nodes.map(n => n.position.y)), maxX: Math.max(...nodes.map(n => n.position.x + NODE_WIDTH)), maxY: Math.max(...nodes.map(n => n.position.y + 180)) } : { minX: 0, minY: 0, maxX: NODE_WIDTH, maxY: 180 };
  }
  private async renderNode(layer: HTMLElement, thought: Thought): Promise<void> {
    const node = layer.createDiv({ cls: 'sprig-thought-node' }); node.dataset.thoughtId = thought.id;
    node.style.left = `${thought.position.x + this.offsetX}px`; node.style.top = `${thought.position.y + this.offsetY}px`; node.style.width = `${NODE_WIDTH}px`;
    if (thought.parentId === null) node.addClass('sprig-root-node');
    const bar = node.createDiv({ cls: 'sprig-node-bar' });
    bar.createSpan({ cls: 'sprig-drag-grip', text: '⠿' });
    const actions = bar.createDiv({ cls: 'sprig-node-actions' });
    const add = actions.createEl('button', { cls: 'sprig-node-button', attr: { 'aria-label': 'Create child thought', title: 'Create child thought' }, text: '+' });
    add.addEventListener('pointerdown', e => e.stopPropagation());
    add.addEventListener('click', e => { e.stopPropagation(); void this.addChild(thought); });
    const more = actions.createEl('button', { cls: 'sprig-node-button', attr: { 'aria-label': 'More thought actions', title: 'More actions' }, text: '⋯' });
    more.addEventListener('pointerdown', e => e.stopPropagation());
    more.addEventListener('click', e => { e.stopPropagation(); const menu = new Menu(); menu.addItem(item => item.setTitle('Create child thought').setIcon('plus').onClick(() => void this.addChild(thought))); menu.addItem(item => item.setTitle('Delete thought').setIcon('trash').onClick(() => this.removeThought(thought))); menu.showAtMouseEvent(e as MouseEvent); });
    const content = node.createDiv({ cls: 'sprig-thought-content' });
    await this.renderContent(content, thought);
    bar.addEventListener('pointerdown', e => this.startNodeDrag(e, thought));
  }
  private async renderContent(content: HTMLElement, thought: Thought): Promise<void> {
    content.empty(); content.addClass('is-rendered');
    if (!thought.content.trim()) { content.createDiv({ cls: 'sprig-thought-placeholder', text: 'Write a thought…' }); }
    else await MarkdownRenderer.render(this.plugin.app, thought.content, content, '', this.component);
    content.addEventListener('click', () => { if (content.querySelector('textarea')) return; this.editContent(content, thought); }, { once: true });
  }
  private editContent(content: HTMLElement, thought: Thought): void {
    content.empty(); content.removeClass('is-rendered');
    const editor = content.createEl('textarea', { cls: 'sprig-thought-editor' }); editor.value = thought.content; editor.placeholder = 'Write a thought…'; editor.rows = Math.max(2, Math.min(8, editor.value.split('\n').length + 1));
    editor.addEventListener('input', () => { thought.content = editor.value; editor.rows = Math.max(2, Math.min(12, editor.value.split('\n').length + 1)); this.queueSave(); });
    editor.addEventListener('pointerdown', e => e.stopPropagation());
    editor.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); editor.blur(); } });
    editor.addEventListener('blur', () => { thought.content = editor.value; this.queueSave(); void this.renderContent(content, thought); });
    editor.focus(); editor.setSelectionRange(editor.value.length, editor.value.length);
  }
  private async addChild(parent: Thought): Promise<void> {
    if (!this.graph || !this.world) return;
    const child = createChild(this.graph, parent);
    const layer = this.world.querySelector<HTMLElement>('.sprig-nodes-layer'); if (!layer) return;
    await this.renderNode(layer, child); this.updateEdges(); this.queueSave();
    const node = layer.querySelector<HTMLElement>(`[data-thought-id="${CSS.escape(child.id)}"]`);
    const content = node?.querySelector<HTMLElement>('.sprig-thought-content'); if (content) this.editContent(content, child);
  }
  private removeThought(thought: Thought): void {
    if (!this.graph || this.graph.nodes.size <= 1) { new Notice('The root thought cannot be deleted while it is the only thought.'); return; }
    if (thought.parentId === null) { new Notice('The root thought cannot be deleted.'); return; }
    deleteThought(this.graph, thought); this.queueSave(); void this.refresh();
  }
  private async refresh(): Promise<void> {
    if (this.viewport && this.graph) { const container = this.viewport; await this.render(container, this.graph); }
  }
  private queueSave(): void { if (this.saveQueued) return; this.saveQueued = true; window.setTimeout(() => { this.saveQueued = false; this.onChange(); }, 300); }
  private updateTransform(): void { if (this.world) this.world.style.transform = `translate(${this.translateX}px, ${this.translateY}px) scale(${this.zoom})`; }
  private updateEdges(): void {
    if (!this.svg || !this.graph) return; while (this.svg.firstChild) this.svg.removeChild(this.svg.firstChild);
    for (const t of this.graph.nodes.values()) {
      if (!t.parentId) continue; const p = this.graph.nodes.get(t.parentId); if (!p) continue;
      const x1 = p.position.x + this.offsetX + NODE_WIDTH, y1 = p.position.y + this.offsetY + 65;
      const x2 = t.position.x + this.offsetX, y2 = t.position.y + this.offsetY + 65; const curve = Math.max(45, Math.abs(x2 - x1) * .45);
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', `M ${x1} ${y1} C ${x1 + curve} ${y1}, ${x2 - curve} ${y2}, ${x2} ${y2}`); path.classList.add('sprig-edge'); this.svg.appendChild(path);
    }
  }
  private startNodeDrag(event: PointerEvent, thought: Thought): void {
    if (event.button !== 0) return; this.interaction = { kind: 'node', pointerId: event.pointerId, x: event.clientX, y: event.clientY, startX: thought.position.x, startY: thought.position.y, thought }; event.preventDefault(); event.stopPropagation();
  }
  private attachInteractions(): void {
    if (!this.viewport) return; this.viewport.addEventListener('pointerdown', this.onPointerDown, true); document.addEventListener('pointermove', this.onPointerMove, true); document.addEventListener('pointerup', this.onPointerUp, true); document.addEventListener('pointercancel', this.onPointerUp, true); this.viewport.addEventListener('wheel', this.onWheel, { passive: false, capture: true });
  }
  private detachInteractions(): void { this.viewport?.removeEventListener('pointerdown', this.onPointerDown, true); document.removeEventListener('pointermove', this.onPointerMove, true); document.removeEventListener('pointerup', this.onPointerUp, true); document.removeEventListener('pointercancel', this.onPointerUp, true); this.viewport?.removeEventListener('wheel', this.onWheel, true); }
  private onPointerDown = (event: PointerEvent): void => {
    if (!this.viewport || event.button !== 0 || this.interaction) return;
    const target = event.target as HTMLElement;
    if (target.closest('.sprig-thought-node')) return;
    this.interaction = { kind: 'pan', pointerId: event.pointerId, x: event.clientX, y: event.clientY, startX: this.translateX, startY: this.translateY }; this.viewport.addClass('is-panning');
  };
  private onPointerMove = (event: PointerEvent): void => {
    const i = this.interaction; if (!i || event.pointerId !== i.pointerId || !this.world) return;
    if (i.kind === 'node' && i.thought) { i.thought.position.x = i.startX + (event.clientX - i.x) / this.zoom; i.thought.position.y = i.startY + (event.clientY - i.y) / this.zoom; const el = this.world.querySelector<HTMLElement>(`[data-thought-id="${CSS.escape(i.thought.id)}"]`); if (el) { el.style.left = `${i.thought.position.x + this.offsetX}px`; el.style.top = `${i.thought.position.y + this.offsetY}px`; } this.updateEdges(); }
    else { this.translateX = i.startX + event.clientX - i.x; this.translateY = i.startY + event.clientY - i.y; this.updateTransform(); }
  };
  private onPointerUp = (event: PointerEvent): void => { if (!this.interaction || event.pointerId !== this.interaction.pointerId) return; if (this.interaction.kind === 'node') this.queueSave(); this.interaction = null; this.viewport?.removeClass('is-panning'); };
  private onWheel = (event: WheelEvent): void => {
    if (!this.viewport) return; event.preventDefault(); const rect = this.viewport.getBoundingClientRect(); const px = event.clientX - rect.left, py = event.clientY - rect.top; const wx = (px - this.translateX) / this.zoom, wy = (py - this.translateY) / this.zoom; const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1))); this.zoom = next; this.translateX = px - wx * next; this.translateY = py - wy * next; this.updateTransform();
  };
}
