"use client";
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {Icon} from './icon';
import {SosButton} from './sos-button';


export function BottomNav() {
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
        // A dock along the bottom on phones; from md a rail down the left
        // (docs/specs/design-system.md, "The page shell"). The grid placement
        // that puts SOS in the dock's middle is inert in the rail's flex column,
        // so there SOS falls to the foot in DOM order. In a viewport too short
        // for the whole rail (a phone held landscape) the rail scrolls, so SOS
        // is never pushed off the bottom of a fixed element.
        <nav aria-label= "Primary" className= "fixed bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-1.5rem)] max-w-[369px] md:top-3 md:left-3 md:translate-x-0 md:w-24 md:max-w-none md:py-4 md:overflow-y-auto md:overscroll-contain rounded-[22px] bg-linear-to-b from-accent-deep to-nav-deep px-2 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_8px_28px_rgba(16,48,127,0.45)]">
            <ul className = "grid grid-cols-5 items-center md:flex md:min-h-full md:flex-col md:items-stretch md:gap-2">
                {icons.map((item, i) => {
                    const isActive = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
                    return (
                        <li key= {item.href} className={i === 2 ? "col-start-4" : ""}>
                            <Link
                                href= {item.href}
                                aria-current={isActive ? "page": undefined}
                                className={`flex flex-col items-center gap-0.5 rounded-xl px-1.5 py-1 md:py-2.5 text-[11px] font-medium tracking-wide focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${isActive ? "bg-white/15 font-semibold text-white": "text-white/80"}`}>
                                <Icon src={item.icon} size={22} />
                                <span className="whitespace-nowrap">{item.label}</span>
                            </Link>
                        </li>
                    );
                })}
                <li className="col-start-3 row-start-1 flex justify-center md:mt-auto">
                    <SosButton />
                </li>
            </ul>
        </nav>    
    );
}
