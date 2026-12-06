"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { PageHeader } from "@/components/ui";

interface AdRow {
  id: string;
  name: string;
  campaign: string;
  status: string;
  effectiveStatus: string;
  spend: number;
  impressions: number;
  clicks: number;
  leads: number;
}

interface AdAccount {
  id: string;
  name: string;
  currency: string;
  ads: AdRow[];
  error?: string;
}

interface AdsResponse {
  connected: boolean;
  accounts: AdAccount[];
}

const money = (n: number, cur: string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: cur || "INR", maximumFractionDigits: 0 }).format(n);

/* Meta ads across the client's ad accounts, with last-30-day spend, and pause/resume. */
export default function AdsPage() {
  const [data, setData] = useState<AdsResponse | null>(null);
  const [accountId, setAccountId] = useState("");
  const [show, setShow] = useState<"all" | "active" | "paused">("all");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setData(await api<AdsResponse>("/meta/ads"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your ads");
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const account = data?.accounts.find((a) => a.id === accountId) ?? data?.accounts[0];
  const ads = useMemo(
    () =>
      (account?.ads ?? []).filter((a) =>
        show === "all" ? true : show === "active" ? a.status === "ACTIVE" : a.status !== "ACTIVE",
      ),
    [account, show],
  );
  const totals = useMemo(() => {
    const all = account?.ads ?? [];
    return {
      spend: all.reduce((s, a) => s + a.spend, 0),
      leads: all.reduce((s, a) => s + a.leads, 0),
      active: all.filter((a) => a.status === "ACTIVE").length,
      paused: all.filter((a) => a.status !== "ACTIVE").length,
    };
  }, [account]);

  async function toggle(ad: AdRow) {
    const next = ad.status === "ACTIVE" ? "PAUSED" : "ACTIVE";
    if (!confirm(`${next === "PAUSED" ? "Pause" : "Resume"} "${ad.name}" on Facebook?`)) return;
    setBusy(ad.id);
    setError("");
    try {
      await api(`/meta/ads/${ad.id}/status`, { method: "POST", body: { status: next } });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Facebook refused the change");
    } finally {
      setBusy("");
    }
  }

  const cur = account?.currency ?? "INR";

  return (
    <div className="mx-auto max-w-[1200px] p-6">
      <PageHeader title="Ads" subtitle="Your Facebook and Instagram ads, with the last 30 days of spend" />

      {error && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {data && !data.connected && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm">
          <p className="mb-2 font-medium">Facebook is not connected for ads yet.</p>
          <p className="text-slate-500">
            Connect (or reconnect) Facebook from the{" "}
            <Link href="/settings/app-store" className="text-blue-600 underline">
              App Store
            </Link>{" "}
            and allow access to your ad accounts.
          </p>
        </div>
      )}

      {data?.connected && data.accounts.length === 0 && (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Facebook did not share any ad accounts. Reconnect and select at least one.
        </p>
      )}

      {account && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {data!.accounts.length > 1 && (
              <select
                aria-label="Ad account"
                value={account.id}
                onChange={(e) => setAccountId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
              >
                {data!.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="Show"
              value={show}
              onChange={(e) => setShow(e.target.value as typeof show)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
            >
              <option value="all">All ads</option>
              <option value="active">Active</option>
              <option value="paused">Paused / other</option>
            </select>
            <button onClick={load} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
              Refresh
            </button>
          </div>

          <div className="mb-4 grid gap-3 sm:grid-cols-4">
            {[
              ["Spend, 30 days", money(totals.spend, cur)],
              ["Leads, 30 days", totals.leads],
              ["Active ads", totals.active],
              ["Paused / other", totals.paused],
            ].map(([label, value]) => (
              <div key={label as string} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">{label}</p>
                <p className="mt-1 text-xl font-semibold">{value}</p>
              </div>
            ))}
          </div>

          {account.error && (
            <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{account.error}</p>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2">Ad</th>
                  <th className="px-3 py-2">Campaign</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Spend</th>
                  <th className="px-3 py-2 text-right">Impressions</th>
                  <th className="px-3 py-2 text-right">Clicks</th>
                  <th className="px-3 py-2 text-right">Leads</th>
                  <th className="px-3 py-2 text-right">Cost / lead</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {ads.map((a) => (
                  <tr key={a.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-medium">{a.name}</td>
                    <td className="px-3 py-2 text-slate-500">{a.campaign}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs ${
                          a.effectiveStatus === "ACTIVE" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {a.effectiveStatus.replaceAll("_", " ").toLowerCase()}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">{money(a.spend, cur)}</td>
                    <td className="px-3 py-2 text-right">{a.impressions.toLocaleString("en-IN")}</td>
                    <td className="px-3 py-2 text-right">{a.clicks.toLocaleString("en-IN")}</td>
                    <td className="px-3 py-2 text-right">{a.leads}</td>
                    <td className="px-3 py-2 text-right">{a.leads ? money(a.spend / a.leads, cur) : "—"}</td>
                    <td className="px-3 py-2 text-right">
                      {(a.status === "ACTIVE" || a.status === "PAUSED") && (
                        <button
                          onClick={() => toggle(a)}
                          disabled={busy === a.id}
                          className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-50 disabled:opacity-50"
                        >
                          {a.status === "ACTIVE" ? "Pause" : "Resume"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {ads.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-3 py-6 text-center text-slate-400">
                      No ads here.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
