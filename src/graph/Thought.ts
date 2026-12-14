export interface ThoughtPosition {
  x: number;
  y: number;
}
export interface Thought {
  id: string;
  parentId: string | null;
  position: ThoughtPosition;
  content: string;
}
