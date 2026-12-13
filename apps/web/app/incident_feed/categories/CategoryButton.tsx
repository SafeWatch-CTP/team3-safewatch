"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, type Ref } from "react";
import { CATEGORY_BY_ID } from "./categories";

// SafeWatch flat category chip, Tailwind-only styling (v3.2+ and v4, no config changes).
// Every class below is a full literal string so Tailwind's scanner can find it.
// Props: category (id), selected, count (optional), href (renders a filter link)
//        or onClick, size: "auto" (default, by viewport width) | "regular" | "compact" | "tight".
// Border: idle border-[1.5px] in the strong color at 55% (…8C), selected border-[2px] full color + glow.
// Long labels ("Uncategorized") auto-fit: the font steps down, then the icon is dropped, never truncated.

type Props = {
  category: string;
  selected?: boolean;
  count?: number;
  href?: string;
  onClick?: () => void;
  size?: "auto" | "regular" | "compact" | "tight";
  className?: string;
  /** Shared auto-fit step, owned by the grid so all chips match. */
  level?: number;
  /** Called when this chip still overflows at `level`. */
  onOverflow?: (next: number) => void;
};

// Each label colour reaches 4.5:1 on its own tint and on the count badge
// (white/70 over the tint). Keep that when changing a hue: these chips are
// text, not decoration (design-system.md).
const COLOR: Record<string, { idle: string; selected: string }> = {
  "all": {
    idle: "bg-[#EDF1FF] text-[#3B5BDB] border-[2px] border-transparent",
    selected: "bg-[#EDF1FF] text-[#3B5BDB] border-[2px] border-[#3B5BDB] shadow-[0_2px_8px_#3B5BDB26]",
  },
  "crime": {
    idle: "bg-[#FDECF2] text-[#CA2961] border-[2px] border-transparent",
    selected: "bg-[#FDECF2] text-[#CA2961] border-[2px] border-[#CA2961] shadow-[0_2px_8px_#CA296126]",
  },
  "fire": {
    idle: "bg-[#FDECEA] text-[#CB2E1E] border-[2px] border-transparent",
    selected: "bg-[#FDECEA] text-[#CB2E1E] border-[2px] border-[#CB2E1E] shadow-[0_2px_8px_#CB2E1E26]",
  },
  "medical": {
    idle: "bg-[#E9F8EF] text-[#277E39] border-[2px] border-transparent",
    selected: "bg-[#E9F8EF] text-[#277E39] border-[2px] border-[#277E39] shadow-[0_2px_8px_#277E3926]",
  },
  "severe-weather": {
    idle: "bg-[#EAF1FE] text-[#1C62E9] border-[2px] border-transparent",
    selected: "bg-[#EAF1FE] text-[#1C62E9] border-[2px] border-[#1C62E9] shadow-[0_2px_8px_#1C62E926]",
  },
  "traffic-hazard": {
    idle: "bg-[#FFF0E3] text-[#BC480A] border-[2px] border-transparent",
    selected: "bg-[#FFF0E3] text-[#BC480A] border-[2px] border-[#BC480A] shadow-[0_2px_8px_#BC480A26]",
  },
  "civil-unrest": {
    idle: "bg-[#E3F7F4] text-[#0B7A6C] border-[2px] border-transparent",
    selected: "bg-[#E3F7F4] text-[#0B7A6C] border-[2px] border-[#0B7A6C] shadow-[0_2px_8px_#0B7A6C26]",
  },
  "other": {
    idle: "bg-[#F3ECFD] text-[#8547D6] border-[2px] border-transparent",
    selected: "bg-[#F3ECFD] text-[#8547D6] border-[2px] border-[#8547D6] shadow-[0_2px_8px_#8547D626]",
  },
  "uncategorized": {
    idle: "bg-[#EEF0F3] text-[#5C6370] border-[2px] border-transparent",
    selected: "bg-[#EEF0F3] text-[#5C6370] border-[2px] border-[#5C6370] shadow-[0_2px_8px_#5C637026]",
  },
};

const BASE =
  "flex w-full min-w-0 items-center justify-center px-[2px] h-[44px] rounded-[15px] border-solid box-border " +
  "font-bold leading-none whitespace-nowrap no-underline cursor-pointer select-none " +
  "transition-[box-shadow,border-color,transform] duration-150 active:scale-[0.97] " +
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B5BDB]";

