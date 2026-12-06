"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { AutomationLog, Contact, ContactsResponse, Pipeline, Stage, User } from "@/lib/types";
import { Icon } from "@/components/icons";
import { PageHeader, Section, StatTile } from "@/components/ui";
import { AttentionStrip } from "@/components/AttentionStrip";
import { AreaTrend, BarList, Meter, StackedColumns } from "@/components/charts";

interface Metrics {
  pipelines: number;
  contacts: number;
  totalValue: number;
  withEmail: number;
  withPhone: number;
  activeAutomations: number;
  emailsSent: number;
  sequencesCompleted: number;
  emailsFailed: number;
}

/** Module scope on purpose: a useMemo callback runs during the same render pass,
 *  before a `const` declared lower in the component body has initialised, so a
 *  helper referenced from a memo cannot live under it. */
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Local-day key, so buckets line up with the user's calendar rather than UTC. */
function dayKey(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function lastNDays(n: number) {
  const out: { key: string; label: string }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    out.push({
      key: `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`,
      label: d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
    });
  }
  return out;
}

/** Buckets rows into the last n calendar days. Days with nothing still appear,
 *  so a gap reads as a quiet day rather than compressing the axis. */
function dailySeries<T extends { createdAt: string }>(rows: T[], n: number, weight: (r: T) => number) {
  const days = lastNDays(n);
  const index = new Map(days.map((d) => [d.key, 0]));
  for (const r of rows) {
    const k = dayKey(r.createdAt);
    if (index.has(k)) index.set(k, index.get(k)! + weight(r));
  }
  return days.map((d) => ({ label: d.label, value: index.get(d.key)! }));
}

const RANGES = [
  { key: "7", label: "Last 7 days", days: 7 },
  { key: "30", label: "Last 30 days", days: 30 },
  { key: "90", label: "Last 90 days", days: 90 },
  { key: "all", label: "All time", days: 0 },
] as const;
type RangeKey = (typeof RANGES)[number]["key"];

// Sections a viewer can hide or reorder; the choice is kept in this browser.
const SECTIONS = [
  { key: "pipeline", label: "Pipeline & Contacts" },
  { key: "stages", label: "Where your contacts are" },
  { key: "activity", label: "Activity" },
  { key: "email", label: "Email Automation" },
  { key: "reach", label: "Reachability" },
] as const;
type SectionKey = (typeof SECTIONS)[number]["key"];
const LAYOUT_KEY = "dashboard-layout";

function loadLayout(): { order: SectionKey[]; hidden: SectionKey[] } {
  const all = SECTIONS.map((x) => x.key) as SectionKey[];
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "null");
    if (raw && Array.isArray(raw.order)) {
      const order = (raw.order as SectionKey[]).filter((k) => all.includes(k));
      return { order: [...order, ...all.filter((k) => !order.includes(k))], hidden: raw.hidden ?? [] };
    }
  } catch {
    // Storage can be unavailable; the default layout still works.
  }
  return { order: all, hidden: [] };
}

