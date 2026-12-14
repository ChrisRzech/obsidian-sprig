import type { Graph } from './Graph';
import type { Thought } from './Thought';

export function getRootThought(graph: Graph): Thought | undefined {
  return [...graph.nodes.values()].find((t) => t.parentId === null);
}

export function getChildren(graph: Graph, parentId: string): Thought[] {
  return [...graph.nodes.values()].filter((t) => t.parentId === parentId);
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
  const roots = [...graph.nodes.values()].filter((t) => t.parentId === null);
  if (roots.length !== 1) errors.push(`Expected exactly one root thought; found ${roots.length}.`);
  for (const [key, t] of graph.nodes) {
    if (key !== t.id) errors.push(`Map key does not match thought ID ${t.id}.`);
    if (t.parentId !== null && !graph.nodes.has(t.parentId))
      errors.push(`Thought ${t.id} references missing parent ${t.parentId}.`);
    if (!Number.isFinite(t.position.x) || !Number.isFinite(t.position.y))
      errors.push(`Thought ${t.id} has an invalid position.`);
  }
  for (const t of graph.nodes.values()) {
    const seen = new Set<string>();
    let current: Thought | undefined = t;
    while (current) {
      if (seen.has(current.id)) {
        errors.push(`Cycle detected involving thought ${current.id}.`);
        break;
      }
      seen.add(current.id);
      current = current.parentId ? graph.nodes.get(current.parentId) : undefined;
    }
  }
  return [...new Set(errors)];
}

export function createChild(graph: Graph, parent: Thought): Thought {
  const siblings = getChildren(graph, parent.id);
  const id = crypto.randomUUID();
  const child: Thought = {
    id,
    parentId: parent.id,
    position: {
      x: parent.position.x + 420,
      y:
        parent.position.y +
        (siblings.length === 0
          ? 0
          : (siblings.length % 2 ? 1 : -1) * Math.ceil(siblings.length / 2) * 190),
    },
    content: '',
  };
  graph.nodes.set(id, child);
  return child;
}

export function deleteThought(graph: Graph, thought: Thought): void {
  for (const child of getChildren(graph, thought.id)) child.parentId = thought.parentId;
  graph.nodes.delete(thought.id);
}

/**
 * Change a thought's parent without changing its identity, content, position,
 * or descendants. A node cannot be moved beneath itself or its own subtree.
 */
export function reparentThought(graph: Graph, thoughtId: string, newParentId: string): boolean {
  const thought = graph.nodes.get(thoughtId);
  const newParent = graph.nodes.get(newParentId);
  if (!thought || !newParent || thought.parentId === null) return false;
  if (thoughtId === newParentId || thought.parentId === newParentId) return false;

  const descendantIds = new Set(
    getDescendants(graph, thoughtId).map((descendant) => descendant.id),
  );
  if (descendantIds.has(newParentId)) return false;

  thought.parentId = newParentId;
  return true;
}

/**
 * Calculate a deterministic, left-to-right tree layout.
 *
 * Node heights are supplied by the renderer so the layout accounts for
 * variable-length Markdown content. Existing vertical order determines
 * sibling order, keeping the result predictable and minimizing reordering.
 */
export function calculateTreeLayout(
  graph: Graph,
  nodeHeights: ReadonlyMap<string, number>,
  horizontalGap = 180,
  verticalGap = 36,
  rootId?: string,
  nodeWidths: ReadonlyMap<string, number> = new Map(),
): Map<string, { x: number; y: number }> {
  // With no rootId, organize the complete Garden from its true root. When a
  // rootId is supplied, organize only that thought's descendants and keep
  // the selected thought anchored at its existing position.
  const root = rootId ? graph.nodes.get(rootId) : getRootThought(graph);
  const positions = new Map<string, { x: number; y: number }>();
  if (!root) return positions;
  // Whole-Garden organization always anchors the true root at (0, 0).
  // Subtree organization instead preserves the selected thought's position.
  const originX = rootId ? root.position.x : 0;
  const originY = rootId ? root.position.y : 0;

  const children = new Map<string, Thought[]>();
  for (const thought of graph.nodes.values()) {
    if (thought.parentId === null) continue;
    const siblings = children.get(thought.parentId) ?? [];
    siblings.push(thought);
    children.set(thought.parentId, siblings);
  }

  for (const siblings of children.values()) {
    siblings.sort(
      (a, b) =>
        a.position.y - b.position.y || a.position.x - b.position.x || a.id.localeCompare(b.id),
    );
  }

  const heights = new Map<string, number>();
  const subtreeHeights = new Map<string, number>();
  const depthWidths = new Map<number, number>();
  const measureWidths = (thought: Thought, depth: number): void => {
    depthWidths.set(
      depth,
      Math.max(depthWidths.get(depth) ?? 0, nodeWidths.get(thought.id) ?? 300),
    );
    for (const child of children.get(thought.id) ?? []) measureWidths(child, depth + 1);
  };
  measureWidths(root, 0);
  const depthOffsets = new Map<number, number>([[0, originX]]);
  const maxDepth = Math.max(0, ...depthWidths.keys());
  for (let depth = 1; depth <= maxDepth; depth++) {
    depthOffsets.set(
      depth,
      (depthOffsets.get(depth - 1) ?? originX) +
        (depthWidths.get(depth - 1) ?? 300) +
        horizontalGap,
    );
  }

  const measure = (thought: Thought): number => {
    const height = Math.max(120, nodeHeights.get(thought.id) ?? 180);
    heights.set(thought.id, height);
    const descendants = children.get(thought.id) ?? [];
    const childHeight =
      descendants.reduce((total, child) => total + measure(child), 0) +
      Math.max(0, descendants.length - 1) * verticalGap;
    const totalHeight = Math.max(height, childHeight);
    subtreeHeights.set(thought.id, totalHeight);
    return totalHeight;
  };

  measure(root);

  const place = (thought: Thought, depth: number, top: number): void => {
    const height = heights.get(thought.id) ?? 180;
    const subtreeHeight = subtreeHeights.get(thought.id) ?? height;
    positions.set(thought.id, {
      x: depthOffsets.get(depth) ?? originX + depth * (300 + horizontalGap),
      // The layout root stays anchored; descendants remain centered within
      // their allocated subtree bands.
      y: depth === 0 ? originY : top + (subtreeHeight - height) / 2,
    });

    const descendants = children.get(thought.id) ?? [];
    const childrenHeight =
      descendants.reduce((total, child) => total + (subtreeHeights.get(child.id) ?? 180), 0) +
      Math.max(0, descendants.length - 1) * verticalGap;
    // Center the complete child group on its parent node. The layout root
    // remains fixed at its origin, while its children may extend either way.
    const parentY = depth === 0 ? originY : top + (subtreeHeight - height) / 2;
    let childTop = parentY + (height - childrenHeight) / 2;
    for (const child of descendants) {
      const childHeight = subtreeHeights.get(child.id) ?? 180;
      place(child, depth + 1, childTop);
      childTop += childHeight + verticalGap;
    }
  };

  place(root, 0, 0);
  return positions;
}
