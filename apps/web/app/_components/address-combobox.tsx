"use client";

// The "Street address" field with type-ahead suggestions, an ARIA combobox
// (list autocomplete). Suggestions load after 3 characters and a 300 ms pause;
// a newer keystroke cancels the older request. An empty field lists the
// user's recent addresses instead; coordinates or a map link offer that
// point without a lookup. Picking one, or "Find" with nothing
// highlighted (the top match), hands the place to the parent, which pins it
// and asks for confirmation. Behavior: docs/specs/location/user-location.md.
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { GeocodeSource } from "@project/services";
import { geocodeQuerySchema } from "@project/domain/src/zod_schemas/location";
import { readCoordinateInput } from "./coordinate-input";
import type { Coordinates } from "./device-location";
import { findAddresses, type AddressResult } from "./geocode-request";
import type { RecentAddress } from "./recent-addresses";

const DEBOUNCE_MS = 300;
const MIN_CHARACTERS = 3;

type Lookup =
  | { status: "idle" }
  | { status: "searching" }
  | { status: "ready"; query: string; source: GeocodeSource; results: AddressResult[] }
  | { status: "error"; message: string };

export type AddressComboboxProps = {
  // The area suggestions are biased toward.
  near: Coordinates;
  // Shown, newest first, while the field is empty.
  recent: RecentAddress[];
  // True while a save is in flight.
  disabled: boolean;
  // Bumped by the parent when another action (a map tap, the device, a save)
  // overtakes a pending "Find", so its result doesn't replace that action.
  cancelFind: number;
  onFindingChange: (finding: boolean) => void;
  onPick: (result: AddressResult, source: GeocodeSource) => void;
  // Coordinates typed or pasted into the field, or read from a map link.
  onPickCoordinates: (coordinates: Coordinates) => void;
  // "bar": the field is the whole control, floating over the map — its label
  // and its submit button are visually hidden and Enter does the finding.
  variant?: "panel" | "bar";
  // Set the field's text from outside: after a save, so it names the place
  // that was saved rather than what was typed.
  fill?: string | null;
  // Bumped by the parent to move focus into the field.
  focusSignal?: number;
};

type Option =
  | { kind: "place"; label: string; result: AddressResult; source: GeocodeSource }
  | { kind: "coordinates"; label: string; coordinates: Coordinates };

