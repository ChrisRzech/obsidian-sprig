import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildGardenFrontmatter,
  isSprigGardenFrontmatter,
  parseGardenData,
  serializeThoughtBlocks,
} from '../src/persistence/GardenCodec';
import type { Graph } from '../src/graph/Graph';
import type { Thought } from '../src/graph/Thought';

function thought(
  id: string,
  parentId: string | null,
  content: string,
  x: number,
  y: number,
  outlineColor?: Thought['outlineColor'],
): Thought {
  return {
    id,
    parentId,
    content,
    position: { x, y },
    ...(outlineColor ? { outlineColor } : {}),
  };
}

function createGraph(): Graph {
  const nodes = [
    thought(
      'root',
      null,
      '# A root thought\n\nA paragraph with **Markdown** and a list:\n- first\n- second\n\n```ts\nconst marker = "<!-- {"sprig:thought:end":{}} -->";\n```',
      12.5,
      -8,
      'teal',
    ),
    thought('child', 'root', 'A child thought\nwith a second line.', 480, 24, 'rose'),
  ];
  return {
    id: 'garden-123',
    nodes: new Map(nodes.map((node) => [node.id, node])),
    layoutOrientation: 'top-to-bottom',
  };
}

function gardenMetadata(graph: Graph): Record<string, unknown> {
  return buildGardenFrontmatter(graph);
}

test('buildGardenFrontmatter preserves existing metadata and writes canonical fields', () => {
  const graph = createGraph();
  const metadata = buildGardenFrontmatter(graph, {
    title: 'Planning notes',
    tags: ['work', 'ideas'],
    custom: { owner: 'user' },
    sprig: { customField: 'preserve me', version: 99 },
  });
  const sprig = metadata.sprig as Record<string, unknown>;

  assert.equal(metadata['sprig-plugin'], 'garden');
  assert.equal(metadata.title, 'Planning notes');
  assert.deepEqual(metadata.tags, ['work', 'ideas']);
  assert.deepEqual(metadata.custom, { owner: 'user' });
  assert.equal(sprig.version, 1);
  assert.equal(sprig.id, graph.id);
  assert.equal(sprig.orientation, 'top-to-bottom');
  assert.equal(sprig.customField, 'preserve me');
});

test('serializeThoughtBlocks and parseGardenData preserve graph state', () => {
  const original = createGraph();
  const parsed = parseGardenData(serializeThoughtBlocks(original), gardenMetadata(original));

  assert.equal(parsed.id, original.id);
  assert.equal(parsed.layoutOrientation, original.layoutOrientation);
  assert.deepEqual([...parsed.nodes.entries()], [...original.nodes.entries()]);
});

test('parseGardenData ignores thought markers inside fenced code blocks', () => {
  const graph = createGraph();
  const parsed = parseGardenData(serializeThoughtBlocks(graph), gardenMetadata(graph));

  assert.equal(parsed.nodes.size, 2);
  assert.ok(parsed.nodes.get('root')!.content.includes('sprig:thought:end'));
});

test('parseGardenData defaults an omitted orientation to left-to-right', () => {
  const graph = createGraph();
  const metadata = buildGardenFrontmatter({
    ...graph,
    layoutOrientation: undefined,
  });
  const parsed = parseGardenData(serializeThoughtBlocks(graph), metadata);

  assert.equal(parsed.layoutOrientation, 'left-to-right');
});

test('Garden detection requires the canonical discriminator', () => {
  assert.equal(isSprigGardenFrontmatter(gardenMetadata(createGraph())), true);
  assert.equal(isSprigGardenFrontmatter({ title: 'ordinary note' }), false);
  assert.equal(isSprigGardenFrontmatter(null), false);
});

test('parseGardenData rejects files without the Garden discriminator', () => {
  assert.throws(
    () => parseGardenData('', { sprig: { version: 1, id: 'garden' } }),
    /not identified as a Sprig Garden/,
  );
});

test('parseGardenData rejects missing and unsupported format versions', () => {
  const graph = createGraph();
  for (const version of [undefined, 0, 2, '1']) {
    const metadata = {
      'sprig-plugin': 'garden',
      sprig: { id: graph.id, ...(version === undefined ? {} : { version }) },
    };
    assert.throws(() => parseGardenData('', metadata), /unsupported Sprig data format version/);
  }
});

test('parseGardenData rejects missing Garden identity metadata', () => {
  const metadata = { 'sprig-plugin': 'garden', sprig: { version: 1 } };
  assert.throws(() => parseGardenData('', metadata), /valid Sprig Garden identity metadata/);
});

test('parseGardenData rejects duplicate thought IDs', () => {
  const graph = createGraph();
  const markdown = serializeThoughtBlocks(graph).replace(/"id":"child"/, '"id":"root"');

  assert.throws(
    () => parseGardenData(markdown, gardenMetadata(graph)),
    /Duplicate thought ID: root/,
  );
});

test('parseGardenData rejects an end marker without a beginning', () => {
  const graph = createGraph();
  const markdown = serializeThoughtBlocks(graph).replace(
    '\n\n<!-- {"sprig:thought:end":{}} -->',
    '\n\n<!-- {"sprig:thought:end":{}} -->\n<!-- {"sprig:thought:end":{}} -->',
  );

  assert.throws(
    () => parseGardenData(markdown, gardenMetadata(graph)),
    /end marker without a beginning/,
  );
});

test('parseGardenData rejects a thought block with no end marker', () => {
  const graph = createGraph();
  const markdown = serializeThoughtBlocks(graph);
  const endMarker = '\n\n<!-- {"sprig:thought:end":{}} -->\n';
  const endMarkerIndex = markdown.lastIndexOf(endMarker);
  const malformed =
    markdown.slice(0, endMarkerIndex) + '\n\n<!-- {"sprig:thought:unfinished":{}} -->\n';

  assert.throws(() => parseGardenData(malformed, gardenMetadata(graph)), /missing its end marker/);
});

test('parseGardenData rejects malformed thought metadata', () => {
  const graph = createGraph();
  const markdown = serializeThoughtBlocks(graph).replace(
    '"position":{"x":12.5,"y":-8}',
    '"position":{"x":"invalid","y":-8}',
  );

  assert.throws(() => parseGardenData(markdown, gardenMetadata(graph)), /Invalid thought metadata/);
});
