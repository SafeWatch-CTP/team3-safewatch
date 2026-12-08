"use client";

/**
 * PUSH NOTIFICATIONS SWITCH (top of /alerts)
 * Spec: docs/specs/alerts/nearby-incident-push.md
 *
 * Turns push on or off for this browser. The work lives in
 * push-subscription.ts; this component only holds the state and words.
 * publicKey is null when the server has no VAPID keys.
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
    const canAct = !busy && (state === "off" || state === "on");

    return (
        <section
            aria-labelledby="push-heading"
            className="space-y-3 rounded-3xl border border-white/70 bg-panel/70 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_8px_32px_rgba(47,85,232,0.15)] backdrop-blur-2xl backdrop-saturate-125"
        >
            <div className="flex items-center justify-between gap-4">
                <div className="space-y-1">
                    <h2 id="push-heading" className="text-base font-semibold text-fg">
                        Push notifications
                    </h2>
                    <p className="text-sm leading-normal text-fg/75">
                        {state === "on"
                            ? "On for this browser. You'll get a notification when an incident is reported within 1 mile of your saved location."
                            : "Get a notification when an incident is reported within 1 mile of your saved location."}
                    </p>
                </div>
                {(state === "off" || state === "on") && (
                    <button
                        type="button"
                        disabled={!canAct}
                        onClick={() =>
                            act(() =>
                                state === "on" ? turnOffPush(browserPush()) : turnOnPush(browserPush(), publicKey)
                            )
                        }
                        className="shrink-0 rounded-full bg-linear-to-r from-accent to-accent-deep px-4 py-2 text-sm font-medium text-white shadow-[0_2px_8px_rgba(47,85,232,0.3)] transition-opacity disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                        {busy ? "Working…" : state === "on" ? "Turn off" : "Turn on"}
                    </button>
                )}
            </div>
            <p role="status" aria-live="polite" className="text-sm text-fg/75 empty:hidden">
                {status === null ? "Checking this browser…" : (status.message ?? "")}
            </p>
        </section>
    );
}
