/**
 * Creates a sample canvas over the demo data, so you can see and edit a
 * canvas before adding an API key. Uses the same ops the agent uses.
 */
import * as ops from "../src/lib/canvas/ops";
import type { WidgetSpec } from "../src/lib/canvas/schema";
import { createCanvas, saveCanvas } from "../src/lib/canvas/store";
import { runQuery } from "../src/lib/data/sources";

const region = "({{region}} IS NULL OR a.region = {{region}})";

const widgets: WidgetSpec[] = [
  {
    type: "kpi", title: "Won revenue", size: "s", source: "demo", format: "currency", valueField: "won",
    description: "Closed-won amount, all time",
    query: `SELECT SUM(o.amount) AS won FROM opportunities o JOIN accounts a ON a.id = o.account_id WHERE o.is_won = 1 AND ${region}`,
  },
  {
    type: "kpi", title: "Win rate", size: "s", source: "demo", format: "percent", valueField: "win_rate",
    description: "Won / closed opportunities",
    query: `SELECT 1.0 * SUM(o.is_won) / NULLIF(SUM(o.is_closed), 0) AS win_rate FROM opportunities o JOIN accounts a ON a.id = o.account_id WHERE ${region}`,
  },
  {
    type: "kpi", title: "Open pipeline", size: "s", source: "demo", format: "currency", valueField: "open",
    description: "Amount in open stages",
    query: `SELECT SUM(o.amount) AS open FROM opportunities o JOIN accounts a ON a.id = o.account_id WHERE o.is_closed = 0 AND ${region}`,
  },
  {
    type: "kpi", title: "Customers", size: "s", source: "demo", format: "number", valueField: "n",
    description: "Accounts with ARR",
    query: `SELECT COUNT(*) AS n FROM accounts a WHERE a.is_customer = 1 AND ${region}`,
  },
  {
    type: "chart", chartType: "bar", title: "Won revenue per $ of spend, by channel", size: "m", source: "demo",
    description: "Which channels pay back",
    x: "channel", y: ["return_per_dollar"], stacked: false,
    query: `WITH spend AS (SELECT channel, SUM(spend) AS spend FROM campaigns GROUP BY 1),
won AS (SELECT c.channel, SUM(o.amount) AS won FROM opportunities o JOIN campaigns c ON c.id = o.source_campaign_id JOIN accounts a ON a.id = o.account_id WHERE o.is_won = 1 AND ${region} GROUP BY 1)
SELECT s.channel, ROUND(COALESCE(w.won, 0) / s.spend, 2) AS return_per_dollar FROM spend s LEFT JOIN won w ON w.channel = s.channel ORDER BY 2 DESC`,
  },
  {
    type: "chart", chartType: "line", title: "Pipeline created by month", size: "m", source: "demo",
    description: "New opportunity amount by segment",
    x: "month", y: ["SMB", "Mid-Market", "Enterprise"], stacked: false,
    query: `SELECT substr(o.created_at, 1, 7) AS month,
SUM(CASE WHEN a.segment = 'SMB' THEN o.amount END) AS "SMB",
SUM(CASE WHEN a.segment = 'Mid-Market' THEN o.amount END) AS "Mid-Market",
SUM(CASE WHEN a.segment = 'Enterprise' THEN o.amount END) AS "Enterprise"
FROM opportunities o JOIN accounts a ON a.id = o.account_id WHERE ${region} GROUP BY 1 ORDER BY 1`,
  },
  {
    type: "table", title: "Largest open deals", size: "xl", source: "demo",
    description: "Where to focus this quarter",
    query: `SELECT a.name AS account, a.segment, a.region, o.stage, o.amount, o.close_date FROM opportunities o JOIN accounts a ON a.id = o.account_id WHERE o.is_closed = 0 AND ${region} ORDER BY o.amount DESC LIMIT 15`,
  },
];

async function main() {
  let canvas = createCanvas("GTM overview (sample)");
  canvas = ops.setFilters(canvas, [
    { id: "region", label: "Region", kind: "select", source: "demo", optionsQuery: "SELECT DISTINCT region FROM accounts ORDER BY 1" },
  ]);
  for (const w of widgets) {
    if ("query" in w) await runQuery(w.source, w.query, canvas.filterValues, 5); // fail loudly on bad SQL
    canvas = ops.addWidget(canvas, w, "user").canvas;
  }
  canvas = { ...canvas, history: [] };
  saveCanvas(canvas);
  console.log(`Sample canvas created: /c/${canvas.id}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
