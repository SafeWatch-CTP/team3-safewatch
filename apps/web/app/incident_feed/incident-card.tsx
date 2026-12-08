"use client";

import { useState } from "react";

type Update = { label: string; at: string | Date };

export type IncidentCardProps = {
  title: string;
  category: string;        // e.g. "fire", "severe-weather"
  categoryLabel: string;   // e.g. "Severe weather"
  severity: "low" | "medium" | "high";
  location: string;
  createdAt: string | Date;
  summary?: string | null;     // AI summary later
  description?: string | null; // used until the AI summary exists
  reportCount?: number;
  active?: boolean;
  updates?: Update[];          // optional timeline
};

const SEVERITY = {
  low: "bg-[#EAF1FE] text-[#2F6FEB]",
  medium: "bg-[#FFF6E0] text-[#B26A00]",
  high: "bg-[#FDECEA] text-[#E03E2D]",
};

function timeAgo(d: string | Date) {
  const mins = Math.max(1, Math.round((Date.now() - new Date(d).getTime()) / 60000));
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr${hrs > 1 ? "s" : ""} ago`;
  const days = Math.round(hrs / 24);
  return `${days} day${days > 1 ? "s" : ""} ago`;
}

export function IncidentCard(p: IncidentCardProps) {
  const [open, setOpen] = useState(false);
  const text = p.summary || p.description;

  return (
    <button
      type="button"
      onClick={() => setOpen(!open)}
      aria-expanded={open}
      className={`w-full rounded-2xl border border-[#E5E5EA] bg-white p-4 text-left shadow-[0_1px_3px_rgba(0,0,0,0.06)] transition ${p.active === false ? "opacity-60" : ""}`}
    >
      <div className="flex gap-3">
        <img src={`/icons/${p.category}.png`} alt="" className="h-12 w-12 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-semibold text-[#8E8E93]">
              {p.active !== false && <span className="mr-1 inline-block h-2 w-2 rounded-full bg-[#E03E2D]" />}
              {p.active !== false ? "Live · " : ""}{p.categoryLabel}
            </p>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold capitalize ${SEVERITY[p.severity]}`}>
              {p.severity}
            </span>
          </div>
          <h3 className="mt-1 text-[17px] font-bold leading-snug text-[#1A1A1C]">{p.title}</h3>
        </div>
      </div>

      {text && (
        <p className={`mt-3 text-[15px] leading-6 text-[#3A3A3C] ${open ? "" : "line-clamp-3"}`}>{text}</p>
      )}

      <p className="mt-3 text-[13px] text-[#8E8E93]">📍 {p.location}</p>
      <p className="mt-0.5 text-[13px] text-[#8E8E93]">
        {timeAgo(p.createdAt)}
        {p.reportCount ? ` · ${p.reportCount} report${p.reportCount > 1 ? "s" : ""}` : ""}
      </p>

      {open && p.updates && p.updates.length > 0 && (
        <ol className="mt-4 space-y-3 border-l-2 border-[#E5E5EA] pl-4">
          {p.updates.map((u, i) => (
            <li key={i} className="relative">
              <span className="absolute -left-[23px] top-1.5 h-3 w-3 rounded-full bg-[#3B5BDB]" />
              <p className="text-sm font-semibold text-[#1A1A1C]">{u.label}</p>
              <p className="text-xs text-[#8E8E93]">{timeAgo(u.at)}</p>
            </li>
          ))}
        </ol>
      )}
    </button>
  );
}