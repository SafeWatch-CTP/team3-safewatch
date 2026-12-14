/**
 * You are at the center, your contacts around you, as a card: an eyebrow, the
 * ring, a line about it, and whatever action the screen passes in as children
 * (the button that adds somebody). Presentational only: it reads the same
 * contacts the list beside it reads, and nothing here can change one.
 *
 * The rings are borders on 2 absolutely positioned circles rather than an
 * SVG, so they take the palette's tokens and need no viewBox calculations.
 * The spokes do need one, so they get their own fixed-size, centered SVG
 * whose units are the same pixels orbitSeats hands back.
 *
 * Seats are placed in pixels, so the ring is one fixed size. A laptop has
 * room for a bigger one, and scaling it there is how it gets one without a
 * second set of numbers to keep honest: every clearance in orbit-seats.ts
 * scales with it. The matching margin is what a transform cannot do, since
 * it leaves the box's laid-out height alone.
 *
 * Behavior: docs/specs/contact-management.md
 */

import type {ReactNode} from 'react';
import type {Contact} from './contacts-list';
import {relationshipLabel} from './contact-display';
import {initials, orbitSeats} from './orbit-seats'

function ShieldCheck() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-6">
            <path fill="currentColor" d="M12 2.2 20 5v6.3c0 4.9-3.3 9.1-8 10.5-4.7-1.4-8-5.6-8-10.5V5z" />
            <path d="m8.6 12.1 2.4 2.4 4.4-4.4" fill="none" stroke="#3658e7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    );
}

export function ContactsOrbit({contacts, children}: {contacts: Contact[]; children?: ReactNode}) {
    const seats = orbitSeats(contacts);

    if (seats.length === 0) return null;

    return (
        <section className="flex flex-col rounded-2xl border border-white/70 bg-surface/35 px-3 py-4 shadow-[0_8px_30px_rgba(15,23,42,0.05)] lg:h-full lg:px-5 lg:py-5" aria-label="Your safety circle">
            {/* aria-hidden: the ring repeats the first three people of the
                list beside it, so a screen reader would read them twice. The
                count under it still says how many there are. */}
            <div aria-hidden="true" className="relative mx-auto grid h-[296px] w-full max-w-80 place-items-center lg:my-auto lg:scale-125">
                {/* Spokes, under everything: both ends are covered by the shapes they join */}
                <svg aria-hidden="true" viewBox="-148 -148 296 296" className="absolute size-[296px] text-accent/30">
                    {seats.map(({contact, x, y}) => (
                        <line key={contact.id} x1="0" y1="0" x2={x} y2={y} stroke="currentColor" strokeWidth="1.5" />
                    ))}
                </svg>

                <div aria-hidden="true" className="absolute size-[212px] rounded-full border border-accent/20" />
                <div aria-hidden="true" className="absolute size-[140px] rounded-full border border-dashed border-accent/25" />

                {/* You */}
                <div className="absolute grid size-18 place-items-center gap-0.5 rounded-[22px] bg-linear-to-br from-accent to-accent-deep text-white shadow-[0_8px_22px_rgba(54,88,231,0.38)] ring-[6px] ring-white/60">
                    <ShieldCheck />
                    <span className="font-display text-[12px] font-semibold">You</span>
                </div>

                {seats.map(({contact, x, y}, i) => (
                    <div
                        key={contact.id}
                        style={{transform: `translate(${x}px, ${y}px)`, animationDelay: `${120 + i * 70}ms`}}
                        className="absolute flex w-20 animate-pop-in flex-col items-center gap-0.5"
                    >
                        <span className="grid size-14 place-items-center rounded-full bg-tint text-sm font-semibold font-display text-accent shadow-[0_2px_10px_rgba(54,88,231,0.18)] ring-4 ring-white/70">
                            {initials(contact)}
                        </span>
                        <strong className="max-w-full truncate text-[11px] font-semibold text-fg">{contact.firstName}</strong>
                        {contact.relationship && (
                            <small className="text-[11px] text-muted">{relationshipLabel(contact.relationship)}</small>
                        )}
                    </div>
                ))}
            </div>

            <p className="mt-2 text-center text-sm text-muted">
                <strong className="block text-base text-fg">Your people are your superpower.</strong>
                {contacts.length === 1
                    ? "One familiar voice. Always within reach."
                    : `${contacts.length} familiar voices. Always within reach.`}
            </p>

            {children}
        </section>
    );
}
