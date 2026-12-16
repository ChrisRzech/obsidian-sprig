import type { Graph, LayoutOrientation } from './Graph';
import type { Thought } from './Thought';

export function getRootThought(graph: Graph): Thought | undefined {
  return [...graph.nodes.values()].find((t) => t.parentId === null);
}

export function getChildren(graph: Graph, parentId: string): Thought[] {
  return [...graph.nodes.values()].filter((t) => t.parentId === parentId);
}

export function getParentIds(thought: Thought): string[] {
  return thought.parentId === null
    ? []
    : [
        thought.parentId,
        ...(thought.additionalParentIds ?? []).filter((id) => id !== thought.parentId),
      ];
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
    for (const parentId of getParentIds(t)) {
      if (!graph.nodes.has(parentId)) {
        errors.push(`Thought ${t.id} references missing parent ${parentId}.`);
      }
      if (parentId === t.id) {
        errors.push(`Thought ${t.id} cannot be its own parent.`);
      }
    }
    if (
      t.additionalParentIds &&
      new Set(t.additionalParentIds).size !== t.additionalParentIds.length
    ) {
      errors.push(`Thought ${t.id} contains duplicate parent references.`);
    }
    if (!Number.isFinite(t.position.x) || !Number.isFinite(t.position.y))
      errors.push(`Thought ${t.id} has an invalid position.`);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (thought: Thought): void => {
    if (visiting.has(thought.id)) {
      errors.push(`Cycle detected involving thought ${thought.id}.`);
      return;
    }
    if (visited.has(thought.id)) return;
    visiting.add(thought.id);
    for (const parentId of getParentIds(thought)) {
      const parent = graph.nodes.get(parentId);
      if (parent) visit(parent);
    }
    visiting.delete(thought.id);
    visited.add(thought.id);
  };
  for (const thought of graph.nodes.values()) visit(thought);
  return [...new Set(errors)];
}

export function createChild(graph: Graph, parent: Thought): Thought {
  const siblings = getChildren(graph, parent.id);
  const id = crypto.randomUUID();
  const getOffset = (spacing: number): number =>
    siblings.length === 0
      ? 0
      : (siblings.length % 2 ? 1 : -1) * Math.ceil(siblings.length / 2) * spacing;
  const child: Thought = {
    id,
    parentId: parent.id,
    position:
      graph.layoutOrientation === 'top-to-bottom'
        ? { x: parent.position.x + getOffset(336), y: parent.position.y + 240 }
        : { x: parent.position.x + 420, y: parent.position.y + getOffset(190) },
    content: '',
  };
  graph.nodes.set(id, child);
  return child;
}

export function createCombinedThought(graph: Graph, parentIds: string[]): Thought | undefined {
  const uniqueIds = [...new Set(parentIds)].filter((id) => graph.nodes.has(id));
  if (uniqueIds.length < 2) return undefined;
  const parents = uniqueIds.map((id) => graph.nodes.get(id)!);
  const primary = parents[0];
  const averageY = parents.reduce((sum, parent) => sum + parent.position.y, 0) / parents.length;
  const thought: Thought = {
    id: crypto.randomUUID(),
    parentId: primary.id,
    additionalParentIds: uniqueIds.slice(1),
    position:
      graph.layoutOrientation === 'top-to-bottom'
        ? {
            x: parents.reduce((sum, parent) => sum + parent.position.x, 0) / parents.length,
            y: Math.max(...parents.map((parent) => parent.position.y)) + 240,
          }
        : { x: Math.max(...parents.map((parent) => parent.position.x)) + 420, y: averageY },
    content: '',
  };
  graph.nodes.set(thought.id, thought);
  return thought;
}

export function deleteThought(graph: Graph, thought: Thought): void {
  for (const child of graph.nodes.values()) {
    if (child.id === thought.id) continue;
    if (child.parentId === thought.id) {
      const replacement = (child.additionalParentIds ?? []).find((id) => id !== thought.id);
      child.parentId = replacement ?? thought.parentId;
      child.additionalParentIds = (child.additionalParentIds ?? []).filter(
        (id) => id !== thought.id && id !== child.parentId,
      );
    } else if (child.additionalParentIds?.includes(thought.id)) {
      child.additionalParentIds = child.additionalParentIds.filter((id) => id !== thought.id);
    }
  }
  graph.nodes.delete(thought.id);
}

/**
 * Delete a selection of thoughts as one graph operation. The root is never
 * deleted. Any surviving thought whose parent is deleted is reconnected to
 * its nearest surviving ancestor, preserving the rooted-tree structure.
 */
