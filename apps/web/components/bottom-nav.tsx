"use client";
import type {ReactNode} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {Icon} from './icon';
import {SosButton} from './sos-button';


export function BottomNav({logout}: {logout?: ReactNode}) {
    const icons = [
        {href: "/", label: "Home", icon: "/icons/house.png"},
        {href: "/incident_feed", label: "Feed", icon: "/icons/feed.png"},
        {href: "/alerts", label: "Alerts", icon: "/icons/bell.png"},
        {href: "/contacts", label: "Contacts", icon: "/icons/contact.png"}
    ]
    
    const pathname = usePathname();
    
    return (
        // Opaque, but a gradient rather than a flat fill, with a 1px white
        // inset shadow for the top edge highlight — an inset shadow instead of
        // a border-t so the highlight follows the full rounded edge.
        // A dock along the bottom on phones; from md a rail down the left,
        // full height and flush to the window's edge, with its tabs as rows
        // (docs/specs/design-system.md, "The page shell"). The grid placement
        // that puts SOS in the dock's middle is inert in the rail's flex column,
        // so there SOS falls to the foot in DOM order. In a viewport too short
        // for the whole rail (a phone held landscape) the rail scrolls, so SOS
        // is never pushed off the bottom of a fixed element.
        // data-map-overlay: the home map pans a focused pin or an open popup
        // clear of the nav (docs/specs/incidents/incident-map.md).
        <nav data-map-overlay aria-label= "Primary" className= "fixed bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-1.5rem)] max-w-[369px] md:inset-y-0 md:left-0 md:translate-x-0 md:w-40 md:max-w-none md:px-3 md:py-6 md:overflow-y-auto md:overscroll-contain rounded-[22px] md:rounded-none bg-linear-to-b from-accent-deep to-nav-deep px-2 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_8px_28px_rgba(16,48,127,0.45)] md:shadow-[8px_0_28px_rgba(16,48,127,0.18)]">
            <ul className = "grid grid-cols-5 items-center md:flex md:min-h-full md:flex-col md:items-stretch md:gap-1">
                  {/* Desktop rail only (768px and up): links to the home map. The phone dock has no logo. */}
                  <li className="hidden md:block md:mb-4">
                      <Link
                          href="/"
                          aria-label="SafeWatch home"
                          className="flex items-center gap-2.5 rounded-2xl px-2.5 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white md:hover:bg-white/10"
                      >
                          <img src="/logo.svg" alt="" aria-hidden="true" width={32} height={32} className="size-8 shrink-0 rounded-lg" />
                          <span className="font-display text-[15px] font-bold tracking-tight text-white">SafeWatch</span>
                      </Link>
                  </li>
                {icons.map((item, i) => {
                    const isActive = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
                    return (
                        <li key= {item.href} className={i === 2 ? "col-start-4" : ""}>
                            <Link
                                href= {item.href}
                                aria-current={isActive ? "page": undefined}
                                className={`flex flex-col items-center gap-0.5 rounded-xl px-1.5 py-1 text-[11px] font-medium tracking-wide focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white md:flex-row md:gap-3 md:rounded-2xl md:px-3.5 md:py-3 md:text-[15px] ${isActive ? "bg-white/15 font-semibold text-white": "text-white/80 md:hover:bg-white/10 md:hover:text-white"}`}>
                                <Icon src={item.icon} size={22} />
                                <span className="whitespace-nowrap">{item.label}</span>
                            </Link>
                        </li>
                    );
                })}
                {/* The caption belongs to the rail only: on the dock the
                    button sits between two tabs with no room under it. */}
                <li className="col-start-3 row-start-1 flex flex-col items-center gap-2 md:mt-auto md:pt-6">
                    <SosButton />
                    <span aria-hidden="true" className="hidden text-[13px] font-medium text-white/75 md:block">
                        Emergency help
                    </span>
                </li>
                {/* The rail only. The dock is a five-column grid with SOS in
                    the middle and no room for a sixth item, so on a phone
                    sign-out stays under the contacts list. Rendered from the
                    layout rather than imported: this is a client component,
                    and sign-out is a server action. */}
                {logout && (
                    <li className="hidden md:block md:mt-4 md:border-t md:border-white/15 md:pt-4">
                        {logout}
                    </li>
                )}
            </ul>
        </nav>    
    );
}
