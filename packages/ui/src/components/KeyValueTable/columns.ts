import { useRef, useState } from 'react';

/** Narrowest a resized column can get. */
export const MIN_COLUMN_PX = 80;
const STORAGE_PREFIX = 'pigeon.kv-columns:';

/**
 * Column widths, as percentages of the table's width, of every resizable column but the last:
 * that one takes what's left, so the table always fits its pane.
 */
export type ColumnWidths = Readonly<Record<string, number>>;

function read(key: string, ids: readonly string[]): ColumnWidths | null {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? 'null') as unknown;
    if (typeof stored !== 'object' || stored === null) return null;
    const widths = stored as Record<string, unknown>;
    const sized = ids.slice(0, -1);
    if (!sized.every((id) => typeof widths[id] === 'number' && widths[id] > 0)) return null;
    const total = sized.reduce((sum, id) => sum + (widths[id] as number), 0);
    return total < 100 ? (widths as ColumnWidths) : null;
  } catch {
    return null;
  }
}

function write(key: string, widths: ColumnWidths | null): void {
  try {
    if (widths) localStorage.setItem(key, JSON.stringify(widths));
    else localStorage.removeItem(key);
  } catch {
    // Storage unavailable or full: widths last until the table closes.
  }
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

interface Drag {
  /** Table width (px) and widths when the drag started. */
  total: number;
  start: Record<string, number>;
  /** Percentage of the table the columns that don't resize take. */
  fixed: number;
}

/**
 * Resizable table columns (docs/ui-ux.md §3.3). `ids` are the resizable columns in order; the
 * widths are remembered per table `name` and set of columns. Dragging the edge between two
 * columns moves width from one to the other; at the last column's edge, the last one gives it.
 */
export function useColumnWidths(name: string, ids: readonly string[]) {
  const key = `${STORAGE_PREFIX}${name}:${ids.join(',')}`;
  const [state, setState] = useState(() => ({ key, widths: read(key, ids) }));
  const widths = state.key === key ? state.widths : read(key, ids);
  if (state.key !== key) setState({ key, widths });
  const drag = useRef<Drag | null>(null);
  const latest = useRef<ColumnWidths | null>(null);

  /** Measures the columns as laid out now, to resize from. */
  const begin = (table: HTMLTableElement) => {
    const total = table.offsetWidth;
    if (total <= 0) return;
    const start: Record<string, number> = {};
    let resizable = 0;
    for (const id of ids) {
      const th = table.querySelector<HTMLElement>(`th[data-col="${CSS.escape(id)}"]`);
      const width = ((th?.offsetWidth ?? 0) / total) * 100;
      resizable += width;
      if (id !== ids.at(-1)) start[id] = width;
    }
    drag.current = { total, start, fixed: Math.max(0, 100 - resizable) };
  };

  /** Moves the edge after column `index` by `deltaPx` from where the drag began. */
  const move = (index: number, deltaPx: number) => {
    const current = drag.current;
    const left = ids[index];
    const right = ids[index + 1];
    if (!current || left === undefined || right === undefined) return;
    const min = (MIN_COLUMN_PX / current.total) * 100;
    const delta = (deltaPx / current.total) * 100;
    const next = { ...current.start };
    const from = current.start[left]!;
    if (right === ids.at(-1)) {
      // The last column takes what's left: it must keep its minimum.
      const others = ids
        .slice(0, -1)
        .filter((id) => id !== left)
        .reduce((sum, id) => sum + current.start[id]!, 0);
      const most = Math.max(0, 100 - current.fixed - others - min);
      next[left] = clamp(from + delta, Math.min(min, most), most);
    } else {
      // Saved widths from a wider table can leave the pair narrower than two minimums: then
      // each keeps at least half, never zero.
      const pair = from + current.start[right]!;
      const least = Math.min(min, pair / 2);
      next[left] = clamp(from + delta, least, pair - least);
      next[right] = pair - next[left];
    }
    latest.current = next;
    setState({ key, widths: next });
  };

  const end = () => {
    if (!drag.current) return;
    drag.current = null;
    if (latest.current) write(key, latest.current);
    latest.current = null;
  };

  const reset = () => {
    drag.current = null;
    write(key, null);
    setState({ key, widths: null });
  };

  return { widths, begin, move, end, reset };
}
