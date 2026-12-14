"use client";

/**
 * This file holds the contacts screen's shell.
 *  - Owns which sheet is open, and the list's edit mode (needs "use client").
 *  - Shows the page header, then the ring, the list, and the button that
 *    grows the circle.
 *
 * Adding and editing a contact both happen in one bottom sheet rather than on
 * a second tab: the screen has one job, showing the circle, and the form is
 * something you come back from. BottomSheet also hardcodes the id its title
 * uses, so two of them mounted at once would repeat that id in the DOM —
 * hence one sheet whose contents switch.
 *
 * Behavior: docs/specs/contact-management.md
 */

import {useEffect, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {ContactForm} from './contacts-form'
import {ContactsHeader} from './contacts-header';
import {ContactsList} from './contacts-list';
import type {Contact, SelectedContact} from './contacts-list';
import {BottomSheet} from '@/components/bottom-sheet';
import {ContactsOrbit} from './contacts-orbit';

// Which form the sheet is holding, if any.
type Sheet = {kind: 'add'} | {kind: 'edit'; contact: SelectedContact};

export function ContactsToggle({contacts, footer}: {contacts: Contact[]; footer?: ReactNode}) {
    const [editMode, setEditMode] = useState(false);
    const [sheet, setSheet] = useState<Sheet | null>(null);
    const [announcement, setAnnouncement] = useState('');
    const editButton = useRef<HTMLButtonElement>(null);
    const focusEdit = useRef(false);

    // Closing always leaves edit mode too: the sheet is only reachable from a
    // row while editing, and staying in edit mode after saving leaves the
    // list tinted with nothing left to do.
    //
    // The dialog hands focus back to the row that opened it, but leaving edit
    // mode replaces that row (and a delete removes it), so focus moves to
    // Edit instead, and the result is said aloud.
    function closeSheet(result: string) {
        setSheet(null);
        setEditMode(false);
        // Cleared first: a second "Contact saved" is the same text, and a
        // live region only speaks when its contents change.
        setAnnouncement('');
        window.setTimeout(() => setAnnouncement(result), 50);
        focusEdit.current = true;
    }

    // Runs after BottomSheet's own effect has closed the dialog.
    useEffect(() => {
        if (sheet === null && focusEdit.current) {
            focusEdit.current = false;
            editButton.current?.focus();
        }
    }, [sheet]);

    const addButton = (
        <button
            type="button"
            onClick={() => setSheet({kind: 'add'})}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-linear-to-r from-accent to-accent-deep px-4 py-3.5 text-sm font-semibold text-white shadow-[0_2px_8px_rgba(54,88,231,0.3)] transition hover:brightness-110 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
            <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4" fill="currentColor">
                <path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z" />
            </svg>
            Grow your circle
        </button>
    );

    return (
        <div>
            <BottomSheet
                open={sheet !== null}
                onClose={() => setSheet(null)}
                title={sheet?.kind === 'add'
                    ? (
                          <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
                              <img src="/logo.svg" alt="" aria-hidden="true" width={28} height={28} className="size-7 shrink-0 rounded-lg" />
                              <span><span className="text-accent">New</span> <span className="font-light text-fg">Contact</span></span>
                          </span>
                      )
                    : <><span className="text-accent">Edit</span> <span className="font-light text-fg">Contact</span></>}
            >
                {sheet?.kind === 'add' && <ContactForm key="add" onSaved={() => closeSheet('Contact added')} />}
                {sheet?.kind === 'edit' && (
                    <ContactForm
                        key={sheet.contact.id}
                        initial={sheet.contact}
                        onSaved={() => closeSheet('Contact saved')}
                        onDeleted={() => closeSheet('Contact removed')}
                    />
                )}
            </BottomSheet>
            {/* 5.5rem is the vertical padding this panel sits inside from
                md up: pt-10 + pb-10 on body, pt-2 on main. Change any of
                those and change this. Below md the panel is h-dvh and runs
                under the nav dock instead, which is what pb-24 is for.

                The panel is a fixed-height flex column so the header holds
                still and only the content below it scrolls — at twenty
                contacts, Edit would otherwise scroll off the top.

                Under 30rem of height (a phone held sideways, 400% zoom) that
                trade fails: the header alone can fill the screen and leave
                the list no height at all. There the panel grows to fit and
                the page scrolls instead (contact-management.md). The !
                outranks the md and lg heights above. */}
            <div className="-mx-6 -mt-12 flex h-dvh flex-col gap-3 border-b border-white/70 bg-panel/70 px-2 pt-4 pb-24 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_8px_32px_rgba(54,88,231,0.15)] backdrop-blur-2xl backdrop-saturate-125 md:-mx-2 md:mt-0 md:h-[calc(100dvh-5.5rem)] md:gap-5 md:rounded-3xl md:border md:p-4 lg:mx-0 lg:h-dvh lg:rounded-none lg:border-x-0 lg:border-t-0 lg:px-6 lg:py-5 [@media(max-height:30rem)]:h-auto! [@media(max-height:30rem)]:min-h-dvh">
                <ContactsHeader
                    editMode={editMode}
                    onEdit={() => setEditMode(!editMode)}
                    editButton={editButton}
                />
                {/* On the page from the first render, so a change is announced. */}
                <p role="status" className="sr-only">{announcement}</p>

                {/* min-h-0 is what lets a flex child actually scroll: without
                    it the child's content sets a floor and the panel grows
                    instead of the list scrolling.

                    A phone stacks the two cards and scrolls them together. A
                    laptop has width the phone does not, so from lg they sit
                    side by side, the circle to the left and the people to the
                    right. The circle card fills the panel's height; the
                    people card stops after its footer and scrolls its rows
                    inside itself.

                    -mx-1 px-1 pb-1: a scroller clips what overflows it, and
                    the full-width Log out and "Grow your circle" draw their
                    focus outline 4px outside themselves. */}
                <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-1 lg:grid lg:grid-cols-[23rem_minmax(0,1fr)] lg:gap-6 lg:overflow-hidden [@media(max-height:30rem)]:flex-none! [@media(max-height:30rem)]:overflow-visible!">
                    {/* Hidden in edit mode: that mode is for working through
                        the rows you have, not adding another. With no contacts
                        there is no ring to put the button in, so it stands on
                        its own — it is the only way to add the first one. */}
                    {!editMode && (
                        <div className="lg:col-start-1 lg:h-full">
                            {contacts.length > 0
                                ? <ContactsOrbit contacts={contacts}>{addButton}</ContactsOrbit>
                                : addButton}
                        </div>
                    )}

                    {/* In edit mode there is no circle card, so the people
                        take the whole width rather than sitting beside an
                        empty column. */}
                    <div className={`mt-4 lg:mt-0 lg:row-start-1 lg:min-h-0 lg:max-h-full lg:self-start ${editMode ? "lg:col-start-1 lg:col-span-2" : "lg:col-start-2"}`}>
                        <ContactsList
                            contacts={contacts}
                            editMode={editMode}
                            onSelect={(contact) => setSheet({kind: 'edit', contact})}
                        />

                        {/* Log out sits under the people, never under a form:
                            the form is a sheet over this screen, so nothing
                            puts it within a thumb's reach of Save. */}
                        {footer && <div className="mt-4 shrink-0">{footer}</div>}
                    </div>
                </div>
            </div>
        </div>
    );
}
