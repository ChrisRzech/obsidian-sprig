export interface ThoughtPosition {
  x: number;
  y: number;
}

export const THOUGHT_OUTLINE_COLORS = [
  'rose',
  'orange',
  'gold',
  'green',
  'teal',
  'blue',
  'violet',
  'pink',
] as const;

export type ThoughtOutlineColor = (typeof THOUGHT_OUTLINE_COLORS)[number];

export function isThoughtOutlineColor(value: unknown): value is ThoughtOutlineColor {
  return THOUGHT_OUTLINE_COLORS.includes(value as ThoughtOutlineColor);
}

export interface Thought {
  id: string;
  parentId: string | null;
  position: ThoughtPosition;
  content: string;
  outlineColor?: ThoughtOutlineColor;
}
