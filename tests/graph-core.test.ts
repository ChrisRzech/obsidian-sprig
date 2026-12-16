import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Graph } from '../src/graph/Graph';
import { buildCurvedRoutePath, routeAroundObstacles } from '../src/graph/EdgeRouting';
import { GraphHistory } from '../src/graph/GraphHistory';
import {
  calculateTreeLayout,
  calculateHybridGraphLayout,
  createCombinedThought,
  getParentIds,
  deleteAllChildren,
  deleteThought,
  deleteThoughts,
  getDescendants,
  reparentThought,
  validateGraph,
} from '../src/graph/GraphOperations';
import type { Thought } from '../src/graph/Thought';

function thought(id: string, parentId: string | null, x = 0, y = 0, content = id): Thought {
  return { id, parentId, position: { x, y }, content };
}

function createGraph(): Graph {
  const nodes = [
    thought('root', null),
    thought('child-a', 'root', 480, -100),
    thought('child-b', 'root', 480, 100),
    thought('grandchild', 'child-a', 960, -100),
  ];
  return { id: 'garden-1', nodes: new Map(nodes.map((node) => [node.id, node])) };
}

test('validateGraph accepts a valid rooted tree', () => {
  assert.deepEqual(validateGraph(createGraph()), []);
});

test('validateGraph reports missing parents and invalid positions', () => {
  const graph = createGraph();
  const child = graph.nodes.get('child-a')!;
  child.parentId = 'missing';
  child.position.x = Number.NaN;

  const errors = validateGraph(graph);
  assert.ok(errors.some((error) => error.includes('references missing parent')));
  assert.ok(errors.some((error) => error.includes('invalid position')));
});

test('validateGraph detects cycles', () => {
  const graph = createGraph();
  graph.nodes.get('root')!.parentId = 'child-a';

  assert.ok(validateGraph(graph).some((error) => error.includes('Cycle detected')));
});

test('getDescendants returns every descendant but not the parent', () => {
  const graph = createGraph();
  const descendants = getDescendants(graph, 'child-a').map((node) => node.id);

  assert.deepEqual(descendants.sort(), ['grandchild']);
  assert.equal(descendants.includes('child-a'), false);
});

test('deleteThought reconnects direct children and preserves their descendants', () => {
  const graph = createGraph();

  deleteThought(graph, graph.nodes.get('child-a')!);

  assert.equal(graph.nodes.has('child-a'), false);
  assert.equal(graph.nodes.get('grandchild')!.parentId, 'root');
  assert.equal(graph.nodes.has('grandchild'), true);
  assert.deepEqual(validateGraph(graph), []);
});

test('deleteThoughts removes selected nodes and reconnects surviving descendants', () => {
  const graph = createGraph();
  graph.nodes.set('great-grandchild', thought('great-grandchild', 'grandchild'));

  const deleted = deleteThoughts(graph, ['root', 'child-a', 'grandchild', 'missing']);

  assert.equal(deleted, 2);
  assert.equal(graph.nodes.has('root'), true);
  assert.equal(graph.nodes.has('child-a'), false);
  assert.equal(graph.nodes.has('grandchild'), false);
  assert.equal(graph.nodes.get('great-grandchild')!.parentId, 'root');
  assert.equal(graph.nodes.get('child-b')!.parentId, 'root');
  assert.deepEqual(validateGraph(graph), []);
});

test('deleteThoughts handles disjoint selections and leaves the root-only selection unchanged', () => {
  const graph = createGraph();

  assert.equal(deleteThoughts(graph, ['root']), 0);
  assert.equal(deleteThoughts(graph, ['child-a', 'child-b']), 2);
  assert.equal(graph.nodes.size, 2);
  assert.equal(graph.nodes.get('grandchild')!.parentId, 'root');
  assert.deepEqual(validateGraph(graph), []);
});

test('deleteAllChildren removes the complete descendant subtree', () => {
  const graph = createGraph();

  assert.equal(deleteAllChildren(graph, 'child-a'), 1);
  assert.equal(graph.nodes.has('child-a'), true);
  assert.equal(graph.nodes.has('grandchild'), false);
  assert.deepEqual(validateGraph(graph), []);
});

