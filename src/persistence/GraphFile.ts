import { getFrontMatterInfo, parseYaml, stringifyYaml } from 'obsidian';
import type { Graph } from '../graph/Graph';
import type { Thought } from '../graph/Thought';

const BEGIN = '<!-- {"sprig:thought:begin":';
const END = '<!-- {"sprig:thought:end":{}} -->';

export type SprigFrontmatter = Record<string, unknown>;

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function getGraphFrontmatter(markdown: string): SprigFrontmatter {
  const info = getFrontMatterInfo(markdown);
  if (!info.exists) return {};
  try {
    return asRecord(parseYaml(info.frontmatter));
  } catch {
    throw new Error('The note contains invalid YAML frontmatter.');
  }
}

/**
 * Canonical file discriminator for all newly written Garden files.
 * The schema version is deliberately separate, under the sprig namespace.
 */
export function isSprigGardenFrontmatter(frontmatter: unknown): boolean {
  return asRecord(frontmatter)['sprig-plugin'] === 'garden';
}

/**
 * Metadata signature used by pre-discriminator Garden files.
 * This is only a candidate check; the content must also contain thought blocks.
 */
export function hasLegacySprigMetadata(frontmatter: unknown): boolean {
  const sprig = asRecord(asRecord(frontmatter).sprig);
  return typeof sprig.id === 'string' && sprig.id.trim().length > 0;
}

export function serializeGraph(graph: Graph, existingFrontmatter: SprigFrontmatter = {}): string {
  const existingSprig = asRecord(existingFrontmatter.sprig);
  const frontmatter: SprigFrontmatter = {
    ...existingFrontmatter,
    'sprig-plugin': 'garden',
    sprig: { ...existingSprig, version: 1, id: graph.id }
  };
  const yaml = stringifyYaml(frontmatter).trimEnd();
  const lines = ['---', yaml, '---', ''];

  for (const thought of graph.nodes.values()) {
    const metadata = { id: thought.id, parent: thought.parentId, position: thought.position };
    lines.push(`${BEGIN}${JSON.stringify(metadata)}} -->`, '', thought.content, '', END, '');
  }
  return lines.join('\n');
}

export function parseGraph(markdown: string): Graph {
  const frontmatter = getGraphFrontmatter(markdown);
  const sprig = asRecord(frontmatter.sprig);
  const graphId = typeof sprig.id === 'string' ? sprig.id.trim() : '';
  if (!graphId) throw new Error('This file does not contain valid Sprig graph metadata.');

  const version = sprig.version;
  if (version !== undefined && version !== 1) {
    throw new Error(`This Garden uses an unsupported Sprig data format version: ${String(version)}.`);
  }

  const lines = markdown.split(/\r?\n/);
  const nodes = new Map<string, Thought>();
  let current: {
    id: string;
    parentId: string | null;
    position: { x: number; y: number };
    contentLines: string[];
  } | null = null;
  let inFence = false;

  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence && line.startsWith(BEGIN)) {
      if (current) throw new Error('Nested thought blocks are not supported.');
      const payload = line.slice(BEGIN.length).replace(/\} -->\s*$/, '');
      const meta = JSON.parse(payload) as {
        id: string;
        parent: string | null;
        position: { x: number; y: number };
      };
      if (!meta.id || !meta.position || !Number.isFinite(meta.position.x) || !Number.isFinite(meta.position.y)) {
        throw new Error('Invalid thought metadata.');
      }
      current = {
        id: meta.id,
        parentId: meta.parent,
        position: meta.position,
        contentLines: []
      };
      continue;
    }
    if (!inFence && line.trim() === END) {
      if (!current) throw new Error('Found a thought end marker without a beginning.');
      if (nodes.has(current.id)) throw new Error(`Duplicate thought ID: ${current.id}`);
      nodes.set(current.id, {
        id: current.id,
        parentId: current.parentId,
        position: current.position,
        content: current.contentLines.join('\n').replace(/^\n+|\n+$/g, '')
      });
      current = null;
      continue;
    }
    if (current) current.contentLines.push(line);
  }

  if (current) throw new Error('A thought block is missing its end marker.');
  return { id: graphId, nodes };
}

/**
 * Recognize canonical Gardens and pre-discriminator files that have the
 * historical Sprig metadata plus at least one thought-block marker.
 */
export function isSprigFile(content: string): boolean {
  const frontmatter = getGraphFrontmatter(content);
  if (isSprigGardenFrontmatter(frontmatter)) return true;
  return hasLegacySprigMetadata(frontmatter) &&
    content.includes(BEGIN) && content.includes(END);
}

export function getNoteBody(markdown: string): string {
  const info = getFrontMatterInfo(markdown);
  return markdown.slice(info.contentStart).replace(/^\n+|\n+$/g, '');
}
