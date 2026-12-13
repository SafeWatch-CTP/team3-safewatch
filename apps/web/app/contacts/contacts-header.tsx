/**
 * This file holds the following components:
 *  - The page's eyebrow, title and description
 *  - The edit contacts button
 *
 * The eyebrow sits above a rule, away from the title, because it names the
 * screen in the app's voice rather than labeling the heading: "Safety Circle"
 * does not say what the list is for, and the subtitle under it does.
 *
 * The title is one line, black, with the period in blue. Adding and editing a
 * contact happen in a bottom sheet, which carries its own title, so this one
 * never changes.
 *
 * The edit control is a toggle button, so aria-pressed carries the state and
 * the accessible name stays put. It is 40px, matching the rows' call buttons
 * rather than the 44px touch minimum: a 44px pill outweighs the title it sits
 * beside, and this is a secondary control.
 */

import {Icon} from '@/components/icon';

function ShieldCheck() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[1.15em] shrink-0" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 2.7 19.3 5.4v6c0 4.6-3.1 8.5-7.3 9.9-4.2-1.4-7.3-5.3-7.3-9.9v-6z" />
            <path d="m9 11.8 2.2 2.2 3.9-4" />
        </svg>
    );
}

export function ContactsHeader({editMode, onEdit}: {editMode: boolean; onEdit: () => void}) {
    return (
        <header className="shrink-0">
            <p className="flex items-center gap-2 font-display text-[13px] font-bold uppercase tracking-[0.18em] text-accent lg:text-[15px]">
                <ShieldCheck /> Your trusted people
            </p>
            {/* The rule separates the eyebrow from a title that sits beside an
                Edit button. A phone has neither the width for that row nor the
                height to spend on a divider. */}
            <hr className="mt-2 hidden border-0 border-t border-accent/25 md:block" />

            {/* The button lines up with the title itself, not with the title
                and its subtitle: aligned to the top of the row, at 36px it
                centers on a 34px line of "Safety Circle". */}
            <div className="mt-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="font-display text-[32px] font-extrabold leading-[1.05] tracking-tight text-fg lg:text-[40px]">
                        Safety Circle<span className="text-accent">.</span>
                    </h1>
                    <p className="mt-1 text-sm text-muted lg:text-base">A little circle. A lot of peace of mind.</p>
                </div>

                {/* The visible text swaps Edit circle/Done, so the accessible
                    name is pinned: a name that changes alongside aria-pressed
                    announces as "Done, pressed" — the opposite of the truth. */}
                <button
                    type="button"
                    onClick={onEdit}
                    aria-pressed={editMode}
                    aria-label="Edit contacts"
                    className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:h-11 md:gap-2 md:px-4 md:text-sm lg:px-5 ${editMode ? "border-transparent bg-linear-to-r from-accent to-accent-deep text-white" : "border-border bg-surface text-accent shadow-[0_2px_10px_rgba(15,23,42,0.06)] hover:bg-tint"}`}
                >
                    <Icon src="/icons/user-pen.png" size={16} />
                    {editMode ? "Done" : "Edit circle"}
                </button>
            </div>
        </header>
    )
}
