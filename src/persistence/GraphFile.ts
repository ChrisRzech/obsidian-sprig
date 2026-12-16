import { getFrontMatterInfo, parseYaml, stringifyYaml } from 'obsidian';
import type { Graph } from '../graph/Graph';
import {
  buildGardenFrontmatter,
  isSprigGardenFrontmatter,
  parseGardenData,
  serializeThoughtBlocks,
} from './GardenCodec';

export type { SprigFrontmatter } from './GardenCodec';
export { isSprigGardenFrontmatter };

export function getGraphFrontmatter(markdown: string): Record<string, unknown> {
  const info = getFrontMatterInfo(markdown);
  if (!info.exists) return {};
  try {
    const parsed: unknown = parseYaml(info.frontmatter);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    throw new Error('The note contains invalid YAML frontmatter.');
  }
}

/** Check the canonical Garden discriminator when frontmatter is not cached. */
export function isSprigGardenFile(content: string): boolean {
  return isSprigGardenFrontmatter(getGraphFrontmatter(content));
}

export function serializeGraph(
  graph: Graph,
  existingFrontmatter: Record<string, unknown> = {},
): string {
  const yaml = stringifyYaml(buildGardenFrontmatter(graph, existingFrontmatter)).trimEnd();
  return ['---', yaml, '---', '', serializeThoughtBlocks(graph)].join('\\n');
}

export function parseGraph(markdown: string): Graph {
  return parseGardenData(markdown, getGraphFrontmatter(markdown));
}

export function getNoteBody(markdown: string): string {
  const info = getFrontMatterInfo(markdown);
  return markdown.slice(info.contentStart).replace(/^\\n+|\\n+$/g, '');
}
