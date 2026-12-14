import type {listEmergencyContacts} from '@project/domain';
import {Icon} from '@/components/icon';
import type {ContactFormValues} from './contacts-form';
import {maskPhone, maskedPhoneLabel, relationshipLabel} from './contact-display';

export type Contact = Awaited<ReturnType<typeof listEmergencyContacts>>[number];
export type SelectedContact = ContactFormValues & {id: string};

/**
 * The people, as a card: a heading that counts them, the rows, and a footer
 * line. The rows are one surface with hairlines between them, not a stack of
 * cards — the card is the card (docs/specs/design-system.md).
 *
 * Edit mode tints the row rather than ringing it: the list clips its children
 * so the row is flush with its neighbors, and a ring would be cut off.
 *
 * Every row shares one tint, whatever the relationship and whether or not one
 * is saved. The badge's wording is what separates a sibling from a friend;
 * color separates the list from the page, not the rows from each other. Two
 * earlier versions had color carry the relationship — a hue per value, then
 * two depths — and ADR-0019 records why both were dropped.
 */
const ROW_STYLE = {
    badge: "border-rel-deep/25 bg-rel-tint text-rel-deep",
    avatar: "bg-rel-tint text-rel-deep",
};

function People() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-6 shrink-0" fill="none"
            stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 17.5V19" />
            <circle cx="10" cy="8" r="3.2" />
            <path d="M20 19v-1.5a3.5 3.5 0 0 0-2.6-3.4M15.4 5.2a3.2 3.2 0 0 1 0 5.6" />
        </svg>
    );
}

function ShieldCheck() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4 shrink-0 text-accent">
            <path fill="currentColor" d="M12 2.2 20 5v6.2c0 5-3.4 9.1-8 10.6-4.6-1.5-8-5.6-8-10.6V5z" />
            <path d="m8.4 11.7 2.4 2.5 4.8-5" fill="none" stroke="#fff" strokeWidth="2.2"
                strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    );
}

export function ContactsList({contacts, editMode, onSelect}: {
    contacts: Contact[];
    editMode: boolean;
    onSelect: (contact: SelectedContact) => void;
}) {
    return (
        <div className="flex min-h-0 flex-col lg:max-h-full">
            {/* The eyebrow names what the card is for in the app's voice, the
                way the page's own does above the title. It sits outside the
                card so the card starts at its heading. */}
            <p className="mb-2 flex shrink-0 items-center justify-between gap-3 px-1 font-display text-[13px] font-bold uppercase tracking-[0.18em] text-muted">
                Quick call
                <People />
            </p>

            {/* On a laptop this card is a column of its own and only the rows
                scroll, so the heading and the footer line stay put. On a phone
                the whole screen scrolls and the card is whatever height it
                needs. */}
            <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-[0_8px_30px_rgba(15,23,42,0.06)]">
                <header className="border-b border-border px-3 py-4 sm:px-5">
                    <div className="flex items-center gap-2">
                        <h2 className="font-display text-xl font-semibold text-fg">Your people</h2>
                        {/* The count is a fact about the list, so it sits in
                            the heading rather than in a line of its own. */}
                        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-tint text-xs font-semibold text-accent-deep">
                            {contacts.length}
                        </span>
                    </div>
                    <p className="mt-0.5 text-sm text-muted">A familiar voice, just one tap away.</p>
                </header>

                {contacts.length === 0 ? (
                    <p className="px-3 py-8 text-center text-sm text-muted sm:px-5">
                        No Contacts yet. Press &ldquo;Grow your circle&rdquo; to add one.
                    </p>
                ) : (
                    <ul className="divide-y divide-border lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
                        {contacts.map((contact) => (
                          <li
                            key={contact.id}
                            className={`relative flex min-h-[72px] items-center gap-3 px-3 py-3 text-fg transition-colors sm:px-5 ${editMode ? "bg-tint" : ""}`}
                            >
                            {editMode && (
                                <button
                                    type="button"
                                    onClick={() => onSelect(contact)}
                                    aria-label={`Edit ${contact.firstName} ${contact.lastName}`}
                                    className="absolute inset-0 z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                                />
                            )}
                            <span className={`grid size-11 shrink-0 place-items-center rounded-full text-sm font-semibold font-display ${ROW_STYLE.avatar}`}>
                                {contact.firstName[0]}{contact.lastName[0]}
                            </span>

                            <div className="min-w-0 flex-1 text-left">
                                <p className="truncate text-[15px] font-semibold">{contact.firstName} {contact.lastName}</p>
                                {/* The mask is punctuation: hidden from readers,
                                    with the spoken form beside it. */}
                                <p className="mt-0.5 text-[13px] tabular-nums tracking-wide text-muted">
                                    <span aria-hidden="true" className="tracking-[0.18em]">{maskPhone(contact.phoneNumber)}</span>
                                    <span className="sr-only">{maskedPhoneLabel(contact.phoneNumber)}</span>
                                </p>
                            </div>

                            {contact.relationship && (
                                <span className={`shrink-0 self-center rounded-lg border px-2.5 py-1.5 text-xs font-semibold leading-[1.2] sm:px-3 sm:text-[13px] ${ROW_STYLE.badge}`}>
                                    {relationshipLabel(contact.relationship)}
                                </span>
                            )}

                            {/* The one thing in the row that does anything, so it
                                keeps an edge the avatar and the badge do not have,
                                and fills in on hover: pale all the way across
                                would leave the row with nothing that reads as a
                                control (docs/specs/design-system.md). The
                                transparent border is that edge in forced
                                colours, which drop the ring. */}
                            <a href={`tel:${contact.phoneNumber}`} aria-label={`Call ${contact.firstName}`}
                                className="relative z-20 ml-1 grid size-11 shrink-0 place-items-center rounded-full border border-transparent bg-surface text-accent ring-1 ring-accent/30 shadow-[0_1px_4px_rgba(15,23,42,0.08)] transition hover:bg-linear-to-br hover:from-accent hover:to-accent-deep hover:text-white hover:ring-transparent active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:ml-2">
                                 <Icon src="/icons/phone.png" size={20} />
                            </a>

                          </li>
                        ))}
                    </ul>
                )}

                <p className="flex items-center gap-2 border-t border-border bg-panel/50 px-3 py-3 text-[13px] text-muted sm:px-5">
                    <ShieldCheck /> Keep your circle up to date, just in case.
                </p>
            </section>
        </div>
    );
}
