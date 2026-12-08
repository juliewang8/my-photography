import { GRID } from '../config';
import type { GridPlacement } from './types';

/** Width of one column, in units (photo area = 100 units wide). */
export const COL = (100 - (GRID.columns - 1) * GRID.gutter) / GRID.columns;

/** Most extra space allowed above a photo (in units; 100 = width of the photo area). */
export const MAX_OFFSET = 300;

export function clampPlacement(p: GridPlacement): GridPlacement {
  const columnSpan = Math.max(1, Math.min(GRID.columns, Math.round(p.columnSpan)));
  const column = Math.max(1, Math.min(GRID.columns - columnSpan + 1, Math.round(p.column)));
  const offsetY = Math.round(Math.max(0, Math.min(MAX_OFFSET, Number(p.offsetY) || 0)) * 1000) / 1000;
  return offsetY ? { column, columnSpan, offsetY } : { column, columnSpan };
}

export const leftOf = (column: number) => (column - 1) * (COL + GRID.gutter);
export const widthOf = (span: number) => span * COL + (span - 1) * GRID.gutter;

export type Packable = { id: string; width: number; height: number; placement: GridPlacement };
export type Box = { id: string; x: number; y: number; w: number; h: number };

/**
 * Places photos in order. Each photo keeps the columns you gave it, and sits
 * one gap below whatever is already in those columns, plus any extra space
 * you gave it (offsetY). Nothing is cropped and nothing overlaps; the gap is
 * the minimum distance between photos.
 */
export function pack(items: Packable[]): { boxes: Box[]; height: number } {
  const bottoms = new Array<number>(GRID.columns).fill(0);
  const boxes: Box[] = [];
  for (const item of items) {
    const { column, columnSpan, offsetY = 0 } = clampPlacement(item.placement);
    const cols = bottoms.slice(column - 1, column - 1 + columnSpan);
    const y = Math.max(...cols) + offsetY;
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

/**
 * Like pack(), but each photo tries to sit at a target height (its current
 * position). Photos only move down if something above would otherwise
 * overlap them. Returns the extra space (offsetY) that achieves this, so
 * moving one photo leaves the rest of the composition where it was.
 */
export function settle(items: Packable[], targets: Map<string, number>) {
  const bottoms = new Array<number>(GRID.columns).fill(0);
  const out: { id: string; placement: GridPlacement; base: number; y: number }[] = [];
  for (const item of items) {
    const { column, columnSpan } = clampPlacement(item.placement);
    const base = Math.max(...bottoms.slice(column - 1, column - 1 + columnSpan));
    const target = targets.get(item.id);
    const y = target === undefined ? base + (item.placement.offsetY ?? 0) : Math.max(base, target);
    const h = (widthOf(columnSpan) * item.height) / item.width;
    for (let c = column - 1; c < column - 1 + columnSpan; c++) bottoms[c] = y + h + GRID.gutter;
    out.push({ id: item.id, placement: clampPlacement({ column, columnSpan, offsetY: y - base }), base, y });
  }
  return out;
}
