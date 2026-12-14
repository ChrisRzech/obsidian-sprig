import type { Thought } from './Thought';
export interface Graph {
  id: string;
  nodes: Map<string, Thought>;
}
