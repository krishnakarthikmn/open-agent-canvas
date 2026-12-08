import Link from "next/link";
import { Settings } from "@/components/Settings";

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-4xl px-6 py-10">
      <Link href="/" className="text-sm text-slate-400 hover:text-slate-700">
        ← Canvases
      </Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Settings</h1>
      <Settings />
    </div>
  );
}
