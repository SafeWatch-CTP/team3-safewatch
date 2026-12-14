"use client";

/**
 * A panel that slides up from the bottom of the screen.
 * Built on <dialog> + showModal(), which provides the dimmed backdrop,
 * Escape to close, and keeps keyboard focus inside the sheet.
 * Tapping the dimmed area outside the sheet also closes it.
 */

import {useEffect, useRef} from 'react';
import type {ReactNode} from 'react';

export function BottomSheet({open, onClose, title, children, tone = 'panel'}: {
    open: boolean;
    onClose: () => void;
    title: ReactNode;
    children: ReactNode;
    /**
     * The sheet's own surface. 'panel' is the default frosted blue of
     * docs/specs/design-system.md; 'surface' is white, for a sheet whose
     * fields need to be the tinted things on it rather than the other way
     * round.
     */
    tone?: 'panel' | 'surface';
}) {
    const ref = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        if (!open && dialog.open) dialog.close();
    }, [open]);

    return (
        <dialog
            ref={ref}
            /* Both handlers check the target: React dispatches events up the
               React tree, not the DOM tree, so a nested <dialog> portalled out
               of a child (the voice recorder) sends its own `close` through
               here and would otherwise take this sheet down with it. */
            onClose={(e) => { if (e.target === e.currentTarget) onClose(); }}
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
            aria-labelledby="sheet-title"
            className={`${tone === 'surface' ? 'bg-surface' : 'bg-panel'} mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-phone overflow-y-auto overscroll-contain animate-sheet-up rounded-t-3xl border border-b-0 md:my-auto md:max-w-lg md:rounded-3xl md:border-b border-border p-0 text-fg shadow-[0_-8px_40px_rgba(38,59,152,0.18)] backdrop:animate-fade-in backdrop:bg-scrim/40 backdrop:backdrop-blur-[3px]`}
        >
            <div className="p-5 pb-8">
                <div aria-hidden="true" className="mx-auto mb-4 h-1 w-10 rounded-full bg-accent/30 md:hidden" />
                <div className="mb-4 flex items-center justify-between">
                    <h2 id="sheet-title" className="font-display text-3xl font-extrabold tracking-tight">{title}</h2>
                    <button type="button" onClick={onClose} aria-label="Close"
                        className="grid size-11 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent  bg-surface text-muted hover:bg-tint hover:text-accent">
                        ✕
                    </button>
                </div>
                {children}
            </div>
        </dialog>
    );
}