test('reparentThought changes the parent while preserving the subtree', () => {
  const graph = createGraph();
  const moved = graph.nodes.get('child-a')!;
  const originalPosition = { ...moved.position };
  const originalContent = moved.content;

  assert.equal(reparentThought(graph, 'child-a', 'child-b'), true);
  assert.equal(moved.parentId, 'child-b');
  assert.deepEqual(moved.position, originalPosition);
  assert.equal(moved.content, originalContent);
  assert.equal(graph.nodes.get('grandchild')!.parentId, 'child-a');
  assert.deepEqual(validateGraph(graph), []);
});

test('reparentThought rejects root moves, self-parenting, and cycles', () => {
  const graph = createGraph();

  assert.equal(reparentThought(graph, 'root', 'child-a'), false);
  assert.equal(reparentThought(graph, 'child-a', 'child-a'), false);
  assert.equal(reparentThought(graph, 'child-a', 'grandchild'), false);
  assert.equal(graph.nodes.get('child-a')!.parentId, 'root');
});

test('calculateTreeLayout keeps the root anchored and places descendants by depth', () => {
  const graph = createGraph();
  const positions = calculateTreeLayout(
    graph,
    new Map([
      ['root', 140],
      ['child-a', 120],
      ['child-b', 120],
      ['grandchild', 120],
    ]),
  );

  assert.deepEqual(positions.get('root'), { x: 0, y: 0 });
  assert.equal(positions.get('child-a')!.x, 480);
  assert.equal(positions.get('grandchild')!.x, 960);
  assert.equal(positions.size, graph.nodes.size);
});

test('GraphHistory restores thought outline colors through undo and redo', () => {
  const graph = createGraph();
  const history = new GraphHistory();
  const child = graph.nodes.get('child-a')!;

  child.outlineColor = 'teal';
  history.record(graph);
  child.outlineColor = 'rose';

  assert.equal(history.undo(graph), true);
  assert.equal(graph.nodes.get('child-a')!.outlineColor, 'teal');

  assert.equal(history.redo(graph), true);
  assert.equal(graph.nodes.get('child-a')!.outlineColor, 'rose');
});

test('one GraphHistory entry restores an entire multi-thought deletion', () => {
  const graph = createGraph();
  const history = new GraphHistory();

  history.record(graph);
  assert.equal(deleteThoughts(graph, ['child-a', 'child-b']), 2);
  assert.equal(graph.nodes.size, 2);

  assert.equal(history.undo(graph), true);
  assert.equal(graph.nodes.size, 4);
  assert.equal(graph.nodes.get('grandchild')!.parentId, 'child-a');

  assert.equal(history.redo(graph), true);
  assert.equal(graph.nodes.size, 2);
  assert.deepEqual(validateGraph(graph), []);
});

test('GraphHistory restores graph state through undo and redo', () => {
  const graph = createGraph();
  const history = new GraphHistory();

  history.record(graph);
  graph.nodes.get('child-a')!.content = 'updated content';
  graph.nodes.delete('child-b');

  assert.equal(history.canUndo, true);
  assert.equal(history.undo(graph), true);
  assert.equal(graph.nodes.get('child-a')!.content, 'child-a');
  assert.equal(graph.nodes.has('child-b'), true);
  assert.equal(history.canRedo, true);

  assert.equal(history.redo(graph), true);
  assert.equal(graph.nodes.get('child-a')!.content, 'updated content');
  assert.equal(graph.nodes.has('child-b'), false);
});

test('top-to-bottom tree layout places descendants below parents and siblings side by side', () => {
  const graph = createGraph();
  const positions = calculateTreeLayout(
    graph,
    new Map([
      ['root', 180],
      ['child-a', 140],
      ['child-b', 120],
      ['grandchild', 160],
    ]),
    180,
    36,
    undefined,
    'top-to-bottom',
  );

  assert.deepEqual(positions.get('root'), { x: 0, y: 0 });
  assert.equal(positions.get('child-a')!.y, 360);
  assert.equal(positions.get('child-b')!.y, 360);
  assert.notEqual(positions.get('child-a')!.x, positions.get('child-b')!.x);
  assert.equal(positions.get('grandchild')!.y, 680);
});

