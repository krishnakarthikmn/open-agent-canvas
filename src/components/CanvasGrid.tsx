"use client";
import ReactGridLayout, { useContainerWidth, verticalCompactor, type Layout } from "react-grid-layout";
import { GRID_COLS, type Canvas, type LayoutItem } from "@/lib/canvas/schema";
import { WidgetCard } from "./WidgetCard";

interface Props {
  canvas: Canvas;
  focusedId?: string;
  flashIds: Set<string>;
  onLayout: (layout: LayoutItem[]) => void;
  onFocus: (id: string) => void;
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
}

/**
 * The canvas. The person owns layout: drag by the header, resize from the
 * corner. Positions are saved only on drag/resize stop, so agent updates
 * (which never carry positions) cannot fight with the person's arrangement.
 */
export function CanvasGrid({ canvas, focusedId, flashIds, onLayout, onFocus, onEdit, onRemove }: Props) {
  const { width, containerRef, mounted } = useContainerWidth();
  const filterKey = JSON.stringify(canvas.filterValues);
  const persist = (layout: Layout) => onLayout(layout.map(({ i, x, y, w, h }) => ({ i, x, y, w, h })));

  return (
    <div ref={containerRef} className="min-h-full">
      {mounted && (
        <ReactGridLayout
          width={width}
          layout={canvas.layout}
          gridConfig={{ cols: GRID_COLS, rowHeight: 56, margin: [14, 14] }}
          dragConfig={{ enabled: true, handle: ".drag-handle" }}
          compactor={verticalCompactor}
          onDragStop={(layout) => persist(layout)}
          onResizeStop={(layout) => persist(layout)}
        >
          {canvas.widgets.map((w) => (
            <div key={w.id}>
              <WidgetCard
                canvasId={canvas.id}
                widget={w}
                filterKey={filterKey}
                focused={focusedId === w.id}
                flash={flashIds.has(w.id)}
                onFocus={() => onFocus(w.id)}
                onEdit={() => onEdit(w.id)}
                onRemove={() => onRemove(w.id)}
              />
            </div>
          ))}
        </ReactGridLayout>
      )}
    </div>
  );
}
