"use client";

/**
 * THE COMMUNITY REPORT FORM
 * Posts to POST /api/v1/incidents. The reporter is never sent: the route reads
 * it from the session.
 * Behavior: docs/specs/incidents/self-report.md, docs/specs/incidents/voice-report.md
 *
 * Ported from the prototype report sheet. Two departures from it, both
 * deliberate: the backdrop, drag handle, heading and close button come from
 * BottomSheet, which is a real <dialog> and therefore traps focus; and the
 * photo input is left out until attachments have a spec and somewhere to go.
 */

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import type { CreateSelfReportInput } from "@project/domain/src/zod_schemas/incidents";
import { DeviceLocationError, getDeviceLocation } from "./device-location";
import { VoiceNoteButton } from "./voice-note-button";
import { SEVERITY_LABELS } from "../incident_feed/labels";
import { postSelfReport } from "./report-request";
import { postVoiceNote } from "./transcribe-request";

type Category = CreateSelfReportInput["category"];
type Severity = CreateSelfReportInput["severity"];

// The prototype's six tiles, each carrying the enum value it stands for. The
// label is the person's word for it; the value is the schema's.
const TYPES: { value: Category; label: string; art: ReactNode }[] = [
  { value: "FIRE", label: "Fire", art: <path d="M13 2c2 6-4 6-2 11-3-1-4-3-4-5-5 6-3 14 5 14 8 0 11-10 1-20Z" /> },
  {
    value: "TRAFFIC_HAZARD",
    label: "Traffic",
    art: (
      <>
        <path d="m3 11 3-6h10l4 6v7H3Zm0 0h17" />
        <circle cx="7" cy="18" r="2" />
        <circle cx="17" cy="18" r="2" />
      </>
    ),
  },
  {
    value: "CRIME",
    label: "Crime",
    art: (
      <>
        <path d="m12 2 8 4v6c0 5-8 10-8 10S4 17 4 12V6Z" />
        <path d="M12 7v5m0 4h.01" />
      </>
    ),
  },
  {
    value: "SEVERE_WEATHER",
    label: "Weather",
    art: (
      <>
        <path d="M7 17a5 5 0 1 1 1-10 6 6 0 0 1 11 4 3 3 0 0 1-1 6" />
        <path d="m13 12-4 6h4l-3 5" />
      </>
    ),
  },
  {
    value: "MEDICAL",
    label: "Medical",
    art: (
      <>
        <path d="M12 21S2 15 2 8c0-6 8-7 10-2 2-5 10-4 10 2 0 7-10 13-10 13Z" />
        <path d="M3 12h5l2-4 3 8 2-4h6" />
      </>
    ),
  },
  {
    value: "OTHER",
    label: "Other",
    art: (
      <>
        <circle cx="12" cy="12" r="10" />
        <path d="M9 8a3 3 0 1 1 5 2c-2 1-2 2-2 3m0 4h.01" />
      </>
    ),
  },
];

// Typed against the submit schema, so adding CRITICAL here is a type error
// rather than a request the server rejects: it belongs to verified feeds.
const SEVERITIES: Severity[] = ["LOW", "MEDIUM", "HIGH"];

