import type { Graph } from './Graph';
import type { Thought } from './Thought';

/**
 * Snapshot-based, per-Garden undo history.
 *
 * History lives with the plugin instance rather than the renderer so closing
 * and reopening a Garden does not discard its undo stack. A plugin reload
 * starts a fresh history, matching the usual lifetime of an editor undo stack.
 */
export interface GraphSnapshot {
  id: string;
  nodes: Thought[];
  layoutOrientation?: Graph['layoutOrientation'];
}

function cloneThought(thought: Thought): Thought {
  return {
    id: thought.id,
    parentId: thought.parentId,
    additionalParentIds: thought.additionalParentIds ? [...thought.additionalParentIds] : undefined,
    position: { x: thought.position.x, y: thought.position.y },
    content: thought.content,
    outlineColor: thought.outlineColor,
  };
}

export class GraphHistory {
  private readonly undoStack: GraphSnapshot[] = [];
  private readonly redoStack: GraphSnapshot[] = [];
  private readonly maxEntries = 100;

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  capture(graph: Graph): GraphSnapshot {
    return {
      id: graph.id,
      nodes: [...graph.nodes.values()].map(cloneThought),
      layoutOrientation: graph.layoutOrientation,
    };
  }

  /** Record a pre-change snapshot as the state to restore on the next undo. */
  record(graph: Graph): void {
    this.recordSnapshot(this.capture(graph));
  }

  recordSnapshot(snapshot: GraphSnapshot): void {
    this.undoStack.push({
      id: snapshot.id,
      nodes: snapshot.nodes.map(cloneThought),
      layoutOrientation: snapshot.layoutOrientation,
    });
    if (this.undoStack.length > this.maxEntries) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  undo(graph: Graph): boolean {
    const previous = this.undoStack.pop();
    if (!previous) return false;
    this.redoStack.push(this.capture(graph));
    this.restore(graph, previous);
    return true;
  }

  redo(graph: Graph): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(this.capture(graph));
    this.restore(graph, next);
    return true;
  }

  private restore(graph: Graph, snapshot: GraphSnapshot): void {
    graph.id = snapshot.id;
    graph.layoutOrientation = snapshot.layoutOrientation;
    graph.nodes = new Map(
      snapshot.nodes.map((thought) => {
        const clone = cloneThought(thought);
        return [clone.id, clone];
      }),
    );
  }
}
