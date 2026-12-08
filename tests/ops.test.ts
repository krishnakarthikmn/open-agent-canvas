import { describe, expect, it } from "vitest";
import * as ops from "@/lib/canvas/ops";
import { createCanvas } from "@/lib/canvas/store";

const chart = {
  type: "chart" as const,
  title: "Pipeline by segment",
  size: "m" as const,
  source: "demo",
  query: "SELECT segment, SUM(amount) AS amount FROM opportunities GROUP BY 1",
  chartType: "bar" as const,
  x: "segment",
  y: ["amount"],
  stacked: false,
};

describe("canvas ops", () => {
  it("adds, patches, keeps position, and undoes", () => {
    let c = createCanvas("t");
    const a = ops.addWidget(c, chart, "agent");
    c = a.canvas;
    const pos = c.layout[0];
    const u = ops.updateWidget(c, a.widget.id, { chartType: "line", title: "Pipeline trend" });
    expect(u.widget.version).toBe(2);
    expect(u.widget).toMatchObject({ chartType: "line", query: chart.query });
    expect(u.canvas.layout[0]).toEqual(pos);
    const back = ops.undo(u.canvas);
    expect(back.widgets[0]).toMatchObject({ chartType: "bar", title: "Pipeline by segment" });
  });

  it("rejects patches that break the schema", () => {
    const { canvas, widget } = ops.addWidget(createCanvas(), chart, "agent");
    expect(() => ops.updateWidget(canvas, widget.id, { chartType: "donut" })).toThrow(/Invalid widget/);
    expect(() => ops.updateWidget(canvas, widget.id, { y: [] })).toThrow();
  });

  it("can change widget type when the result is a complete spec", () => {
    const { canvas, widget } = ops.addWidget(createCanvas(), chart, "agent");
    const u = ops.updateWidget(canvas, widget.id, { type: "table" });
    expect(u.widget.type).toBe("table");
  });
});
