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

import {useEffect, useState} from 'react';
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

    const act = async (action: () => Promise<PushStatus>) => {
        setBusy(true);
        try {
            setStatus(await action());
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
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label="Push notifications"
                    aria-busy={busy}
                    disabled={!canAct}
                    onClick={() =>
                        act(() => (on ? turnOffPush(browserPush()) : turnOnPush(browserPush(), publicKey)))
                    }
                    className="flex shrink-0 items-center gap-2 rounded-full py-1 pr-1 pl-3 text-sm font-medium text-fg transition-opacity disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                    <span aria-hidden="true">Push Notifications</span>
                    <span
                        aria-hidden="true"
                        className={`relative h-6 w-11 rounded-full transition-colors motion-reduce:transition-none ${on ? "bg-linear-to-r from-accent to-accent-deep" : "bg-fg/20"}`}
                    >
                        <span
                            className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none ${on ? "translate-x-5" : ""}`}
                        />
                    </span>
                </button>
            )}
            <p
                role="status"
                aria-live="polite"
                className={`basis-full text-sm text-fg/75 empty:hidden ${status === null ? "sr-only" : ""}`}
            >
                {status === null ? "Checking this browser…" : (status.message ?? "")}
            </p>
        </>
    );
}
