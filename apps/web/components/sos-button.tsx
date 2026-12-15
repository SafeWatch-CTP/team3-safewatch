"use client";
import {useState, useRef, useEffect, useCallback} from 'react';
import Link from 'next/link';
import type {ReactNode} from 'react';
import {getDeviceLocation, type Coordinates} from '@/app/_components/device-location';
import {getActiveSos, postSosAlert, resolveSos} from '@/app/_components/sos-request';
import {
    ARM_TIMEOUT_MS,
    locationMessage,
    RESOLVED_MESSAGE,
    sosOutcome,
    tapTile,
    tileBusy,
    TILE_ARIA,
    TILE_LABEL,
    type SosTileState,
} from '@/app/_components/sos-arming';

/**
 * The emergency dial. Pressing SOS opens a modal <dialog> holding the four
 * ways to get help. The scrim dims hard so the app visibly shifts into an
 * emergency mode rather than competing with the page behind it.
 *
 * Three tiles dial 911. The fourth is two controls in one place: it alerts the
 * user's emergency contacts, and once an SOS is active it marks them safe
 * again. Sending takes two taps because it cannot be recalled.
 * docs/specs/alerts/sos-button.md, docs/specs/alerts/sos-resolve.md
 *
 * Icons are inline SVG rather than emoji: emoji render differently on every
 * platform, and these need to read the same everywhere.
 */

function MedicalCross() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-12" fill="currentColor">
            <path d="M9.5 3h5v5.5H20v5h-5.5V19h-5v-5.5H4v-5h5.5z" />
        </svg>
    );
}

function Shield() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-12" fill="currentColor">
            <path d="M12 2.2 20 5v6.2c0 5-3.4 9.1-8 10.6-4.6-1.5-8-5.6-8-10.6V5z" />
        </svg>
    );
}

function Flame() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-12" fill="currentColor">
            <path d="M13 2c.6 3.3-.7 4.4.8 6.6 1 1.5 2.7 2.6 2.7 5.4a5.5 5.5 0 1 1-11 0c0-2.6 1.6-4.2 2.7-6 .3 1.3.9 1.9.9 1.9.3-3.4 2-6.1 3.9-7.9m-1 11.2c-1.3 1-1.9 1.9-1.9 3a2.2 2.2 0 0 0 4.4 0c0-1.3-1.1-2.2-2.5-3" />
        </svg>
    );
}

function People() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-12" fill="currentColor">
            <path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7m0 1.6c-3 0-6 1.5-6 3.4V20h12v-4c0-1.9-3-3.4-6-3.4M17 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6m0 1.6c-.6 0-1.2.1-1.7.2 1.4.9 2.2 2 2.2 3.2V20h4v-3.6c0-1.7-2.2-2.8-4.5-2.8" />
        </svg>
    );
}

const services: {label: string; icon: ReactNode; href: string; aria: string; tone: string}[] = [
    {label: "EMS", icon: <MedicalCross />, href: "tel:911", aria: "Call EMS",
        tone: "border-accent/30 bg-tint text-accent-deep"},
    {label: "Police", icon: <Shield />, href: "tel:911", aria: "Call police",
        tone: "border-accent/30 bg-tint text-accent-deep"},
    {label: "Fire", icon: <Flame />, href: "tel:911", aria: "Call fire department",
        tone: "border-accent/30 bg-tint text-accent-deep"},
];

// Big rounded squares in a 2x2 grid: easy to hit with a shaking thumb.
// The three 911 tiles share the brand tint and are told apart by icon and
// label, not by hue (design-system.md: one hue carries the app). Radii step
// inward from the dial's rounded-3xl.
const TILE_SHELL = "flex aspect-square w-full animate-pop-in flex-col items-center justify-center gap-2 rounded-2xl border-2 p-3 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent transition-transform active:scale-95";

// Said when the tile arms and when it disarms on its own (sos-button.md).
const ARMED_NOTICE = `Armed. Tap again within ${ARM_TIMEOUT_MS / 1000} seconds to send your SOS.`;
const DISARMED_NOTICE = "SOS not sent.";

