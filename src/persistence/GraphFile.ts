import type { Graph } from '../graph/Graph';
import type { Thought } from '../graph/Thought';

const BEGIN = '<!-- {"sprig:thought:begin":';
const END = '<!-- {"sprig:thought:end":{}} -->';

export function serializeGraph(graph: Graph): string {
  const lines = ['---', 'sprig:', '  version: 1', `  id: "${graph.id}"`, '---', ''];
  for (const thought of graph.nodes.values()) {
    const metadata = { id: thought.id, parent: thought.parentId, position: thought.position };
    lines.push(`${BEGIN}${JSON.stringify(metadata)}} -->`, '', thought.content, '', END, '');
  }
  return lines.join('\n');
}

export function parseGraph(markdown: string): Graph {
  const idMatch = markdown.match(/^sprig:\s*\n(?:[ \t]+.*\n)*?[ \t]+id:\s*["']?([^"'\n]+)["']?/m);
  const graphId = idMatch?.[1]?.trim();
  if (!graphId) throw new Error('This file does not contain valid Sprig graph metadata.');
  const lines = markdown.split(/\r?\n/);
  const nodes = new Map<string, Thought>();
  let current: { id: string; parentId: string | null; position: {x:number;y:number}; contentLines: string[] } | null = null;
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence && line.startsWith(BEGIN)) {
      if (current) throw new Error('Nested thought blocks are not supported.');
      const payload = line.slice(BEGIN.length).replace(/\} -->\s*$/, '');
      const meta = JSON.parse(payload) as {id:string;parent:string|null;position:{x:number;y:number}};
      if (!meta.id || !meta.position || !Number.isFinite(meta.position.x) || !Number.isFinite(meta.position.y)) throw new Error('Invalid thought metadata.');
      current = { id: meta.id, parentId: meta.parent, position: meta.position, contentLines: [] };
      continue;
    }
    if (!inFence && line.trim() === END) {
      if (!current) throw new Error('Found a thought end marker without a beginning.');
      if (nodes.has(current.id)) throw new Error(`Duplicate thought ID: ${current.id}`);
      nodes.set(current.id, { id: current.id, parentId: current.parentId, position: current.position, content: current.contentLines.join('\n').replace(/^\n+|\n+$/g, '') });
      current = null; continue;
    }
    if (current) current.contentLines.push(line);
  }
  if (current) throw new Error('A thought block is missing its end marker.');
  return { id: graphId, nodes };
}

export function isSprigFile(content: string): boolean { return /^sprig:\s*$/m.test(content) && content.includes('sprig:thought:begin'); }
