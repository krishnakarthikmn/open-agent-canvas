import Link from "next/link";
import { redirect } from "next/navigation";
import { config } from "@/lib/agent/loop";
import { createCanvas, listCanvases } from "@/lib/canvas/store";
import { listSources } from "@/lib/data/sources";

export const dynamic = "force-dynamic";

async function newCanvas() {
  "use server";
  const c = createCanvas();
  redirect(`/c/${c.id}`);
}

export default function Home() {
  const canvases = listCanvases();
  const sources = listSources();
  const hasKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
  const { model } = config();

  return (
    <div className="mx-auto max-w-4xl px-6 py-12">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Open Agent Canvas</h1>
          <p className="mt-1 text-sm text-slate-500">Ask questions about your data. The agent builds a canvas you can edit widget by widget.</p>
        </div>
        <div className="flex gap-2">
          <Link href="/settings" className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm hover:bg-slate-50">
            Settings
          </Link>
          <form action={newCanvas}>
            <button className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">New canvas</button>
          </form>
        </div>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <Status ok={hasKey} title="Model" detail={hasKey ? model : "Set ANTHROPIC_API_KEY in .env.local (or run `ant auth login`)"} />
        <Status
          ok={sources.length > 0}
          title="Data"
          detail={sources.length ? sources.map((s) => s.name).join(", ") : "Run `npm run seed`, upload a CSV, or add a database"}
        />
        <Status ok title="Canvases" detail={`${canvases.length} saved`} />
      </div>

      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        {canvases.map((c) => (
          <Link key={c.id} href={`/c/${c.id}`} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-indigo-300">
            <div className="font-medium">{c.title}</div>
            <div className="mt-1 text-xs text-slate-500">
              {c.widgetCount} widget{c.widgetCount === 1 ? "" : "s"} · updated {new Date(c.updatedAt).toLocaleString()}
            </div>
          </Link>
        ))}
        {canvases.length === 0 && <div className="text-sm text-slate-400">No canvases yet. Create one to start.</div>}
      </div>
    </div>
  );
}

function Status({ ok, title, detail }: { ok: boolean; title: string; detail: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex items-center gap-2 text-sm font-medium">
        <span className={`h-2 w-2 rounded-full ${ok ? "bg-emerald-500" : "bg-amber-500"}`} />
        {title}
      </div>
      <div className="mt-1 truncate text-xs text-slate-500" title={detail}>
        {detail}
      </div>
    </div>
  );
}