export function AddressCombobox({
  near,
  recent,
  disabled,
  cancelFind,
  onFindingChange,
  onPick,
  onPickCoordinates,
  variant = "panel",
  fill = null,
  focusSignal = 0,
}: AddressComboboxProps) {
  const id = useId();
  const bar = variant === "bar";
  const field = useRef<HTMLInputElement>(null);
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  const [text, setText] = useState("");
  const [lookup, setLookup] = useState<Lookup>({ status: "idle" });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [finding, setFinding] = useState(false);

  // The parent names the saved place; the field shows it instead of whatever
  // was typed to find it.
  useEffect(() => {
    if (fill !== null) setText(fill);
  }, [fill]);

  // The map's pin asks for the field rather than opening a panel.
  useEffect(() => {
    if (focusSignal > 0) field.current?.focus();
  }, [focusSignal]);

  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const request = useRef<{ query: string; controller: AbortController } | null>(null);
  // Set when "Find" is waiting for results; read when they arrive.
  const findWanted = useRef(false);
  // Read inside async callbacks, so they see the latest values.
  const nearRef = useRef(near);
  const onPickRef = useRef(onPick);
  useEffect(() => {
    nearRef.current = near;
    onPickRef.current = onPick;
  });

  useEffect(() => onFindingChange(finding), [finding, onFindingChange]);

  useEffect(() => {
    findWanted.current = false;
    setFinding(false);
  }, [cancelFind]);

  useEffect(
    () => () => {
      if (debounce.current) clearTimeout(debounce.current);
      request.current?.controller.abort();
    },
    []
  );

  // What the list offers: the point itself when the text is coordinates or a
  // map link, recent addresses while the field is empty, otherwise the
  // suggestions for the typed text.
  const typedPoint = readCoordinateInput(text);
  const showingRecent = text.trim() === "" && recent.length > 0;
  const options: Option[] =
    typedPoint?.kind === "coordinates"
      ? [
          {
            kind: "coordinates",
            label: `Use coordinates ${typedPoint.coordinates.latitude}, ${typedPoint.coordinates.longitude}`,
            coordinates: typedPoint.coordinates,
          },
        ]
      : showingRecent
        ? recent.map(({ source, ...result }) => ({ kind: "place", label: result.label, result, source }))
        : lookup.status === "ready"
          ? lookup.results.map((result) => ({
              kind: "place",
              label: result.label,
              result,
              source: lookup.source,
            }))
          : [];

  function choose(option: Option) {
    if (option.kind === "place") {
      pick(option.result, option.source);
      return;
    }
    findWanted.current = false;
    setFinding(false);
    setOpen(false);
    setActive(-1);
    onPickCoordinates(option.coordinates);
  }

  function pick(result: AddressResult, source: GeocodeSource) {
    findWanted.current = false;
    setFinding(false);
    setText(result.label);
    setOpen(false);
    setActive(-1);
    onPickRef.current(result, source);
  }

  function runLookup(query: string) {
    request.current?.controller.abort();
    const controller = new AbortController();
    request.current = { query, controller };
    setLookup({ status: "searching" });

    void findAddresses(query, nearRef.current, controller.signal).then((result) => {
      if (request.current?.controller !== controller) return; // superseded
      request.current = null;

      if (!result.ok) {
        if (result.cancelled) return;
        findWanted.current = false;
        setFinding(false);
        setLookup({ status: "error", message: result.message });
        return;
      }

      setLookup({ status: "ready", query, source: result.source, results: result.results });
      setActive(-1);
      if (findWanted.current) {
        const top = result.results[0];
        if (top) {
          pick(top, result.source);
        } else {
          findWanted.current = false;
          setFinding(false);
          setOpen(true);
        }
      }
    });
  }

  function cancelPending() {
    if (debounce.current) {
      clearTimeout(debounce.current);
      debounce.current = null;
    }
    request.current?.controller.abort();
    request.current = null;
  }

  function changeText(value: string) {
    setText(value);
    setOpen(true);
    setActive(-1);
    findWanted.current = false;
    setFinding(false);
    cancelPending();

    // Coordinates and links are read here; no lookup request.
    const point = readCoordinateInput(value);
    if (point) {
      setLookup(point.kind === "invalid" ? { status: "error", message: point.message } : { status: "idle" });
      return;
    }

    const parsed = geocodeQuerySchema.safeParse({ q: value });
    if (!parsed.success) {
      const tooShort = value.trim().length < MIN_CHARACTERS;
      setLookup(
        tooShort
          ? { status: "idle" }
          : { status: "error", message: parsed.error.issues[0]?.message ?? "Check the address." }
      );
      return;
    }

    const query = parsed.data.q;
    setLookup({ status: "searching" });
    debounce.current = setTimeout(() => {
      debounce.current = null;
      runLookup(query);
    }, DEBOUNCE_MS);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;

    const highlighted = open ? options[active] : undefined;
    if (highlighted) {
      choose(highlighted);
      return;
    }

    if (typedPoint?.kind === "coordinates") {
      choose(options[0]!);
      return;
    }
    if (typedPoint?.kind === "invalid") {
      setLookup({ status: "error", message: typedPoint.message });
      return;
    }

    const parsed = geocodeQuerySchema.safeParse({ q: text });
    if (!parsed.success) {
      setLookup({ status: "error", message: parsed.error.issues[0]?.message ?? "Enter an address." });
      return;
    }
    const query = parsed.data.q;

    if (lookup.status === "ready" && lookup.query === query) {
      const top = lookup.results[0];
      if (top) pick(top, lookup.source);
      else setOpen(true);
      return;
    }

    findWanted.current = true;
    setFinding(true);
    // Suggestions for this exact text are already on the way: wait for them
    // rather than sending a second request.
    if (request.current?.query === query) return;
    cancelPending();
    runLookup(query);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const count = options.length;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (count === 0) return;
      event.preventDefault(); // keep the caret where it is
      const step = event.key === "ArrowDown" ? 1 : -1;
      setOpen(true);
      setActive((current) =>
        !open || current === -1 ? (step === 1 ? 0 : count - 1) : (current + step + count) % count
      );
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
      setActive(-1);
    }
  }

  const listVisible = open && options.length > 0;
  const noMatches = open && !showingRecent && lookup.status === "ready" && options.length === 0;
  const searching = open && lookup.status === "searching";
  const shown = options.length;
  function announce(): string {
    if (typedPoint?.kind === "coordinates") return "Coordinates recognized. Press Enter to use them.";
    if (showingRecent) {
      return open ? `${shown} recent address${shown === 1 ? "" : "es"}. Use the arrow keys to choose one.` : "";
    }
    if (lookup.status !== "ready") return "";
    return shown === 0
      ? "No matches."
      : `${shown} suggestion${shown === 1 ? "" : "s"}. Use the arrow keys to choose one.`;
  }
  const announcement = announce();

  return (
    <form onSubmit={submit} noValidate className={bar ? "w-full" : "space-y-2"}>
      <label htmlFor={inputId} className={bar ? "sr-only" : "block text-sm"}>
        Street address
      </label>
      <div className="relative">
        <input
          ref={field}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={listVisible}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={listVisible && active >= 0 ? `${listId}-${active}` : undefined}
          aria-describedby={lookup.status === "error" ? `${errorId} ${hintId}` : hintId}
          aria-invalid={lookup.status === "error" || undefined}
          // The browser's own autofill list would cover ours.
          autoComplete="off"
          value={text}
          onChange={(event) => changeText(event.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setOpen(false);
            setActive(-1);
          }}
          placeholder="350 5th Ave, New York"
          className={
            bar
              ? "w-full bg-transparent px-2 py-2 text-sm font-medium text-fg placeholder:text-muted focus:outline-none"
              : "w-full rounded border border-border bg-surface px-2 py-1"
          }
        />
        <ul
          id={listId}
          role="listbox"
          aria-label={showingRecent ? "Recent addresses" : "Address suggestions"}
          hidden={!listVisible}
          className={`absolute z-10 mt-2 max-h-64 w-full overflow-auto border border-border bg-surface py-1 text-sm shadow-lg ${
            bar ? "rounded-2xl" : "rounded"
          }`}
        >
          {showingRecent && (
            <li role="presentation" className="px-3 pb-1 pt-1 text-xs font-medium text-muted">
              Recent
            </li>
          )}
          {options.map((option, index) => (
            <li
              key={`${option.label}-${index}`}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              // Keeps focus in the field, so blur doesn't close the list before the click lands.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(option)}
              onMouseEnter={() => setActive(index)}
              // Focus stays in the field (aria-activedescendant), so this row's
              // look is the only sign of where the keyboard is: an inset
              // accent outline, not the tint alone (1.22:1 on white), and an
              // outline survives forced colours where a background does not.
              className={`flex min-h-11 cursor-pointer items-center px-3 py-2 ${
                index === active ? "bg-tint outline-2 -outline-offset-2 outline-accent" : ""
              }`}
            >
              {option.label}
            </li>
          ))}
        </ul>
        {(searching || noMatches) && (
          <p className="absolute z-10 mt-1 w-full rounded border border-border bg-surface px-3 py-2 text-sm text-muted shadow-lg">
            {searching
              ? "Searching…"
              : lookup.status === "ready" && lookup.source === "sample"
                ? "No matches in the demo list. Try “Empire State Building”."
                : "No matches."}
          </p>
        )}
      </div>
      {/* An alert, and the field's description while it shows: pressing Enter
          on an empty or unreadable address otherwise did nothing audible. */}
      {lookup.status === "error" && (
        <p id={errorId} role="alert" className="text-sm text-muted">
          {lookup.message}
        </p>
      )}
      <p id={hintId} className="sr-only">
        Suggestions appear after {MIN_CHARACTERS} characters; recent addresses appear while the field is
        empty. Use the arrow keys to choose one and Enter to pick it.
      </p>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {/* In the bar there is no room for a button, and Enter submits. It
          stays in the DOM so a pointer user who never sees a suggestion can
          still reach it from the keyboard. */}
      {/* In the bar it is invisible, so it stays out of the Tab order: a
          sighted keyboard user would land on a stop they cannot see. Enter
          in the field submits (user-location.md). */}
      <button
        type="submit"
        tabIndex={bar ? -1 : undefined}
        disabled={disabled || finding}
        className={
          bar
            ? "sr-only"
            : "rounded border border-border bg-surface px-3 py-1.5 text-sm disabled:opacity-50"
        }
      >
        {finding ? "Finding…" : "Find"}
      </button>
    </form>
  );
}
