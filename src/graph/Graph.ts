import type { Thought } from './Thought';

export type LayoutOrientation = 'left-to-right' | 'top-to-bottom';

export interface Graph {
  id: string;
  nodes: Map<string, Thought>;
  layoutOrientation?: LayoutOrientation;
}
