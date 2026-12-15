import type { Graph, LayoutOrientation } from './Graph';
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
  const siblingOffset =
    siblings.length === 0
      ? 0
      : (siblings.length % 2 ? 1 : -1) * Math.ceil(siblings.length / 2) * 190;
  const verticalSiblingOffset =
    siblings.length === 0
      ? 0
      : (siblings.length % 2 ? 1 : -1) * Math.ceil(siblings.length / 2) * 336;
  const child: Thought = {
    id,
    parentId: parent.id,
    position:
      graph.layoutOrientation === 'top-to-bottom'
        ? { x: parent.position.x + verticalSiblingOffset, y: parent.position.y + 240 }
        : { x: parent.position.x + 420, y: parent.position.y + siblingOffset },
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
 * Calculate a deterministic tree layout in either orientation.
 * Rendered node heights allow both layouts to account for variable Markdown content.
 */
export function calculateTreeLayout(
  graph: Graph,
  nodeHeights: ReadonlyMap<string, number>,
  horizontalGap = 180,
  verticalGap = 36,
  rootId?: string,
  orientation: LayoutOrientation = graph.layoutOrientation ?? 'left-to-right',
): Map<string, { x: number; y: number }> {
  const root = rootId ? graph.nodes.get(rootId) : getRootThought(graph);
  const positions = new Map<string, { x: number; y: number }>();
  if (!root) return positions;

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
    siblings.sort((a, b) => {
      const primaryDifference =
        orientation === 'left-to-right'
          ? a.position.y - b.position.y
          : a.position.x - b.position.x;
      return (
        primaryDifference ||
        a.position.x - b.position.x ||
        a.position.y - b.position.y ||
        a.id.localeCompare(b.id)
      );
    });
  }

  const heights = new Map<string, number>();
  const subtreeSizes = new Map<string, number>();
  const measure = (thought: Thought): number => {
    const height = Math.max(120, nodeHeights.get(thought.id) ?? 180);
    heights.set(thought.id, height);
    const descendants = children.get(thought.id) ?? [];
    const childrenSize =
      descendants.reduce((total, child) => total + measure(child), 0) +
      Math.max(0, descendants.length - 1) * verticalGap;
    const ownSize = orientation === 'left-to-right' ? height : 300;
    const subtreeSize = Math.max(ownSize, childrenSize);
    subtreeSizes.set(thought.id, subtreeSize);
    return subtreeSize;
  };
  measure(root);

  const place = (thought: Thought, depth: number, bandStart: number): void => {
    const height = heights.get(thought.id) ?? 180;
    const subtreeSize = subtreeSizes.get(thought.id) ?? height;
    const descendants = children.get(thought.id) ?? [];

    if (orientation === 'left-to-right') {
      const y = depth === 0 ? originY : bandStart + (subtreeSize - height) / 2;
      positions.set(thought.id, { x: originX + depth * (300 + horizontalGap), y });
      const childrenSize =
        descendants.reduce((total, child) => total + (subtreeSizes.get(child.id) ?? 180), 0) +
        Math.max(0, descendants.length - 1) * verticalGap;
      let childStart = y + (height - childrenSize) / 2;
      for (const child of descendants) {
        const childSize = subtreeSizes.get(child.id) ?? 180;
        place(child, depth + 1, childStart);
        childStart += childSize + verticalGap;
      }
      return;
    }

    const x = depth === 0 ? originX : bandStart + (subtreeSize - 300) / 2;
    const parent = thought.parentId ? positions.get(thought.parentId) : undefined;
    const parentHeight = thought.parentId ? (heights.get(thought.parentId) ?? 180) : 0;
    const parentBottom = parent ? parent.y + parentHeight : originY;
    const y = depth === 0 ? originY : parentBottom + horizontalGap;
    positions.set(thought.id, { x, y });

    const childrenSize =
      descendants.reduce((total, child) => total + (subtreeSizes.get(child.id) ?? 300), 0) +
      Math.max(0, descendants.length - 1) * verticalGap;
    let childStart = x + (300 - childrenSize) / 2;
    for (const child of descendants) {
      const childSize = subtreeSizes.get(child.id) ?? 300;
      place(child, depth + 1, childStart);
      childStart += childSize + verticalGap;
    }
  };

  place(root, 0, 0);
  return positions;
}