export function SosButton() {
    const [open, setOpen] = useState(false);
    const [tile, setTile] = useState<SosTileState>("idle");
    const [status, setStatus] = useState<string | null>(null);
    // Arming only renames the focused tile, and VoiceOver on iOS does not
    // always speak a focused control's new name; this line says it instead.
    const [armNotice, setArmNotice] = useState("");
    // The SOS this tile would resolve, from the send that raised it or from
    // the lookup on open.
    const [activeId, setActiveId] = useState<string | null>(null);
    const ref = useRef<HTMLDialogElement>(null);
    const titleRef = useRef<HTMLHeadingElement>(null);
    const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    // Counts openings. A request carries the count it started under and drops
    // its result if the dial has been closed or reopened since, so an old send
    // can't flip a tile, or its arm notice, that a new opening owns.
    const opening = useRef(0);

    const standDown = useCallback(() => {
        if (armTimer.current) clearTimeout(armTimer.current);
        armTimer.current = null;
    }, []);

    useEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        // showModal would focus the first focusable thing, the EMS tel: link,
        // leaving a 911 call one stray Enter or double-tap away. The heading
        // takes focus instead (docs/specs/alerts/sos-button.md).
        if (open && !dialog.open) {
            dialog.showModal();
            titleRef.current?.focus();
        }
        if (!open && dialog.open) dialog.close();
    }, [open]);

    // Opening or closing the dial forgets everything: the tile is never
    // already armed, and last time's outcome is never the first thing a user
    // reads in a new emergency. Clearing on open matters because a request the
    // user walked away from still resolves and still writes its line.
    // An open dial then asks the server which action this tile owes: the SOS
    // may have been raised on another device.
    // docs/specs/alerts/sos-button.md, docs/specs/alerts/sos-resolve.md
    useEffect(() => {
        opening.current++;
        standDown();
        setStatus(null);
        setArmNotice("");
        setActiveId(null);

        if (!open) {
            setTile("idle");
            return;
        }

        let current = true;
        setTile("checking");
        getActiveSos().then((alert) => {
            if (!current) return;
            setActiveId(alert?.id ?? null);
            setTile(alert ? "active" : "idle");
        });
        return () => {
            current = false;
        };
    }, [open, standDown]);

    useEffect(() => standDown, [standDown]);

    async function onTileTap() {
        // The tile is aria-disabled, not disabled, while a request is in
        // flight, so it keeps focus; presses then do nothing here.
        if (tileBusy(tile)) return;
        const {next, action} = tapTile(tile);

        if (action === "none") {
            if (next === "armed") {
                setStatus(null);
                setTile("armed");
                setArmNotice(ARMED_NOTICE);
                armTimer.current = setTimeout(() => {
                    setTile("idle");
                    setArmNotice(DISARMED_NOTICE);
                }, ARM_TIMEOUT_MS);
            }
            return;
        }

        standDown();
        setArmNotice("");
        setTile(next);
        const started = opening.current;
        const current = () => opening.current === started;
        await (action === "send" ? send(current) : markSafe(current));
    }

    async function send(current: () => boolean) {
        let coordinates: Coordinates;
        try {
            coordinates = await getDeviceLocation();
        } catch (error) {
            if (!current()) return;
            setTile("idle");
            setStatus(locationMessage(error));
            return;
        }

        const result = await postSosAlert(coordinates);
        if (!current()) return;
        setStatus(sosOutcome(result));

        // A send that lands leaves an SOS to resolve, so the tile becomes the
        // way to mark yourself safe without asking the server again. A 409
        // means one was already active, and only the server knows its id.
        if (result.ok) {
            setActiveId(result.alertId);
            setTile("active");
            return;
        }

        if (!result.alreadyActive) {
            setTile("idle");
            return;
        }

        const active = await getActiveSos();
        if (!current()) return;
        setActiveId(active?.id ?? null);
        setTile(active ? "active" : "idle");
    }

    async function markSafe(current: () => boolean) {
        if (!activeId) {
            setTile("idle");
            return;
        }

        const result = await resolveSos(activeId);
        if (!current()) return;
        if (!result.ok) {
            setStatus(result.message);
            setTile("active");
            return;
        }

        setActiveId(null);
        setStatus(RESOLVED_MESSAGE);
        setTile("idle");
    }

    return (
        <div className="relative">
            <button
                type="button"
                onClick={() => setOpen(!open)}
                aria-haspopup="dialog"
                aria-label="SOS: emergency options"
                className="relative z-10 size-[60px] forced-colors:border-2 md:size-20 md:text-base rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white bg-[radial-gradient(circle_at_50%_25%,var(--color-sos-hot),var(--color-danger)_65%,var(--color-sos-shade))] font-display text-sm font-extrabold tracking-wide text-white ring-2 ring-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.3),inset_0_-2px_6px_rgba(127,29,29,0.35),0_0_16px_rgba(220,38,38,0.35),0_4px_10px_rgba(16,48,127,0.45)] transition-transform active:scale-95"
            >SOS</button>

            <dialog
                ref={ref}
                onClose={() => setOpen(false)}
                onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}
                aria-labelledby="sos-title"
                className="m-auto overflow-visible bg-transparent p-0 text-fg backdrop:animate-fade-in backdrop:bg-scrim-alert/55 backdrop:backdrop-blur-[3px]"
            >
                {/* The glow sits on a wrapper so the card's own scroll can't clip it.
                    The card caps at the viewport height and scrolls inside, so
                    Cancel and the outcome line stay reachable on a phone held
                    sideways. */}
                <div className="relative animate-jump-up">
                    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 rounded-3xl bg-danger/20 blur-2xl" />
                <div className="relative flex max-h-[calc(100dvh-2rem)] w-[min(92vw,360px)] flex-col items-center gap-4 overflow-y-auto overscroll-contain rounded-3xl bg-dial p-5 ring-1 ring-accent/25 shadow-[0_24px_70px_rgba(16,26,58,0.45)]">
                    <h2 id="sos-title" ref={titleRef} tabIndex={-1} className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent text-center font-display text-2xl font-extrabold uppercase tracking-[0.18em] text-danger">Emergency</h2>

                    <div className="flex w-full flex-col items-center">
                        <div className="grid w-full grid-cols-2 gap-3">
                            {services.map((service, i) => (
                                <Link
                                    key={service.label}
                                    href={service.href}
                                    aria-label={service.aria}
                                    onClick={() => setOpen(false)}
                                    className={`${TILE_SHELL} ${service.tone}`}
                                    style={{animationDelay: `${200 + i * 50}ms`}}
                                >
                                    {service.icon}
                                    <span className="text-lg font-bold text-fg">{service.label}</span>
                                </Link>
                            ))}

                            <button
                                type="button"
                                onClick={onTileTap}
                                aria-disabled={tileBusy(tile) || undefined}
                                aria-label={TILE_ARIA[tile]}
                                className={`${TILE_SHELL} aria-disabled:opacity-60 ${
                                    tile === "idle" || tile === "checking"
                                        ? "border-accent/30 bg-surface text-accent-deep"
                                        : tile === "active"
                                          ? "border-success/60 bg-success/10 text-success"
                                          : "animate-pulse border-danger/60 bg-danger/10 text-danger"
                                }`}
                                style={{animationDelay: "350ms"}}
                            >
                                <People />
                                <span className="text-lg font-bold leading-tight text-fg">{TILE_LABEL[tile]}</span>
                            </button>
                        </div>

                        {/* Present on every render, empty included: a live region the
                            browser only announces if it was already there. */}
                        <p role="status" aria-live="polite" className="w-full px-2 text-center text-[13px] font-semibold text-fg/80 not-empty:mt-2">
                            {status}
                        </p>
                        <p role="status" className="sr-only">{armNotice}</p>
                    </div>

                    <button
                        type="button"
                        onClick={() => setOpen(false)}
                        className="animate-pop-in min-h-12 w-full rounded-full border border-danger/25 bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent px-6 py-2 text-base font-semibold text-danger transition hover:bg-danger/5 active:scale-95"
                        style={{animationDelay: "400ms"}}
                    >
                        Cancel
                    </button>
                </div>
                </div>
            </dialog>
        </div>
    );
}
