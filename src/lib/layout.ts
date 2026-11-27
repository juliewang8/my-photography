import { GRID } from '../config';
import type { GridPlacement } from './types';

/** Width of one column, in units (photo area = 100 units wide). */
export const COL = (100 - (GRID.columns - 1) * GRID.gutter) / GRID.columns;

export function clampPlacement(p: GridPlacement): GridPlacement {
  const columnSpan = Math.max(1, Math.min(GRID.columns, Math.round(p.columnSpan)));
  const column = Math.max(1, Math.min(GRID.columns - columnSpan + 1, Math.round(p.column)));
  return { column, columnSpan };
}

export const leftOf = (column: number) => (column - 1) * (COL + GRID.gutter);
export const widthOf = (span: number) => span * COL + (span - 1) * GRID.gutter;

export type Packable = { id: string; width: number; height: number; placement: GridPlacement };
export type Box = { id: string; x: number; y: number; w: number; h: number };

/**
 * Places photos in order. Each photo keeps the columns you gave it, and drops
 * down until it sits one gap below whatever is already in those columns.
 * Nothing is cropped, nothing overlaps, and the vertical gap is constant.
 */
export function pack(items: Packable[]): { boxes: Box[]; height: number } {
  const bottoms = new Array<number>(GRID.columns).fill(0);
  const boxes: Box[] = [];
  for (const item of items) {
    const { column, columnSpan } = clampPlacement(item.placement);
    const cols = bottoms.slice(column - 1, column - 1 + columnSpan);
    const y = Math.max(...cols);
    const w = widthOf(columnSpan);
    const h = (w * item.height) / item.width;
    for (let c = column - 1; c < column - 1 + columnSpan; c++) bottoms[c] = y + h + GRID.gutter;
    boxes.push({ id: item.id, x: leftOf(column), y, w, h });
  }
  const height = Math.max(0, ...boxes.map((b) => b.y + b.h));
  return { boxes, height };
}

/** Reading order for mobile, keyboard and the viewer: top to bottom, then left to right. */
export function readingOrder<T extends { id: string }>(items: T[], boxes: Box[]): T[] {
  const byId = new Map(boxes.map((b) => [b.id, b]));
  return [...items].sort((a, b) => {
    const A = byId.get(a.id)!, B = byId.get(b.id)!;
    return Math.abs(A.y - B.y) < 0.5 ? A.x - B.x : A.y - B.y;
  });
}

/** Rounds a unit value for inline CSS. */
export const u = (n: number) => Math.round(n * 1000) / 1000;