test('GraphHistory restores layout orientation through undo and redo', () => {
  const graph = createGraph();
  graph.layoutOrientation = 'left-to-right';
  const history = new GraphHistory();

  history.record(graph);
  graph.layoutOrientation = 'top-to-bottom';

  assert.equal(history.undo(graph), true);
  assert.equal(graph.layoutOrientation, 'left-to-right');
  assert.equal(history.redo(graph), true);
  assert.equal(graph.layoutOrientation, 'top-to-bottom');
});

test('createCombinedThought connects a new thought to every selected parent', () => {
  const graph = createGraph();
  const combined = createCombinedThought(graph, ['child-a', 'child-b', 'child-a']);
  assert.ok(combined);
  assert.equal(combined.parentId, 'child-a');
  assert.deepEqual(combined.additionalParentIds, ['child-b']);
  assert.deepEqual(getParentIds(combined), ['child-a', 'child-b']);
  assert.deepEqual(validateGraph(graph), []);
});

test('validateGraph detects cycles through additional parent connections', () => {
  const graph = createGraph();
  graph.nodes.get('grandchild')!.additionalParentIds = ['child-b'];
  graph.nodes.get('child-b')!.additionalParentIds = ['grandchild'];
  assert.ok(validateGraph(graph).some((error) => error.includes('Cycle detected')));
});

test('deleting a primary parent promotes a surviving additional parent', () => {
  const graph = createGraph();
  const combined = createCombinedThought(graph, ['child-a', 'child-b'])!;
  deleteThought(graph, graph.nodes.get('child-a')!);
  assert.equal(combined.parentId, 'child-b');
  assert.deepEqual(combined.additionalParentIds, []);
  assert.deepEqual(validateGraph(graph), []);
});

test('GraphHistory preserves additional parent relationships', () => {
  const graph = createGraph();
  const combined = createCombinedThought(graph, ['child-a', 'child-b'])!;
  const history = new GraphHistory();
  history.record(graph);
  combined.additionalParentIds = [];
  assert.equal(history.undo(graph), true);
  assert.deepEqual(graph.nodes.get(combined.id)?.additionalParentIds, ['child-b']);
});

test('hybrid layout preserves the existing tree layout when no thought has multiple parents', () => {
  const graph = createGraph();
  const heights = new Map([
    ['root', 140],
    ['child-a', 120],
    ['child-b', 120],
    ['grandchild', 120],
  ]);
  assert.deepEqual(calculateHybridGraphLayout(graph, heights), calculateTreeLayout(graph, heights));
});

test('hybrid layout places a multi-parent thought after all parents without overlapping other nodes', () => {
  const graph = createGraph();
  const combined = createCombinedThought(graph, ['child-a', 'child-b'])!;
  const heights = new Map([...graph.nodes.keys()].map((id) => [id, 140]));
  const positions = calculateHybridGraphLayout(graph, heights);
  const combinedPosition = positions.get(combined.id)!;
  const parentEnd = Math.max(...getParentIds(combined).map((id) => positions.get(id)!.x + 300));

  assert.ok(combinedPosition.x >= parentEnd + 180);
  for (const [id, position] of positions) {
    if (id === combined.id) continue;
    const otherHeight = heights.get(id) ?? 180;
    const overlaps =
      combinedPosition.x < position.x + 300 &&
      combinedPosition.x + 300 > position.x &&
      combinedPosition.y < position.y + otherHeight &&
      combinedPosition.y + 140 > position.y;
    assert.equal(overlaps, false, `combined thought overlaps ${id}`);
  }
});

