import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

// Obsidian's runtime APIs are unavailable in Node. These focused test doubles
// provide JSON, which is a valid YAML subset, for the frontmatter boundary.
// The tests exercise Sprig's actual Garden serialization and parsing logic.
mock.module('obsidian', {
  namedExports: {
    getFrontMatterInfo(markdown: string) {
      const match = markdown.match(
        /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/,
      );
      return match
        ? {
            exists: true,
            frontmatter: match[1],
            contentStart: match[0].length,
          }
        : { exists: false, frontmatter: '', contentStart: 0 };
    },
    parseYaml(source: string) {
      return JSON.parse(source);
    },
    stringifyYaml(value: unknown) {
      return JSON.stringify(value, null, 2);
    },
  },
});

const {
  getNoteBody,
  isSprigGardenFile,
  parseGraph,
  serializeGraph,
} = await import('../src/persistence/GraphFile');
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
      '# A root thought\n\nA paragraph with **Markdown** and a list:\n- first\n- second\n\n```ts\nconst marker = "<!-- {\"sprig:thought:end\":{}} -->";\n```',
      12.5,
      -8,
      'teal',
    ),
    thought(
      'child',
      'root',
      'A child thought\nwith a second line.',
      480,
      24,
      'rose',
    ),
  ];
  return {
    id: 'garden-123',
    nodes: new Map(nodes.map((node) => [node.id, node])),
    layoutOrientation: 'top-to-bottom',
  };
}

function frontmatter(markdown: string): Record<string, unknown> {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(match, 'serialized Garden should contain frontmatter');
  return JSON.parse(match[1]) as Record<string, unknown>;
}

test(
  'serializeGraph writes canonical Garden metadata and preserves existing frontmatter',
  () => {
  const graph = createGraph();
  const markdown = serializeGraph(graph, {
    title: 'Planning notes',
    tags: ['work', 'ideas'],
    custom: { owner: 'user' },
    sprig: { customField: 'preserve me', version: 99 },
  });
  const metadata = frontmatter(markdown);
  const sprig = metadata.sprig as Record<string, unknown>;

  assert.equal(metadata['sprig-plugin'], 'garden');
  assert.equal(metadata.title, 'Planning notes');
  assert.deepEqual(metadata.tags, ['work', 'ideas']);
  assert.deepEqual(metadata.custom, { owner: 'user' });
  assert.equal(sprig.version, 1);
  assert.equal(sprig.id, graph.id);
  assert.equal(sprig.orientation, 'top-to-bottom');
  assert.equal(sprig.customField, 'preserve me');
  },
);

test(
  'serializeGraph and parseGraph round-trip graph structure and Markdown content',
  () => {
  const original = createGraph();
  const parsed = parseGraph(serializeGraph(original));

  assert.equal(parsed.id, original.id);
  assert.equal(parsed.layoutOrientation, original.layoutOrientation);
  assert.deepEqual(
    [...parsed.nodes.entries()],
    [...original.nodes.entries()],
  );
});

test('parseGraph ignores thought markers inside fenced code blocks', () => {
  const graph = createGraph();
  const parsed = parseGraph(serializeGraph(graph));

  assert.equal(parsed.nodes.size, 2);
  assert.ok(parsed.nodes.get('root')!.content.includes('sprig:thought:end'));
});

test('parseGraph defaults an omitted orientation to left-to-right', () => {
  const markdown = serializeGraph({
    ...createGraph(),
    layoutOrientation: undefined,
  });
  const parsed = parseGraph(markdown);

  assert.equal(parsed.layoutOrientation, 'left-to-right');
});

test('Garden detection requires the canonical discriminator', () => {
  assert.equal(isSprigGardenFile(serializeGraph(createGraph())), true);
  assert.equal(
    isSprigGardenFile('---\n{"title":"ordinary note"}\n---\nBody'),
    false,
  );
  assert.equal(isSprigGardenFile('Ordinary note'), false);
});

test('parseGraph rejects files without the Garden discriminator', () => {
  assert.throws(
    () =>
      parseGraph('---\n{"sprig":{"version":1,"id":"garden"}}\n---\n'),
    /not identified as a Sprig Garden/,
  );
});

test('parseGraph rejects missing and unsupported format versions', () => {
  const base = createGraph();
  for (const version of [undefined, 0, 2, '1']) {
    const metadata = {
      'sprig-plugin': 'garden',
      sprig: {
        id: base.id,
        ...(version === undefined ? {} : { version }),
      },
    };
    const markdown = `---\n${JSON.stringify(metadata)}\n---\n`;
    assert.throws(
      () => parseGraph(markdown),
      /unsupported Sprig data format version/,
    );
  }
});

test('parseGraph rejects missing Garden identity metadata', () => {
  const markdown =
    '---\n{"sprig-plugin":"garden","sprig":{"version":1}}\n---\n';
  assert.throws(
    () => parseGraph(markdown),
    /valid Sprig Garden identity metadata/,
  );
});

test('parseGraph rejects duplicate thought IDs', () => {
  const markdown = serializeGraph(createGraph()).replace(
    /"id":"child"/,
    '"id":"root"',
  );
  assert.throws(
    () => parseGraph(markdown),
    /Duplicate thought ID: root/,
  );
});

test('parseGraph rejects an end marker without a beginning', () => {
  const markdown = serializeGraph(createGraph()).replace(
    '<!-- {"sprig:thought:end":{}} -->',
    '<!-- {"sprig:thought:end":{}} -->\n<!-- {"sprig:thought:end":{}} -->',
  );
  assert.throws(
    () => parseGraph(markdown),
    /end marker without a beginning/,
  );
});

test('parseGraph rejects a thought block with no end marker', () => {
  const markdown = serializeGraph(createGraph()).replace(
    '<!-- {"sprig:thought:end":{}} -->',
    '<!-- {"sprig:thought:unfinished":{}} -->',
  );
  assert.throws(
    () => parseGraph(markdown),
    /missing its end marker/,
  );
});

test('getNoteBody removes frontmatter and surrounding blank lines', () => {
  const body = getNoteBody('---\n{"title":"Example"}\n---\n\nBody text\n\n');

  assert.equal(body, 'Body text');
});
