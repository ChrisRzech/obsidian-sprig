import type { Graph } from './Graph';
import type { Thought } from './Thought';

export function getRootThought(graph: Graph): Thought | undefined {
  return [...graph.nodes.values()].find(t => t.parentId === null);
}

export function getChildren(graph: Graph, parentId: string): Thought[] {
  return [...graph.nodes.values()].filter(t => t.parentId === parentId);
}

export function getDescendants(graph: Graph, parentId: string): Thought[] {
  const descendants: Thought[] = [];
  const visited = new Set<string>([parentId]);
  const pending = [...getChildren(graph, parentId)];

  while (pending.length > 0) {
    const thought = pending.pop()!;
    if (visited.has(thought.id)) continue;
    visited.add(thought.id);
    descendants.push(thought);
    pending.push(...getChildren(graph, thought.id));
  }

  return descendants;
}

export function deleteAllChildren(graph: Graph, parentId: string): number {
  const descendants = getDescendants(graph, parentId);
  for (const thought of descendants) graph.nodes.delete(thought.id);
  return descendants.length;
}

export function validateGraph(graph: Graph): string[] {
  const errors: string[] = [];
  const roots = [...graph.nodes.values()].filter(t => t.parentId === null);
  if (roots.length !== 1) errors.push(`Expected exactly one root thought; found ${roots.length}.`);
  for (const [key, t] of graph.nodes) {
    if (key !== t.id) errors.push(`Map key does not match thought ID ${t.id}.`);
    if (t.parentId !== null && !graph.nodes.has(t.parentId)) errors.push(`Thought ${t.id} references missing parent ${t.parentId}.`);
    if (!Number.isFinite(t.position.x) || !Number.isFinite(t.position.y)) errors.push(`Thought ${t.id} has an invalid position.`);
  }
  for (const t of graph.nodes.values()) {
    const seen = new Set<string>(); let current: Thought | undefined = t;
    while (current) {
      if (seen.has(current.id)) { errors.push(`Cycle detected involving thought ${current.id}.`); break; }
      seen.add(current.id); current = current.parentId ? graph.nodes.get(current.parentId) : undefined;
    }
  }
  return [...new Set(errors)];
}

export function createChild(graph: Graph, parent: Thought): Thought {
  const siblings = getChildren(graph, parent.id);
  const id = crypto.randomUUID();
  const child: Thought = {
    id, parentId: parent.id,
    position: { x: parent.position.x + 420, y: parent.position.y + (siblings.length === 0 ? 0 : (siblings.length % 2 ? 1 : -1) * Math.ceil(siblings.length / 2) * 190) },
    content: ''
  };
  graph.nodes.set(id, child); return child;
}

export function deleteThought(graph: Graph, thought: Thought): void {
  for (const child of getChildren(graph, thought.id)) child.parentId = thought.parentId;
  graph.nodes.delete(thought.id);
}