function Glyph({ children, size = 28 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const TILE =
  "flex min-h-[74px] flex-col items-center justify-center gap-1.5 rounded-[16px] border px-1 py-2 text-[13px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-70";
const TILE_OFF = "border-border bg-tint/35 text-fg hover:border-accent/25 hover:bg-tint";
const TILE_ON = "border-accent bg-tint text-fg shadow-[inset_0_0_0_1px_var(--color-accent)]";

export function ReportForm({ onDone }: { onDone: () => void }) {
  const [category, setCategory] = useState<Category | "">("");
  const [severity, setSeverity] = useState<Severity>("LOW");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  // The recording is held so a second hold replaces it; there is no playback
  // control. What it produced lives in `description`, which the person edits.
  const [audio, setAudio] = useState<Blob | null>(null);
  const [status, setStatus] = useState<"idle" | "locating" | "saving">("idle");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const router = useRouter();

  // Guards every setState after an await: the sheet can close mid-request.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const busy = status !== "idle";

  async function receiveAudio(blob: Blob) {
    setAudio(blob);
    setError("");
    setNotice("Transcribing what you said…");

    const result = await postVoiceNote(blob);
    if (!alive.current) return;

    if (!result.ok) {
      setNotice("");
      setError(result.message);
      return;
    }

    // Never overwrites what the person typed: it fills an empty field and
    // appends on its own line otherwise. Spec: voice-transcription.md
    setDescription((current) => (current.trim() ? `${current.trimEnd()}\n${result.text}` : result.text));
    setNotice("Transcription completed. Confirm transcribed text before submitting your report.");
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !category) return;

    // Checked here rather than with `required` so the field keeps what was
    // typed and the wording matches the rest of the form.
    if (!title.trim()) {
      setError("Give the report a title so people know what they are looking at.");
      return;
    }

    setError("");
    setNotice("");
    setStatus("locating");

    let coordinates;
    try {
      // Called from the submit, never on mount: browsers penalize permission
      // prompts on page load.
      coordinates = await getDeviceLocation();
    } catch (locationError) {
      if (!alive.current) return;
      setStatus("idle");
      setError(
        locationError instanceof DeviceLocationError && locationError.reason === "denied"
          ? "Location permission is off, so the report has nowhere to go on the map."
          : "Couldn't read your location. Try again in a moment."
      );
      return;
    }

    if (!alive.current) return;
    setStatus("saving");
    const result = await postSelfReport({
      title: title.trim(),
      category,
      severity,
      description: description.trim() || undefined,
      ...coordinates,
    });

    if (!alive.current) return;
    if (!result.ok) {
      setStatus("idle");
      setError(result.message);
      return;
    }

    setStatus("idle");
    // The feed is server-rendered and force-dynamic, so the refresh is what
    // puts the new card on this screen without waiting for the 60s poll.
    router.refresh();
    onDone();
  }

  const errorId = error ? "report-form-error" : undefined;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <p className="text-[13px] leading-snug text-muted">If anyone is in danger, call 911 first.</p>

      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Incident type">
        {TYPES.map((type) => (
          <button
            key={type.value}
            type="button"
            aria-pressed={category === type.value}
            aria-disabled={busy || undefined}
            onClick={() => {
              if (!busy) setCategory(type.value);
            }}
            className={`${TILE} ${category === type.value ? TILE_ON : TILE_OFF}`}
          >
            <span className="text-accent">
              <Glyph size={22}>{type.art}</Glyph>
            </span>
            {type.label}
          </button>
        ))}
      </div>

      <div>
        <label htmlFor="report-title" className="mb-1.5 block text-xs font-semibold text-muted">
          What is happening?
        </label>
        <input
          id="report-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={100}
          readOnly={busy}
          aria-required="true"
          aria-describedby={errorId}
          placeholder="Short description of incident"
          className="w-full rounded-[14px] border border-border bg-tint/35 px-4 py-3 text-[15px] text-fg transition-colors placeholder:text-muted hover:border-accent/25 focus:border-accent/40 focus:bg-tint/50 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
        />
      </div>

      <div role="group" aria-label="How bad is it?">
        <span className="mb-1.5 block text-xs font-semibold text-muted">How bad is it?</span>
        <div className="flex gap-2">
          {SEVERITIES.map((level) => (
            <button
              key={level}
              type="button"
              aria-pressed={severity === level}
              aria-disabled={busy || undefined}
              onClick={() => {
                if (!busy) setSeverity(level);
              }}
              className={`min-h-11 flex-1 rounded-[12px] border px-3 py-2 text-[13px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent ${
                severity === level ? TILE_ON : TILE_OFF
              }`}
            >
              {SEVERITY_LABELS[level]}
            </button>
          ))}
        </div>
      </div>

      {/* A visible label, like the title's: a placeholder-only field loses
          its only label as soon as it is typed in or transcribed into. */}
      <div>
        <label htmlFor="report-description" className="mb-1.5 block text-xs font-semibold text-muted">
          Details (optional)
        </label>
      <textarea
        id="report-description"
        placeholder="Describe what you see"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        maxLength={200}
        readOnly={busy}
        aria-describedby={errorId}
        className="min-h-[84px] w-full resize-y rounded-[14px] border border-border bg-tint/35 p-4 text-[15px] leading-relaxed text-fg transition-colors placeholder:text-muted hover:border-accent/25 focus:border-accent/40 focus:bg-tint/50 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
      />
      </div>

      <VoiceNoteButton disabled={busy} onAudioReady={receiveAudio} onError={setError} />

      {/* Never display:none: its first message ("Finding your location…")
          would arrive in a region that had only just appeared, and often
          go unread. */}
      <p className="text-xs leading-relaxed text-muted" role="status">
        {busy
          ? status === "locating"
            ? "Finding your location…"
            : "Sending…"
          : notice}
      </p>

      {error && (
        <p id="report-form-error" role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}

      <span className="flex items-center gap-2 rounded-[14px] border border-border bg-tint/40 px-3 py-2 text-[13px] text-fg">
        <span className="text-accent">
          <Glyph size={20}>
            <>
              <path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z" />
              <circle cx="12" cy="10" r="3" />
            </>
          </Glyph>
        </span>
        Your Current Location
      </span>

      <button
        type="submit"
        disabled={!category}
        aria-disabled={busy || undefined}
        className="w-full rounded-[16px] bg-accent py-3.5 font-bold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent disabled:bg-tint disabled:text-muted aria-disabled:opacity-70"
      >
        {!category ? "Choose an incident type to continue" : "Submit community report"}
      </button>
    </form>
  );
}