test('hybrid layout translates a multi-parent thought and its primary descendants together', () => {
  const graph = createGraph();
  const combined = createCombinedThought(graph, ['child-a', 'child-b'])!;
  const descendant = thought(
    'combined-child',
    combined.id,
    combined.position.x + 480,
    combined.position.y,
  );
  graph.nodes.set(descendant.id, descendant);
  const heights = new Map([...graph.nodes.keys()].map((id) => [id, 140]));
  const positions = calculateHybridGraphLayout(graph, heights);

  assert.equal(positions.get(descendant.id)!.x - positions.get(combined.id)!.x, 480);
  assert.equal(positions.get(descendant.id)!.y - positions.get(combined.id)!.y, 0);
});

test('hybrid layout supports top-to-bottom Gardens with multiple parents', () => {
  const graph = createGraph();
  graph.layoutOrientation = 'top-to-bottom';
  const combined = createCombinedThought(graph, ['child-a', 'child-b'])!;
  const heights = new Map([...graph.nodes.keys()].map((id) => [id, 140]));
  const positions = calculateHybridGraphLayout(graph, heights);
  const parentEnd = Math.max(
    ...getParentIds(combined).map((id) => positions.get(id)!.y + (heights.get(id) ?? 180)),
  );

  assert.ok(positions.get(combined.id)!.y >= parentEnd + 180);
});

test('A* edge routing detours around padded thought-card obstacles', () => {
  const start = { x: 0, y: 60 };
  const end = { x: 240, y: 60 };
  const obstacle = { x: 90, y: 20, width: 60, height: 80 };
  const route = routeAroundObstacles(start, end, [obstacle]);

  assert.ok(route.length > 2, 'expected the route to detour around the obstacle');
  for (let index = 1; index < route.length; index++) {
    const from = route[index - 1];
    const to = route[index];
    const left = obstacle.x - 16;
    const right = obstacle.x + obstacle.width + 16;
    const top = obstacle.y - 16;
    const bottom = obstacle.y + obstacle.height + 16;
    if (from.y === to.y) {
      assert.ok(
        from.y <= top ||
          from.y >= bottom ||
          Math.max(Math.min(from.x, to.x), left) >= Math.min(Math.max(from.x, to.x), right),
        'horizontal segment intersects the padded obstacle',
      );
    } else {
      assert.ok(
        from.x <= left ||
          from.x >= right ||
          Math.max(Math.min(from.y, to.y), top) >= Math.min(Math.max(from.y, to.y), bottom),
        'vertical segment intersects the padded obstacle',
      );
    }
  }
});

test('A* edge routing supports vertical and reversed connections', () => {
  const route = routeAroundObstacles({ x: 100, y: 220 }, { x: 100, y: 0 }, [
    { x: 60, y: 70, width: 80, height: 80 },
  ]);

  assert.ok(route.length > 2);
  assert.deepEqual(route[0], { x: 100, y: 220 });
  assert.deepEqual(route[route.length - 1], { x: 100, y: 0 });
});

test('curved SVG routes use continuous cubic transitions into both endpoints', () => {
  const path = buildCurvedRoutePath([
    { x: 0, y: 0 },
    { x: 32, y: 0 },
    { x: 120, y: 0 },
    { x: 168, y: 0 },
    { x: 200, y: 0 },
  ]);

  assert.ok(path.startsWith('M 0 0'));
  assert.equal((path.match(/ C /g) ?? []).length, 2);
  assert.ok(path.endsWith('200 0'));
  assert.equal(path.includes('L 200 0'), false);
});


test('node connection lead-ins preserve straight center-edge attachment', () => {
  const start = { x: 300, y: 90 };
  const startLead = { x: 332, y: 90 };
  const endLead = { x: 468, y: 90 };
  const end = { x: 500, y: 90 };
  const middle = routeAroundObstacles(startLead, endLead, [
    { x: 380, y: 40, width: 40, height: 100 },
  ]);
  const route = [start, ...middle, end];

  assert.deepEqual(route[0], start);
  assert.deepEqual(route[1], startLead);
  assert.deepEqual(route[route.length - 2], endLead);
  assert.deepEqual(route[route.length - 1], end);
  assert.equal(route[0].y, route[1].y);
  assert.equal(route[route.length - 2].y, route[route.length - 1].y);
});
