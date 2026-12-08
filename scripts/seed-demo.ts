/**
 * Creates data/demo.db: a fictional B2B SaaS go-to-market dataset, so a new
 * user can ask questions before connecting their own database.
 * Deterministic: the same seed produces the same data every time.
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const DATA_DIR = path.resolve(process.env.DATA_DIR ?? "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const file = path.join(DATA_DIR, "demo.db");
fs.rmSync(file, { force: true });
const db = new Database(file);

let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
const weighted = <T>(pairs: [T, number][]) => {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of pairs) if ((r -= w) < 0) return v;
  return pairs[0][0];
};
const between = (lo: number, hi: number) => lo + rand() * (hi - lo);
const day = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

const START = new Date("2025-01-01T00:00:00Z");
const END = new Date("2026-11-30T00:00:00Z");
const SPAN = (END.getTime() - START.getTime()) / 86_400_000;

db.exec(`
CREATE TABLE accounts (id INTEGER PRIMARY KEY, name TEXT, industry TEXT, region TEXT, segment TEXT, employees INTEGER, is_customer INTEGER, arr REAL, created_at TEXT);
CREATE TABLE campaigns (id INTEGER PRIMARY KEY, name TEXT, channel TEXT, start_date TEXT, end_date TEXT, spend REAL);
CREATE TABLE contacts (id INTEGER PRIMARY KEY, account_id INTEGER REFERENCES accounts(id), title TEXT, seniority TEXT, department TEXT);
CREATE TABLE touches (id INTEGER PRIMARY KEY, contact_id INTEGER REFERENCES contacts(id), account_id INTEGER REFERENCES accounts(id), campaign_id INTEGER REFERENCES campaigns(id), touched_at TEXT, touch_type TEXT);
CREATE TABLE opportunities (id INTEGER PRIMARY KEY, account_id INTEGER REFERENCES accounts(id), name TEXT, stage TEXT, amount REAL, created_at TEXT, close_date TEXT, is_closed INTEGER, is_won INTEGER, source_campaign_id INTEGER REFERENCES campaigns(id));
CREATE TABLE product_usage (account_id INTEGER REFERENCES accounts(id), week_start TEXT, active_users INTEGER, key_events INTEGER, PRIMARY KEY (account_id, week_start));
`);

const industries = ["Software", "Financial Services", "Healthcare", "Manufacturing", "Retail", "Logistics", "Insurance", "Media"] as const;
const regions: [string, number][] = [["North America", 5], ["EMEA", 3], ["APAC", 2], ["LATAM", 1]];
const segments: [string, number][] = [["SMB", 5], ["Mid-Market", 3], ["Enterprise", 1.5]];
const syll = ["Nova", "Blue", "Iron", "Peak", "Arc", "Lumen", "Tera", "Vertex", "Orbit", "Quant", "Sol", "Echo", "North", "Prime", "Atlas", "Helix"];
const suffix = ["Labs", "Systems", "Group", "Health", "Logistics", "Bank", "Works", "Analytics", "Retail", "Insure"];

const accounts: { id: number; segment: string; region: string; isCustomer: boolean; created: Date }[] = [];
const insA = db.prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?,?,?)");
for (let id = 1; id <= 400; id++) {
  const segment = weighted(segments);
  const region = weighted(regions);
  const employees = Math.round(segment === "SMB" ? between(20, 200) : segment === "Mid-Market" ? between(200, 2000) : between(2000, 40000));
  const isCustomer = rand() < 0.35;
  const arr = isCustomer ? Math.round((segment === "SMB" ? between(8, 40) : segment === "Mid-Market" ? between(40, 180) : between(180, 900)) * 1000) : 0;
  const created = addDays(START, Math.floor(rand() * SPAN * 0.7));
  insA.run(id, `${pick(syll)}${pick(syll).toLowerCase()} ${pick(suffix)}`, pick(industries), region, segment, employees, isCustomer ? 1 : 0, arr, day(created));
  accounts.push({ id, segment, region, isCustomer, created });
}

const channels: [string, number, number][] = [
  // channel, spend range low/high (k), conversion quality
  ["Paid Search", 15, 1.0],
  ["LinkedIn Ads", 25, 1.3],
  ["Webinar", 8, 1.6],
  ["Events", 60, 1.4],
  ["Email Nurture", 3, 0.8],
  ["Content Syndication", 12, 0.6],
];
const campaigns: { id: number; channel: string; quality: number; start: Date }[] = [];
const insC = db.prepare("INSERT INTO campaigns VALUES (?,?,?,?,?,?)");
for (let id = 1; id <= 36; id++) {
  const [channel, spendK, quality] = channels[(id - 1) % channels.length];
  const start = addDays(START, Math.floor(((id - 1) / 36) * SPAN));
  const end = addDays(start, 30 + Math.floor(rand() * 60));
  const q = Math.floor(start.getUTCMonth() / 3) + 1;
  insC.run(id, `${channel} Q${q} ${start.getUTCFullYear()} #${id}`, channel, day(start), day(end), Math.round(spendK * between(0.6, 1.6) * 1000));
  campaigns.push({ id, channel, quality, start });
}

const titles: [string, string, string][] = [
  ["VP Marketing", "VP", "Marketing"], ["Director of Demand Gen", "Director", "Marketing"], ["Marketing Ops Manager", "Manager", "Marketing"],
  ["CRO", "C-Level", "Sales"], ["Sales Director", "Director", "Sales"], ["RevOps Analyst", "Individual Contributor", "Operations"],
  ["CFO", "C-Level", "Finance"], ["Data Engineer", "Individual Contributor", "Engineering"], ["Head of Product", "VP", "Product"],
];
const insP = db.prepare("INSERT INTO contacts VALUES (?,?,?,?,?)");
const contactsByAccount = new Map<number, number[]>();
let contactId = 0;
for (const a of accounts) {
  const n = a.segment === "Enterprise" ? 10 : a.segment === "Mid-Market" ? 6 : 3;
  for (let i = 0; i < n; i++) {
    const [t, s, d] = pick(titles);
    insP.run(++contactId, a.id, t, s, d);
    contactsByAccount.set(a.id, [...(contactsByAccount.get(a.id) ?? []), contactId]);
  }
}

const insT = db.prepare("INSERT INTO touches VALUES (?,?,?,?,?,?)");
const touchTypes = ["Ad click", "Form fill", "Webinar attend", "Event scan", "Email click", "Content download"];
const touchedBy = new Map<number, { campaign: number; at: Date }[]>();
let touchId = 0;
for (const c of campaigns) {
  const reach = Math.floor(between(60, 180));
  for (let i = 0; i < reach; i++) {
    const a = pick(accounts);
    const contacts = contactsByAccount.get(a.id)!;
    const at = addDays(c.start, Math.floor(rand() * 45));
    if (at > END) continue;
    insT.run(++touchId, pick(contacts), a.id, c.id, day(at), pick(touchTypes));
    touchedBy.set(a.id, [...(touchedBy.get(a.id) ?? []), { campaign: c.id, at }]);
  }
}

const insO = db.prepare("INSERT INTO opportunities VALUES (?,?,?,?,?,?,?,?,?,?)");
const openStages = ["Discovery", "Evaluation", "Proposal", "Negotiation"];
let oppId = 0;
for (const a of accounts) {
  const touches = touchedBy.get(a.id) ?? [];
  const nOpps = Math.min(4, Math.floor(touches.length / 3 + (a.isCustomer ? 1 : 0)));
  for (let i = 0; i < nOpps; i++) {
    const t = touches.length ? pick(touches) : null;
    const camp = t ? campaigns[t.campaign - 1] : null;
    const created = t ? addDays(t.at, Math.floor(between(5, 40))) : addDays(a.created, 30);
    if (created > END) continue;
    const base = a.segment === "SMB" ? between(10, 45) : a.segment === "Mid-Market" ? between(40, 160) : between(150, 700);
    const amount = Math.round(base * 1000);
    const cycle = a.segment === "Enterprise" ? between(90, 200) : a.segment === "Mid-Market" ? between(45, 120) : between(20, 60);
    const close = addDays(created, Math.floor(cycle));
    const closed = close <= END;
    const winP = Math.min(0.6, 0.18 * (camp?.quality ?? 1) * (a.segment === "SMB" ? 1.2 : 1));
    const won = closed && rand() < winP;
    const stage = closed ? (won ? "Closed Won" : "Closed Lost") : pick(openStages);
    insO.run(++oppId, a.id, `${a.segment} deal ${oppId}`, stage, amount, day(created), day(close), closed ? 1 : 0, won ? 1 : 0, camp?.id ?? null);
  }
}

const insU = db.prepare("INSERT INTO product_usage VALUES (?,?,?,?)");
db.transaction(() => {
  for (const a of accounts.filter((x) => x.isCustomer)) {
    const seats = a.segment === "SMB" ? 15 : a.segment === "Mid-Market" ? 80 : 400;
    const trend = between(-0.006, 0.012);
    for (let w = 0; w < 52; w++) {
      const week = addDays(END, -7 * (52 - w));
      const users = Math.max(1, Math.round(seats * between(0.35, 0.7) * (1 + trend * w)));
      insU.run(a.id, day(week), users, Math.round(users * between(8, 30)));
    }
  }
})();

const counts = db
  .prepare(
    "SELECT (SELECT COUNT(*) FROM accounts) a, (SELECT COUNT(*) FROM campaigns) c, (SELECT COUNT(*) FROM contacts) p, (SELECT COUNT(*) FROM touches) t, (SELECT COUNT(*) FROM opportunities) o, (SELECT COUNT(*) FROM product_usage) u",
  )
  .get();
db.close();
console.log(`Demo data written to ${file}`, counts);