export function deleteThoughts(graph: Graph, thoughtIds: Iterable<string>): number {
  const idsToDelete = new Set(
    [...thoughtIds].filter((id) => {
      const thought = graph.nodes.get(id);
      return thought !== undefined && thought.parentId !== null;
    }),
  );
  if (idsToDelete.size === 0) return 0;

  for (const thought of graph.nodes.values()) {
    if (idsToDelete.has(thought.id)) continue;
    const additional = (thought.additionalParentIds ?? []).filter((id) => !idsToDelete.has(id));
    let parentId = thought.parentId;
    while (parentId !== null && idsToDelete.has(parentId)) {
      parentId = graph.nodes.get(parentId)?.parentId ?? null;
    }
    if (parentId === null && additional.length) parentId = additional.shift()!;
    thought.parentId = parentId;
    thought.additionalParentIds = additional.filter((id) => id !== parentId);
    if (!thought.additionalParentIds.length) delete thought.additionalParentIds;
  }

  for (const id of idsToDelete) graph.nodes.delete(id);
  return idsToDelete.size;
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
  orientation: LayoutOrientation = graph.layoutOrientation ?? 'left-to-right',
): Map<string, { x: number; y: number }> {
  if (orientation === 'top-to-bottom') {
    return calculateTopToBottomTreeLayout(graph, nodeHeights, horizontalGap, verticalGap, rootId);
  }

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
      x: originX + depth * (300 + horizontalGap),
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

// prettier-ignore
/**
 * Calculate a hybrid layout that preserves the existing tree arrangement for
 * ordinary branches, while repositioning multi-parent subtrees relative to all
 * of their parents. Only the affected primary subtree is translated.
 */
export function calculateHybridGraphLayout(
  graph: Graph,
  nodeHeights: ReadonlyMap<string, number>,
  horizontalGap = 180,
  verticalGap = 36,
  rootId?: string,
  orientation: LayoutOrientation = graph.layoutOrientation ?? 'left-to-right',
): Map<string, { x: number; y: number }> {
  const positions = calculateTreeLayout(
    graph,
    nodeHeights,
    horizontalGap,
    verticalGap,
    rootId,
    orientation,
  );
  if (positions.size === 0) return positions;

  const getHeight = (id: string): number => Math.max(120, nodeHeights.get(id) ?? 180);
  const getPosition = (id: string): { x: number; y: number } | undefined =>
    positions.get(id) ?? graph.nodes.get(id)?.position;
  const depthOf = (thought: Thought): number => {
    let depth = 0;
    let current: Thought | undefined = thought;
    const visited = new Set<string>();
    while (current?.parentId && !visited.has(current.id)) {
      visited.add(current.id);
      current = graph.nodes.get(current.parentId);
      depth++;
    }
    return depth;
  };

  const sharedThoughts = [...graph.nodes.values()]
    .filter((thought) => positions.has(thought.id) && getParentIds(thought).length > 1)
    .sort((a, b) => depthOf(a) - depthOf(b) || a.id.localeCompare(b.id));

  const nodeIds = [...graph.nodes.keys()];
  const clearance = 36;
  const step = Math.max(48, verticalGap + 12);

  for (const thought of sharedThoughts) {
    const parentIds = getParentIds(thought);
    const parents = parentIds
      .map((id) => {
        const position = getPosition(id);
        return position ? { id, position, height: getHeight(id) } : undefined;
      })
      .filter(
        (parent): parent is { id: string; position: { x: number; y: number }; height: number } =>
          parent !== undefined,
      );
    if (parents.length !== parentIds.length) continue;

    const current = positions.get(thought.id)!;
    const thoughtHeight = getHeight(thought.id);
    const desired =
      orientation === 'top-to-bottom'
        ? {
            x:
              parents.reduce((sum, parent) => sum + parent.position.x + 150, 0) /
                parents.length -
              150,
            y:
              Math.max(...parents.map((parent) => parent.position.y + parent.height)) +
              horizontalGap,
          }
        : {
            x: Math.max(...parents.map((parent) => parent.position.x + 300)) + horizontalGap,
            y:
              parents.reduce(
                (sum, parent) => sum + parent.position.y + parent.height / 2,
                0,
              ) /
                parents.length -
              thoughtHeight / 2,
          };

    const subtreeIds = new Set([
      thought.id,
      ...getDescendants(graph, thought.id)
        .filter((descendant) => positions.has(descendant.id))
        .map((descendant) => descendant.id),
    ]);
    const subtree = [...subtreeIds].map((id) => ({
      id,
      position: positions.get(id)!,
      height: getHeight(id),
    }));
    const mainDelta =
      orientation === 'top-to-bottom' ? desired.y - current.y : desired.x - current.x;
    const desiredCross = orientation === 'top-to-bottom' ? desired.x : desired.y;

    const countCollisions = (crossDelta: number): number => {
      let collisions = 0;
      for (const item of subtree) {
        const moved =
          orientation === 'top-to-bottom'
            ? { x: item.position.x + crossDelta, y: item.position.y + mainDelta }
            : { x: item.position.x + mainDelta, y: item.position.y + crossDelta };
        for (const otherId of nodeIds) {
          if (subtreeIds.has(otherId)) continue;
          const other = getPosition(otherId);
          if (!other) continue;
          const otherHeight = getHeight(otherId);
          const overlaps =
            moved.x < other.x + 300 + clearance &&
            moved.x + 300 + clearance > other.x &&
            moved.y < other.y + otherHeight + clearance &&
            moved.y + item.height + clearance > other.y;
          if (overlaps) collisions++;
        }
      }
      return collisions;
    };

    const currentCross = orientation === 'top-to-bottom' ? current.x : current.y;
    let bestCross = desiredCross - currentCross;
    let bestCollisions = Number.POSITIVE_INFINITY;
    for (let offsetIndex = 0; offsetIndex <= 80; offsetIndex++) {
      const offsets = offsetIndex === 0 ? [0] : [offsetIndex * step, -offsetIndex * step];
      let foundClear = false;
      for (const offset of offsets) {
        const crossDelta = desiredCross - currentCross + offset;
        const collisions = countCollisions(crossDelta);
        if (collisions < bestCollisions) {
          bestCollisions = collisions;
          bestCross = crossDelta;
        }
        if (collisions === 0) {
          bestCross = crossDelta;
          foundClear = true;
          break;
        }
      }
      if (foundClear) break;
    }

    const deltaX = orientation === 'top-to-bottom' ? bestCross : mainDelta;
    const deltaY = orientation === 'top-to-bottom' ? mainDelta : bestCross;
    for (const item of subtree) {
      positions.set(item.id, {
        x: item.position.x + deltaX,
        y: item.position.y + deltaY,
      });
    }
  }

  return positions;
}

/**
 * Calculate a deterministic top-to-bottom tree layout.
 *
 * Each subtree receives a horizontal band wide enough for its descendants.
 * The selected root stays anchored, and child branches are centered beneath it.
 */
function calculateTopToBottomTreeLayout(
  graph: Graph,
  nodeHeights: ReadonlyMap<string, number>,
  horizontalGap: number,
  verticalGap: number,
  rootId?: string,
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
    siblings.sort(
      (a, b) =>
        a.position.x - b.position.x || a.position.y - b.position.y || a.id.localeCompare(b.id),
    );
  }

  const heights = new Map<string, number>();
  const subtreeWidths = new Map<string, number>();
  const measure = (thought: Thought): number => {
    const height = Math.max(120, nodeHeights.get(thought.id) ?? 180);
    heights.set(thought.id, height);
    const descendants = children.get(thought.id) ?? [];
    const childrenWidth =
      descendants.reduce((total, child) => total + measure(child), 0) +
      Math.max(0, descendants.length - 1) * verticalGap;
    const subtreeWidth = Math.max(300, childrenWidth);
    subtreeWidths.set(thought.id, subtreeWidth);
    return subtreeWidth;
  };
  measure(root);

  const place = (thought: Thought, depth: number, bandStart: number): void => {
    const subtreeWidth = subtreeWidths.get(thought.id) ?? 300;
    const x = depth === 0 ? originX : bandStart + (subtreeWidth - 300) / 2;
    const parent = thought.parentId ? positions.get(thought.parentId) : undefined;
    const parentHeight = thought.parentId ? (heights.get(thought.parentId) ?? 180) : 0;
    const y = depth === 0 ? originY : (parent?.y ?? originY) + parentHeight + horizontalGap;
    positions.set(thought.id, { x, y });

    const descendants = children.get(thought.id) ?? [];
    const childrenWidth =
      descendants.reduce((total, child) => total + (subtreeWidths.get(child.id) ?? 300), 0) +
      Math.max(0, descendants.length - 1) * verticalGap;
    let childStart = x + (300 - childrenWidth) / 2;
    for (const child of descendants) {
      const childWidth = subtreeWidths.get(child.id) ?? 300;
      place(child, depth + 1, childStart);
      childStart += childWidth + verticalGap;
    }
  };

  place(root, 0, 0);
  return positions;
}
