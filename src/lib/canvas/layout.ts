/**
 * Deterministic placement. The agent chooses a size; this decides where.
 *
 * Rules (each one exists because of a failure seen in real canvas products):
 *  1. Existing items never move when a widget is added or edited by the agent.
 *  2. New items go into the first gap that fits, scanning top-left to
 *     bottom-right, so the same request on the same canvas lands in the
 *     same place every time.
 *  3. A size change on edit keeps x/y and only grows/shrinks w/h, clamped to
 *     the grid. If that overlaps a neighbour, the edited item moves down to
 *     the first free row instead of shoving others around.
 */
import { GRID_COLS, LayoutItem, SIZE_TO_GRID } from "./schema";

type Size = keyof typeof SIZE_TO_GRID;

const overlaps = (a: Omit<LayoutItem, "i">, b: Omit<LayoutItem, "i">) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export function findSlot(
  layout: LayoutItem[],
  w: number,
  h: number,
  cols = GRID_COLS,
): { x: number; y: number } {
  const width = Math.min(w, cols);
  const maxY = layout.reduce((m, it) => Math.max(m, it.y + it.h), 0);
  for (let y = 0; y <= maxY; y++) {
    for (let x = 0; x + width <= cols; x++) {
      const box = { x, y, w: width, h };
      if (!layout.some((it) => overlaps(box, it))) return { x, y };
    }
  }
  return { x: 0, y: maxY };
}

export function placeNew(layout: LayoutItem[], id: string, size: Size): LayoutItem[] {
  const { w, h } = SIZE_TO_GRID[size];
  const { x, y } = findSlot(layout, w, h);
  return [...layout, { i: id, x, y, w, h }];
}

export function resizeItem(layout: LayoutItem[], id: string, size: Size): LayoutItem[] {
  const current = layout.find((it) => it.i === id);
  if (!current) return placeNew(layout, id, size);
  const { w, h } = SIZE_TO_GRID[size];
  if (current.w === w && current.h === h) return layout;
  const others = layout.filter((it) => it.i !== id);
  const x = Math.min(current.x, GRID_COLS - w);
  const candidate = { i: id, x, y: current.y, w, h };
  if (!others.some((it) => overlaps(candidate, it))) {
    return layout.map((it) => (it.i === id ? candidate : it));
  }
  const slot = findSlot(others, w, h);
  return layout.map((it) => (it.i === id ? { i: id, ...slot, w, h } : it));
}

export function removeItem(layout: LayoutItem[], id: string): LayoutItem[] {
  return layout.filter((it) => it.i !== id);
}

/** Sanitize a layout coming from the browser (drag / resize). */
export function normalizeLayout(input: LayoutItem[], ids: Set<string>): LayoutItem[] {
  return input
    .filter((it) => ids.has(it.i))
    .map((it) => ({
      i: it.i,
      x: clampInt(it.x, 0, GRID_COLS - 1),
      y: clampInt(it.y, 0, 10_000),
      w: clampInt(it.w, 1, GRID_COLS),
      h: clampInt(it.h, 1, 40),
    }));
}

const clampInt = (n: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, Math.round(Number.isFinite(n) ? n : lo)));