// Icon + label centered and filling the chip. Narrow screens shrink instead of truncating
// (viewport thresholds match the iPhone app: column >= 106px regular, >= 96px compact, else tight).
const SIZE = {
  auto: {
    text: "text-[14px] min-[344px]:text-[15px] min-[374px]:text-[16px]",
    gap: "gap-[4px] min-[344px]:gap-[5px] min-[374px]:gap-[5px]",
    icon: "w-[16px] h-[16px] min-[344px]:w-[18px] min-[344px]:h-[18px] min-[374px]:w-[19px] min-[374px]:h-[19px]",
    count: "text-[11px] min-[344px]:text-[11.5px] min-[374px]:text-[12px]",
  },
  regular: { text: "text-[16px]", gap: "gap-[5px]", icon: "w-[19px] h-[19px]", count: "text-[12px]" },
  compact: { text: "text-[15px]", gap: "gap-[5px]", icon: "w-[18px] h-[18px]", count: "text-[11.5px]" },
  tight: { text: "text-[14px]", gap: "gap-[4px]", icon: "w-[16px] h-[16px]", count: "text-[11px]" },
};

// Auto-fit steps (literal classes): label font on the label span, "hidden" drops the icon.
const FIT = [
  { label: "", icon: "", gap: "" },
  { label: "text-[15px]", icon: "", gap: "" },
  { label: "text-[14px]", icon: "", gap: "" },
  { label: "text-[13px]", icon: "", gap: "" },
  { label: "text-[12px]", icon: "", gap: "" },
  { label: "text-[11px]", icon: "", gap: "" },
  { label: "text-[12px]", icon: "hidden", gap: "gap-0" },
  { label: "text-[11px]", icon: "hidden", gap: "gap-0" },
  { label: "text-[10px]", icon: "hidden", gap: "gap-0" },
];
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export default function CategoryButton({
  category,
  selected = false,
  count,
  href,
  onClick,
  size = "auto",
  className = "",
  level = 0,
  onOverflow,
}: Props) {
  const c = CATEGORY_BY_ID[category];
  const color = COLOR[category];
  const z = SIZE[size] || SIZE.auto;
  const hostRef = useRef<HTMLElement | null>(null);
  const innerRef = useRef<HTMLSpanElement | null>(null);

  useIsoLayoutEffect(() => {
    const b = hostRef.current;
    const inner = innerRef.current;
    if (!b || !inner || !onOverflow) return;
    if (inner.getBoundingClientRect().width > b.clientWidth - 4 && level < FIT.length - 1) {
      onOverflow(level + 1);
    }
  });

  if (!c || !color) return null;
  const fit = FIT[Math.min(level, FIT.length - 1)];

  const label = count == null ? c.fullLabel : `${c.fullLabel}, ${count}`;
  const chipClass = `${BASE} ${z.text} ${selected ? color.selected : color.idle} ${className}`;

  const body = (
    <span ref={innerRef} className={`inline-flex items-center ${fit.gap || z.gap}`}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 ${z.icon} ${fit.icon}`}>
        <path d={c.path} fill="currentColor" />
      </svg>
      <span className={fit.label}>
        {c.label}
        {count == null ? null : (
            <span
              className={`ml-[5px] inline-block rounded-[6px] bg-white/70 px-[5px] py-[1px] align-[1px] font-bold tabular-nums ${z.count}`}
            >
              {count}
            </span>
          )}
      </span>
    </span>
  );

  // A href makes the chip the real filter control: the choice lives in the URL,
  // so a filtered feed can be linked, reloaded and refreshed (incident-feed spec).
  if (href) {
    return (
      <Link
        ref={hostRef as Ref<HTMLAnchorElement>}
        href={href}
        aria-current={selected ? "true" : undefined}
        aria-label={label}
        className={chipClass}
      >
        {body}
      </Link>
    );
  }

  return (
    <button
      ref={hostRef as Ref<HTMLButtonElement>}
      type="button"
      aria-pressed={selected}
      aria-label={label}
      onClick={onClick}
      className={chipClass}
    >
      {body}
    </button>
  );
}
