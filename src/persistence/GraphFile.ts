import { getFrontMatterInfo, parseYaml, stringifyYaml } from 'obsidian';
import type { Graph } from '../graph/Graph';
import { isThoughtOutlineColor } from '../graph/Thought';
import type { Thought } from '../graph/Thought';

const BEGIN = '<!-- {"sprig:thought:begin":';
const END = '<!-- {"sprig:thought:end":{}} -->';
const GARDEN_FORMAT_VERSION = 1;

export type SprigFrontmatter = Record<string, unknown>;

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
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

/** Check the canonical Garden discriminator when frontmatter is not cached. */
export function isSprigGardenFile(content: string): boolean {
  return isSprigGardenFrontmatter(getGraphFrontmatter(content));
}

export function serializeGraph(graph: Graph, existingFrontmatter: SprigFrontmatter = {}): string {
  const existingSprig = asRecord(existingFrontmatter.sprig);
  const frontmatter: SprigFrontmatter = {
    ...existingFrontmatter,
    'sprig-plugin': 'garden',
    sprig: {
      ...existingSprig,
      version: GARDEN_FORMAT_VERSION,
      id: graph.id,
      orientation: graph.layoutOrientation ?? 'left-to-right',
    },
  };
  const yaml = stringifyYaml(frontmatter).trimEnd();
  const lines = ['---', yaml, '---', ''];

  for (const thought of graph.nodes.values()) {
    const metadata = {
      id: thought.id,
      parent: thought.parentId,
      additionalParents: thought.additionalParentIds,
      position: thought.position,
      outlineColor: thought.outlineColor,
    };
    lines.push(`${BEGIN}${JSON.stringify(metadata)}} -->`, '', thought.content, '', END, '');
  }
  return lines.join('\n');
}

export function parseGraph(markdown: string): Graph {
  const frontmatter = getGraphFrontmatter(markdown);
  if (!isSprigGardenFrontmatter(frontmatter)) {
    throw new Error('This file is not identified as a Sprig Garden.');
  }

  const sprig = asRecord(frontmatter.sprig);
  const graphId = typeof sprig.id === 'string' ? sprig.id.trim() : '';
  if (!graphId) throw new Error('This file does not contain valid Sprig Garden identity metadata.');

  const version = sprig.version;
  if (version !== GARDEN_FORMAT_VERSION) {
    throw new Error(
      `This Garden uses an unsupported Sprig data format version: ${String(version)}.`,
    );
  }

  const lines = markdown.split(/\r?\n/);
  const nodes = new Map<string, Thought>();
  let current: {
    id: string;
    parentId: string | null;
    position: { x: number; y: number };
    outlineColor?: unknown;
    additionalParentIds?: string[];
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
        outlineColor?: unknown;
        additionalParents?: unknown;
      };
      if (
        !meta.id ||
        !meta.position ||
        !Number.isFinite(meta.position.x) ||
        !Number.isFinite(meta.position.y)
      ) {
        throw new Error('Invalid thought metadata.');
      }
      current = {
        id: meta.id,
        parentId: meta.parent,
        position: meta.position,
        outlineColor: meta.outlineColor,
        additionalParentIds:
          Array.isArray(meta.additionalParents) &&
          meta.additionalParents.every((id) => typeof id === 'string')
            ? meta.additionalParents
            : undefined,
        contentLines: [],
      };
      continue;
    }
    if (!inFence && line.trim() === END) {
      if (!current) throw new Error('Found a thought end marker without a beginning.');
      if (nodes.has(current.id)) throw new Error(`Duplicate thought ID: ${current.id}`);
      nodes.set(current.id, {
        id: current.id,
        parentId: current.parentId,
        ...(current.additionalParentIds?.length
          ? { additionalParentIds: current.additionalParentIds }
          : {}),
        position: current.position,
        content: current.contentLines.join('\n').replace(/^\n+|\n+$/g, ''),
        ...(isThoughtOutlineColor(current.outlineColor)
          ? { outlineColor: current.outlineColor }
          : {}),
      });
      current = null;
      continue;
    }
    if (current) current.contentLines.push(line);
  }

  if (current) throw new Error('A thought block is missing its end marker.');
  const orientation = sprig.orientation === 'top-to-bottom' ? 'top-to-bottom' : 'left-to-right';
  return { id: graphId, nodes, layoutOrientation: orientation };
}

export function getNoteBody(markdown: string): string {
  const info = getFrontMatterInfo(markdown);
  return markdown.slice(info.contentStart).replace(/^\n+|\n+$/g, '');
}
