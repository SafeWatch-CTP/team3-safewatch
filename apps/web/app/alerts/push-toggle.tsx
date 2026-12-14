"use client";

/**
 * PUSH NOTIFICATIONS SWITCH (beside the /alerts title)
 * Spec: docs/specs/alerts/nearby-incident-push.md
 *
 * Turns push on or off for this browser. The work lives in
 * push-subscription.ts; this component only holds the state and words.
 * publicKey is null when the server has no VAPID keys.
 *
 * Renders two flex items for page.tsx's header row: the switch, and a
 * full-width status line that wraps below it when it has something to say.
 */

import {useEffect, useRef, useState} from 'react';
import {browserPush, readPushStatus, turnOffPush, turnOnPush, type PushStatus} from './push-subscription';

export function PushToggle({publicKey}: {publicKey: string | null}) {
    // null until the browser has been asked; the server can't know.
    const [status, setStatus] = useState<PushStatus | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let live = true;
        void readPushStatus(browserPush(), publicKey).then((next) => {
            if (live) setStatus(next);
        });
        return () => {
            live = false;
        };
    }, [publicKey]);

    const switchRef = useRef<HTMLButtonElement>(null);
    const statusRef = useRef<HTMLParagraphElement>(null);

    const act = async (action: () => Promise<PushStatus>) => {
        setBusy(true);
        try {
            const next = await action();
            setStatus(next);
            // Denied or unsupported removes the switch, and the focus with it:
            // the message saying why takes it instead.
            if (next.state !== "off" && next.state !== "on" && document.activeElement === switchRef.current) {
                requestAnimationFrame(() => statusRef.current?.focus());
            }
        } finally {
            setBusy(false);
        }
    };

    const state = status?.state;
    const on = state === "on";
    const canAct = !busy && (state === "off" || state === "on");
    // Until the browser answers, a disabled switch holds the space.
    const showSwitch = status === null || state === "off" || state === "on";

    return (
        <>
            {showSwitch && (
                <button
                    ref={switchRef}
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label="Push notifications"
                    aria-busy={busy}
                    // Natively disabled until the browser answers, so it can't
                    // take focus that the answer might then remove with it.
                    // Once it can act, aria-disabled: an action in progress
                    // keeps the focus it was pressed with.
                    disabled={status === null}
                    aria-disabled={(status !== null && !canAct) || undefined}
                    onClick={() => {
                        if (canAct) act(() => (on ? turnOffPush(browserPush()) : turnOnPush(browserPush(), publicKey)));
                    }}
                    className="flex min-h-11 shrink-0 items-center gap-2 rounded-full pr-1 pl-3 text-sm font-medium text-fg transition-opacity aria-disabled:opacity-60 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                    <span aria-hidden="true">Push Notifications</span>
                    {/* Transparent borders: forced colours draw them, so the
                        track and the knob keep their outline and position
                        when the fills are repainted. */}
                    <span
                        aria-hidden="true"
                        className={`relative h-6 w-11 rounded-full border border-transparent transition-colors motion-reduce:transition-none ${on ? "bg-linear-to-r from-accent to-accent-deep" : "bg-fg/20"}`}
                    >
                        <span
                            className={`absolute top-px left-px h-5 w-5 rounded-full border border-transparent bg-white shadow-sm transition-transform motion-reduce:transition-none ${on ? "translate-x-5" : ""}`}
                        />
                    </span>
                </button>
            )}
            {/* Never display:none, so its first message is read; it takes
                focus when the switch it explains disappears. */}
            <p
                ref={statusRef}
                tabIndex={-1}
                role="status"
                aria-live="polite"
                className={`basis-full rounded text-sm text-fg/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${status === null ? "sr-only" : ""}`}
            >
                {status === null ? "Checking this browser…" : (status.message ?? "")}
            </p>
        </>
    );
}
