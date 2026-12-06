"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAsk } from "@/components/PromptProvider";
import { type ContactFilter, EMPTY_FILTER, activeFilterCount } from "@/lib/contactFilters";
import type { ContactGroup } from "@/lib/types";

/** The account's saved contact groups. */
export function useContactGroups() {
  const [groups, setGroups] = useState<ContactGroup[]>([]);
  const reload = useCallback(async () => {
    try {
      setGroups(await api<ContactGroup[]>("/contact-groups"));
    } catch {
      setGroups([]);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(reload, 0);
    return () => clearTimeout(t);
  }, [reload]);
  return { groups, reload };
}

/** A group's saved filter, with any field it predates filled with "off". */
export function groupFilter(g: ContactGroup): ContactFilter {
  return { ...EMPTY_FILTER, ...g.filter };
}

/*
Contact groups on the Contacts page: pick one to apply its filters, save the
current filters as a new group, or delete the one in use.
*/
export function ContactGroupPicker({
  filter,
  onApply,
}: {
  filter: ContactFilter;
  onApply: (f: ContactFilter) => void;
}) {
  const { groups, reload } = useContactGroups();
  const [current, setCurrent] = useState("");
  const [error, setError] = useState("");
  const ask = useAsk();

  // Only filters that narrow the list are worth saving; search is too.
  const savable = activeFilterCount(filter) > 0 || filter.search.trim() !== "";

  async function save() {
    const name = await ask({ title: "Save as a group", label: "Group name", placeholder: "e.g. Hot leads", confirmLabel: "Save group", required: true });
    if (!name) return;
    setError("");
    try {
      const g = await api<ContactGroup>("/contact-groups", { method: "POST", body: { name, filter } });
      await reload();
      setCurrent(g._id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the group");
    }
  }

  async function remove() {
    const g = groups.find((x) => x._id === current);
    if (!g || !confirm(`Delete the group "${g.name}"? Its contacts are not affected.`)) return;
    try {
      await api(`/contact-groups/${g._id}`, { method: "DELETE" });
      setCurrent("");
      onApply(EMPTY_FILTER);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the group");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
        aria-label="Contact group"
        value={current}
        onChange={(e) => {
          setCurrent(e.target.value);
          const g = groups.find((x) => x._id === e.target.value);
          onApply(g ? groupFilter(g) : EMPTY_FILTER);
        }}
      >
        <option value="">All contacts</option>
        {groups.map((g) => (
          <option key={g._id} value={g._id}>{g.name}</option>
        ))}
      </select>
      {savable && !current && (
        <button onClick={save} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm hover:bg-slate-50">
          Save as group
        </button>
      )}
      {current && (
        <button onClick={remove} className="rounded-lg px-2 py-1.5 text-sm text-slate-500 hover:bg-rose-50 hover:text-rose-600">
          Delete group
        </button>
      )}
      {error && <span className="text-sm text-rose-700">{error}</span>}
    </div>
  );
}