function csvCell(v: string | number) {
  const t = String(v);
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export default function DashboardPage() {
  const { user } = useAuth();
  // The charts derive from the same two responses the tiles already use, so
  // adding them costs no extra requests and no new server surface.
  const [contactRows, setContactRows] = useState<Contact[]>([]);
  const [logRows, setLogRows] = useState<AutomationLog[]>([]);
  const [pipelineList, setPipelineList] = useState<Pipeline[]>([]);
  // "" means every pipeline. Stage names repeat across pipelines, so without a
  // filter the widget silently merges two different "Qualified" columns.
  const [pipelineFilter, setPipelineFilter] = useState("");
  // Stage order for the selected pipeline, so the rows read as the funnel the
  // client built rather than sorted by size.
  const [stageOrder, setStageOrder] = useState<Stage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [range, setRange] = useState<RangeKey>("30");
  // When the data was fetched: the range is measured back from here.
  const [loadedAt, setLoadedAt] = useState(0);
  // "" everyone, "none" unassigned, otherwise a team member's id.
  const [member, setMember] = useState("");
  const [team, setTeam] = useState<User[]>([]);
  const [layout, setLayout] = useState(loadLayout);
  const [customizing, setCustomizing] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      // Everything here comes from endpoints that already exist; the dashboard
      // is a read-only roll-up, so it adds no new server surface.
      const [pipelines, contacts, logs] = await Promise.all([
        api<Pipeline[]>("/pipelines"),
        api<ContactsResponse>("/contacts"),
        api<AutomationLog[]>("/automation/logs?limit=1000"),
      ]);

      setLoadedAt(Date.now());
      setPipelineList(pipelines);
      setContactRows(contacts.contacts ?? []);
      setLogRows(logs);
      // Team members, for the filter. Only an account owner can list them;
      // for anyone else the filter simply is not offered.
      api<User[]>("/staff").then(setTeam).catch(() => setTeam([]));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the dashboard");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    async function run() {
      await load();
    }
    run();
  }, [load]);

  // The date range and team member apply to everything below.
  const days = RANGES.find((r) => r.key === range)!.days;
  const scoped = useMemo(() => {
    const since = days ? loadedAt - days * 86_400_000 : 0;
    const contacts = contactRows.filter(
      (c) =>
        new Date(c.createdAt).getTime() >= since &&
        (member === "" || (member === "none" ? !c.assignedTo : c.assignedTo === member)),
    );
    const ids = member ? new Set(contacts.map((c) => c._id)) : null;
    const logs = logRows.filter((l) => new Date(l.createdAt).getTime() >= since && (!ids || ids.has(l.cardId)));
    return { contacts, logs };
  }, [contactRows, logRows, days, member, loadedAt]);

  const metrics: Metrics = useMemo(() => {
    const c = scoped.contacts;
    const l = scoped.logs;
    return {
      pipelines: pipelineList.length,
      contacts: c.length,
      totalValue: c.reduce((n, x) => n + (x.value || 0), 0),
      withEmail: c.filter((x) => x.email).length,
      withPhone: c.filter((x) => x.phone).length,
      activeAutomations: c.filter((x) => x.hasAutomation).length,
      emailsSent: l.filter((x) => x.action === "sent").length,
      sequencesCompleted: l.filter((x) => x.action === "completed").length,
      emailsFailed: l.filter((x) => x.action === "failed").length,
    };
  }, [scoped, pipelineList]);

  function saveLayout(next: typeof layout) {
    setLayout(next);
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(next));
    } catch {
      // Not saved; it still applies until the page is closed.
    }
  }
  function move(k: SectionKey, by: -1 | 1) {
    const order = [...layout.order];
    const i = order.indexOf(k);
    const j = i + by;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    saveLayout({ ...layout, order });
  }

  useEffect(() => {
    let cancelled = false;
    // The state writes all live inside the async wrapper: setting state directly
    // in an effect body cascades an extra render, which is what the lint rule is
    // guarding against, and the other tabs in this app follow the same shape.
    async function run() {
      if (!pipelineFilter) {
        if (!cancelled) setStageOrder([]);
        return;
      }
      try {
        const stages = await api<Stage[]>(`/pipelines/${pipelineFilter}/stages`);
        if (!cancelled) setStageOrder(stages);
      } catch {
        // Without the order the rows still render, just sorted by size.
        if (!cancelled) setStageOrder([]);
      }
    }
    run();
    return () => {
      cancelled = true;
    };
  }, [pipelineFilter]);

  // --- Chart series ------------------------------------------------------
  // All derived client-side from rows already fetched. Sorted descending so the
  // bar ramp's darkest step lands on the largest stage.
  const byStage = useMemo(() => {
    const rows = pipelineFilter
      ? scoped.contacts.filter((c) => c.pipelineId === pipelineFilter)
      : scoped.contacts;

    // Grouped by stage id, not name: two pipelines can both have a "Qualified"
    // stage, and merging them would be wrong in the all-pipelines view too.
    const totals = new Map<string, { label: string; count: number; value: number }>();
    for (const c of rows) {
      const key = c.stageId || "unassigned";
      const cur = totals.get(key) ?? {
        label: c.stageName || "Unassigned",
        count: 0,
        value: 0,
      };
      cur.count += 1;
      cur.value += c.value || 0;
      totals.set(key, cur);
    }

    const out = [...totals.entries()].map(([id, v]) => ({
      id,
      label: v.label,
      value: v.count,
      sub: v.value > 0 ? inr(v.value) : undefined,
    }));

    if (pipelineFilter && stageOrder.length > 0) {
      // Funnel order, and every stage shown — an empty stage is information,
      // not something to hide.
      const pos = new Map(stageOrder.map((st, i) => [st._id, i]));
      const seeded = stageOrder.map((st) => {
        const found = out.find((o) => o.id === st._id);
        return found ?? { id: st._id, label: st.name, value: 0, sub: undefined };
      });
      const extras = out.filter((o) => !pos.has(o.id));
      return [...seeded, ...extras];
    }

    return out
      .sort((a, b) => b.value - a.value)
      .slice(0, 8); // Past ~7 classes a table reads better than more marks.
  }, [scoped.contacts, pipelineFilter, stageOrder]);

  function exportCsv() {
    const rangeLabel = RANGES.find((r) => r.key === range)!.label;
    const who = member === "" ? "Everyone" : member === "none" ? "Unassigned" : team.find((t) => t._id === member)?.name ?? member;
    const rows: (string | number)[][] = [
      ["Dashboard report", new Date().toLocaleString("en-IN")],
      ["Date range", rangeLabel],
      ["Team member", who],
      [],
      ["Metric", "Value"],
      ["Pipelines", metrics.pipelines],
      [range === "all" ? "Total contacts" : "Contacts added", metrics.contacts],
      ["Pipeline value (INR)", metrics.totalValue],
      ["Active automations", metrics.activeAutomations],
      ["With email", metrics.withEmail],
      ["With phone", metrics.withPhone],
      ["Emails sent", metrics.emailsSent],
      ["Sequences completed", metrics.sequencesCompleted],
      ["Failed sends", metrics.emailsFailed],
      [],
      ["Stage", "Contacts", "Value (INR)"],
      ...byStage.map((b) => [b.label, b.value, b.sub ? b.sub.replace(/[^\d]/g, "") : 0]),
    ];
    const csv = rows.map((r) => r.map(csvCell).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `dashboard-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // The charts follow the range, capped at 90 days so the axis stays readable.
  const chartDays = days || 90;
  const newContacts = useMemo(() => dailySeries(scoped.contacts, chartDays, () => 1), [scoped, chartDays]);

  const automation = useMemo(() => {
    const days = lastNDays(Math.min(chartDays, 30));
    const index = new Map(days.map((d) => [d.key, { sent: 0, completed: 0, failed: 0 }]));
    for (const l of scoped.logs) {
      const bucket = index.get(dayKey(l.createdAt));
      if (!bucket) continue;
      if (l.action === "sent") bucket.sent++;
      else if (l.action === "completed") bucket.completed++;
      else if (l.action === "failed") bucket.failed++;
    }
    return days.map((d) => ({ label: d.label, values: index.get(d.key)! }));
  }, [scoped, chartDays]);

  const emailCoverage =
    metrics.contacts > 0
      ? `${Math.round((metrics.withEmail / metrics.contacts) * 100)}%`
      : "—";

  const today = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <div className="p-6">
      <PageHeader
        title={`Welcome back, ${user?.name?.split(" ")[0] ?? ""}`.trim()}
        subtitle={today}
        actions={
          <>
            <button
              onClick={exportCsv}
              className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50"
            >
              <Icon.Download width={16} height={16} className="text-slate-500" />
              Export
            </button>
            <button
              onClick={() => setCustomizing((v) => !v)}
              aria-expanded={customizing}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50"
            >
              Customize
            </button>
            <button
              onClick={load}
              className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50"
            >
              <Icon.Refresh width={16} height={16} className="text-slate-500" />
              Refresh
            </button>
            <Link
              href="/board"
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
            >
              Open board
            </Link>
          </>
        }
      />

      {/* Above the tiles on purpose. The tiles say how much is happening; this
          says what is not working, and that is the thing worth seeing first. */}
      <AttentionStrip />

      {error && (
        <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
      )}

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <select className="input w-40" aria-label="Date range" value={range} onChange={(e) => setRange(e.target.value as RangeKey)}>
          {RANGES.map((r) => (
            <option key={r.key} value={r.key}>{r.label}</option>
          ))}
        </select>
        {team.length > 0 && (
          <select className="input w-48" aria-label="Team member" value={member} onChange={(e) => setMember(e.target.value)}>
            <option value="">Everyone</option>
            <option value="none">Unassigned</option>
            {team.map((t) => (
              <option key={t._id} value={t._id}>{t.name}</option>
            ))}
          </select>
        )}
        <span className="text-xs text-slate-500">
          Counts contacts added and activity in this period{member ? ", for the chosen team member" : ""}.
        </span>
      </div>

      {customizing && (
        <div className="mb-5 rounded-xl border border-slate-200 bg-white p-4">
          <p className="mb-2 text-sm font-medium">Show and order sections</p>
          <ul className="space-y-1.5">
            {layout.order.map((k, i) => {
              const label = SECTIONS.find((x) => x.key === k)!.label;
              const shown = !layout.hidden.includes(k);
              return (
                <li key={k} className="flex items-center gap-2 text-sm">
                  <label className="flex flex-1 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={shown}
                      onChange={(e) =>
                        saveLayout({
                          ...layout,
                          hidden: e.target.checked ? layout.hidden.filter((h) => h !== k) : [...layout.hidden, k],
                        })
                      }
                    />
                    {label}
                  </label>
                  <button disabled={i === 0} onClick={() => move(k, -1)} aria-label={`Move ${label} up`} className="rounded border border-slate-300 px-2 disabled:opacity-30">↑</button>
                  <button disabled={i === layout.order.length - 1} onClick={() => move(k, 1)} aria-label={`Move ${label} down`} className="rounded border border-slate-300 px-2 disabled:opacity-30">↓</button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {loading ? (
        <DashboardSkeleton />
      ) : (
        <div className="flex flex-col">
          <div style={{ order: layout.order.indexOf("pipeline") }} hidden={layout.hidden.includes("pipeline")}>
          <Section title="Pipeline & Contacts">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatTile label="Pipelines" value={metrics.pipelines} icon="Board" tone="blue" />
              <StatTile label={range === "all" ? "Total contacts" : "Contacts added"} value={metrics.contacts} icon="Contacts" tone="violet" />
              <StatTile label="Pipeline value" value={inr(metrics.totalValue)} icon="Money" tone="green" />
              <StatTile
                label="Active automations"
                value={metrics.activeAutomations}
                icon="Sparkle"
                tone="amber"
                badge={metrics.activeAutomations > 0 ? "running" : "idle"}
              />
            </div>
          </Section>
          </div>

          <div style={{ order: layout.order.indexOf("stages") }} hidden={layout.hidden.includes("stages")}>
          <Section title="Where your contacts are">
            <div className="grid gap-4 lg:grid-cols-3">
              <Card
                className="lg:col-span-2"
                title="Contacts by stage"
                subtitle={
                  pipelineFilter
                    ? "In this pipeline's own stage order"
                    : "Across every pipeline, largest first"
                }
                action={
                  <select
                    value={pipelineFilter}
                    onChange={(e) => setPipelineFilter(e.target.value)}
                    aria-label="Filter by pipeline"
                    className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                  >
                    <option value="">All pipelines</option>
                    {pipelineList.map((p) => (
                      <option key={p._id} value={p._id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                }
              >
                <BarList data={byStage} empty="No contacts on the board yet" />
              </Card>

              <Card title="Reachability" subtitle="How many contacts you can actually contact">
                <div className="viz space-y-5">
                  <Meter label="Have an email" value={metrics.withEmail} total={metrics.contacts} />
                  <Meter label="Have a phone number" value={metrics.withPhone} total={metrics.contacts} />
                  <Meter
                    label="In an automation"
                    value={metrics.activeAutomations}
                    total={metrics.contacts}
                    hint="Contacts currently moving through an email sequence."
                  />
                </div>
              </Card>
            </div>
          </Section>
          </div>

          <div style={{ order: layout.order.indexOf("activity") }} hidden={layout.hidden.includes("activity")}>
          <Section title="Activity">
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="New contacts" subtitle={`Last ${chartDays} days`}>
                <AreaTrend data={newContacts} empty={`No contacts added in the last ${chartDays} days`} />
              </Card>

              <Card title="Automation outcomes" subtitle={`Last ${Math.min(chartDays, 30)} days`}>
                <StackedColumns
                  data={automation}
                  series={[
                    { key: "sent", label: "Sent", color: "--viz-s1" },
                    { key: "completed", label: "Completed", color: "--viz-s2" },
                    { key: "failed", label: "Failed", color: "--viz-s3" },
                  ]}
                />
              </Card>
            </div>
          </Section>
          </div>

          <div style={{ order: layout.order.indexOf("email") }} hidden={layout.hidden.includes("email")}>
          <Section title="Email Automation">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatTile label="Emails sent" value={metrics.emailsSent} icon="Send" tone="blue" />
              <StatTile
                label="Sequences completed"
                value={metrics.sequencesCompleted}
                icon="Check"
                tone="green"
              />
              <StatTile
                label="Failed sends"
                value={metrics.emailsFailed}
                icon="Mail"
                tone={metrics.emailsFailed > 0 ? "rose" : "slate"}
                badge={metrics.emailsFailed > 0 ? "needs attention" : "healthy"}
              />
              <StatTile label="Email coverage" value={emailCoverage} icon="Percent" tone="violet" />
            </div>
          </Section>
          </div>

          <div style={{ order: layout.order.indexOf("reach") }} hidden={layout.hidden.includes("reach")}>
          <Section title="Reachability">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatTile label="With email" value={metrics.withEmail} icon="Mail" tone="blue" />
              <StatTile label="With phone" value={metrics.withPhone} icon="Phone" tone="green" />
            </div>
          </Section>
          </div>
        </div>
      )}
    </div>
  );
}

/** Chart card. The .viz class is what scopes the validated --viz-* tokens, so
 *  every chart must sit inside one. */
function Card({
  title,
  subtitle,
  action,
  className = "",
  children,
}: {
  title: string;
  subtitle?: string;
  /** Optional control in the header row, e.g. a filter for this chart only. */
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`viz rounded-xl border border-slate-200 bg-white p-5 ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      {[0, 1].map((row) => (
        <div key={row} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white" />
          ))}
        </div>
      ))}
    </div>
  );
}
