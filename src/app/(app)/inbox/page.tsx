"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { Icon } from "@/components/icons";
import type { Conversation, InboxMessage, InboxThread, WabaTemplate } from "@/lib/types";

/*
WhatsApp conversations: the list on the left, one thread on the right.

Polled rather than pushed: a new message shows within about ten seconds, which
is enough for a sales inbox and needs no socket server.
*/
// ponytail: polling every 10s; a push channel if conversations need to feel live.
const POLL_MS = 10_000;

const time = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};

export default function InboxPage() {
  const [list, setList] = useState<Conversation[] | null>(null);
  const [q, setQ] = useState("");
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState("");

  const loadList = useCallback(async () => {
    try {
      const r = await api<{ conversations: Conversation[] }>(`/inbox${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`);
      setList(r.conversations);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load conversations");
    }
  }, [q]);

  useEffect(() => {
    const t = setTimeout(loadList, 250);
    const i = setInterval(loadList, POLL_MS);
    return () => {
      clearTimeout(t);
      clearInterval(i);
    };
  }, [loadList]);

  const shown = (list ?? []).filter((c) => !onlyUnread || c.unread > 0);

  return (
    <div className="flex h-[calc(100vh-56px)] flex-col p-4 sm:p-6">
      <h1 className="mb-3 text-xl font-semibold">Inbox</h1>
      {error && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      <div className="flex min-h-0 flex-1 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {/* Conversation list: full width on a phone until one is opened. */}
        <aside className={`${open ? "hidden md:flex" : "flex"} w-full flex-col border-r border-slate-200 md:w-80`}>
          <div className="space-y-2 border-b border-slate-200 p-3">
            <label className="relative block">
              <Icon.Search width={16} height={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input className="input w-full pl-9" placeholder="Search name or number" aria-label="Search conversations" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input type="checkbox" checked={onlyUnread} onChange={(e) => setOnlyUnread(e.target.checked)} />
              Unread only
            </label>
          </div>
          <ul className="flex-1 divide-y divide-slate-100 overflow-y-auto">
            {!list && <li className="p-4 text-sm text-slate-500">Loading…</li>}
            {list && shown.length === 0 && (
              <li className="p-6 text-center text-sm text-slate-500">
                {list.length === 0 ? (
                  <>
                    No conversations yet. Messages appear here once your WhatsApp webhook is set up:{" "}
                    <Link href="/waba" className="underline">see the WhatsApp page</Link>.
                  </>
                ) : (
                  "Nothing matches."
                )}
              </li>
            )}
            {shown.map((c) => (
              <li key={c.cardId}>
                <button
                  onClick={() => setOpen(c.cardId)}
                  className={`flex w-full gap-3 px-3 py-3 text-left hover:bg-slate-50 ${open === c.cardId ? "bg-blue-50" : ""}`}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-200 text-sm font-semibold text-slate-600">
                    {(c.name || "?").slice(0, 1).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className={`truncate text-sm ${c.unread ? "font-semibold" : "font-medium"}`}>{c.name}</span>
                      <span className="ml-auto shrink-0 text-xs text-slate-400">{time(c.lastAt)}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className={`truncate text-xs ${c.unread ? "text-slate-800" : "text-slate-500"}`}>
                        {c.lastDirection === "out" && "You: "}
                        {c.lastText}
                      </span>
                      {c.unread > 0 && (
                        <span className="ml-auto shrink-0 rounded-full bg-emerald-600 px-1.5 text-[11px] font-semibold text-white" aria-label={`${c.unread} unread`}>
                          {c.unread}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section className={`${open ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col`}>
          {open ? (
            <Thread key={open} cardId={open} onBack={() => setOpen(null)} onChanged={loadList} />
          ) : (
            <div className="m-auto p-6 text-center text-sm text-slate-500">Pick a conversation to read and reply.</div>
          )}
        </section>
      </div>
    </div>
  );
}

function Thread({ cardId, onBack, onChanged }: { cardId: string; onBack: () => void; onChanged: () => void }) {
  const [t, setT] = useState<InboxThread | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);

  const load = useCallback(async () => {
    try {
      const r = await api<InboxThread>(`/inbox/${cardId}`);
      setT(r);
      if (r.messages.some((m) => m.direction === "in" && !m.readAt)) {
        await api(`/inbox/${cardId}/read`, { method: "POST" }).catch(() => undefined);
        onChanged();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load this conversation");
    }
  }, [cardId, onChanged]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const i = setInterval(load, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(i);
    };
  }, [load]);

  // Scroll to the newest message when one arrives, not on every poll.
  useEffect(() => {
    const n = t?.messages.length ?? 0;
    if (n !== lastCount.current) {
      lastCount.current = n;
      bottom.current?.scrollIntoView({ block: "end" });
    }
  }, [t]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError("");
    try {
      const m = await api<InboxMessage>(`/inbox/${cardId}/reply`, { method: "POST", body: { text } });
      setText("");
      if (m.status === "simulated") setNotice("Simulated only: the server is in WhatsApp dry-run mode, so nothing was delivered.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send");
    } finally {
      setBusy(false);
    }
  }

  if (!t) return <p className="m-auto text-sm text-slate-500">{error || "Loading…"}</p>;

  return (
    <>
      <header className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
        <button onClick={onBack} className="rounded p-1 text-slate-500 hover:bg-slate-100 md:hidden" aria-label="Back to conversations">
          ‹
        </button>
        <div className="min-w-0">
          <p className="truncate font-medium">{t.contact.name}</p>
          <p className="text-xs text-slate-500">{t.contact.phone}</p>
        </div>
        <span
          className={`ml-auto rounded-md border px-2 py-0.5 text-xs ${t.windowOpen ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-50 text-slate-600"}`}
          title="WhatsApp allows free-text replies for 24 hours after the contact's last message"
        >
          {t.windowOpen && t.windowClosesAt
            ? `Reply window open until ${new Date(t.windowClosesAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`
            : "Reply window closed"}
        </span>
      </header>

      <div className="flex-1 space-y-2 overflow-y-auto bg-slate-50 px-4 py-4">
        {t.messages.length === 0 && <p className="text-center text-sm text-slate-500">No messages yet.</p>}
        {t.messages.map((m) => (
          <div key={m._id} className={`flex ${m.direction === "out" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm ${m.direction === "out" ? "rounded-br-sm bg-emerald-100 text-slate-900" : "rounded-bl-sm bg-white text-slate-900"}`}
            >
              {m.templateName && <p className="mb-0.5 text-[11px] font-medium text-emerald-800">Template · {m.templateName}</p>}
              <p className="whitespace-pre-wrap break-words">{m.text}</p>
              <p className="mt-0.5 text-right text-[11px] text-slate-500">
                {time(m.createdAt)}
                {m.direction === "out" && <> · {statusLabel(m.status)}</>}
              </p>
              {m.status === "failed" && m.error && <p className="text-[11px] text-rose-700">{m.error}</p>}
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>

      <div className="border-t border-slate-200 p-3">
        {error && <p className="mb-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        {notice && <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{notice}</p>}
        {t.windowOpen ? (
          <form onSubmit={send} className="flex gap-2">
            <textarea
              className="input min-h-[42px] flex-1 resize-none"
              rows={1}
              placeholder="Type a reply"
              aria-label="Reply"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <button disabled={busy || !text.trim()} className="rounded-lg bg-emerald-600 px-4 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">
              {busy ? "Sending…" : "Send"}
            </button>
          </form>
        ) : (
          <TemplateSender cardId={cardId} onSent={load} />
        )}
      </div>
    </>
  );
}

function statusLabel(s?: InboxMessage["status"]) {
  switch (s) {
    case "read":
      return "✓✓ Read";
    case "delivered":
      return "✓✓ Delivered";
    case "failed":
      return "Failed";
    case "simulated":
      return "Simulated";
    default:
      return "✓ Sent";
  }
}

/** Outside the 24-hour window WhatsApp allows only an approved template. */
function TemplateSender({ cardId, onSent }: { cardId: string; onSent: () => void }) {
  const [templates, setTemplates] = useState<WabaTemplate[] | null>(null);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    api<WabaTemplate[]>("/waba")
      .then((all) => setTemplates(all.filter((x) => x.status === "APPROVED")))
      .catch(() => setTemplates([]));
  }, []);

  async function send() {
    setBusy(true);
    setMsg("");
    try {
      const r = await api<{ message: string }>(`/waba/${pick}/send-test`, { method: "POST", body: { cardId } });
      setMsg(r.message);
      onSent();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not send");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-600">
        It has been more than 24 hours since this contact last wrote, so WhatsApp only allows an approved template. Once
        they reply, you can type freely again.
      </p>
      {templates && templates.length === 0 ? (
        <p className="text-sm text-slate-500">
          No approved templates. <Link href="/waba" className="underline">Create one</Link>.
        </p>
      ) : (
        <div className="flex gap-2">
          <select className="input flex-1" aria-label="Template" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Choose an approved template…</option>
            {(templates ?? []).map((x) => (
              <option key={x._id} value={x._id}>{x.name}</option>
            ))}
          </select>
          <button disabled={!pick || busy} onClick={send} className="rounded-lg bg-emerald-600 px-4 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">
            {busy ? "Sending…" : "Send template"}
          </button>
        </div>
      )}
      {msg && <p className="text-xs text-slate-600">{msg}</p>}
    </div>
  );
}
