---
type: feature
---
# A reporter can hold a button to record a voice note while filing a report

## Why
Someone standing in front of a hazard has one hand free and no patience for typing. Holding a button and speaking is the fastest way to capture what they are looking at, and hearing it back is a better prompt for writing the report than a blank field.

## Where it lives
- apps/web/app/_components/audio-recorder.ts: the microphone lifecycle, independent of React.
- apps/web/app/_components/voice-note-button.tsx: the tap that opens the recorder, the gesture it owns and the elapsed clock.
- apps/web/app/_components/voice-recording-screen.tsx: the full-screen recording view and the microphone disc that is held or tapped.
- apps/web/app/_components/voice-gesture.ts: what a press and a release on the disc mean, a hold or a tap.
- apps/web/app/_components/report-form.tsx: where the button sits.
- apps/web/app/globals.css: the wave-pulse keyframes the bars animate with.
- tests/unit/audio-recorder.test.ts: the lifecycle invariants, with a fake microphone.
- tests/unit/voice-gesture.test.ts: the hold and tap rules.

## Behavior
- Tapping the voice button opens the recording screen; it does not record. Recording runs while the microphone disc on that screen is held: pointer down to pointer up, or Space or Enter held while the disc has focus. Escape cancels.
- A press shorter than `TAP_MS` (350 ms) is a tap, not a hold: it starts a recording that keeps running after the finger or key comes up, and the next press on the disc stops it. Screen readers and switch access deliver a double-tap or a select as exactly such a tap, so this is how they record; a click with no pointer behind it, which some assistive tech sends instead, counts as a tap too. Holding works as before.
- The headline names what the disc will do: "Hold to record, or tap to start" at rest, "Release to stop" during a hold, "Recording. Tap to stop" during a tapped recording. The disc's accessible name follows it: "Start recording", "Recording. Release to stop", "Stop recording". The disc is a plain button with no pressed state, because what a press does depends on how long it lasts, which a pressed state cannot say.
- The screen opens focused on the microphone disc, so a keyboard user holds Space on the control they are looking at. Releasing closes the screen once the recorder has finished, rather than the instant the key or finger comes up. While it finishes the disc keeps focus and ignores presses (`aria-disabled`), so focus never drops to the page behind the screen. Once the screen starts sliding out, the disc ignores presses too: a recording cannot start on a screen that is leaving.
- Recording requires a secure context (localhost or HTTPS) and a browser with `getUserMedia` and `MediaRecorder`. Without them the button reports that rather than failing silently.
- The first hold opens the browser's permission prompt and the button reads "Allow microphone access…". Releasing before permission resolves records nothing, hands the microphone back, and leaves the button idle: the next hold starts cleanly.
- Permission refused reports a message naming the browser setting to change, and returns to idle.
- A gesture that ends any way other than a release discards the audio and closes the microphone: pointer cancel, lost pointer capture, the tab being hidden, the window losing focus, and unmount. Focus moving off the disc is not one of them: a held key still ends the hold when it comes up (below), and a tapped recording keeps running when focus moves to Cancel, which discards it if pressed. A screen-reader user's cursor can leave the disc to hear the headline, and that must not throw the recording away.
- Two presses never build two recorders, and one recording delivers exactly one blob however many times stop is called.
- A recording that produced no data delivers nothing, so there is no zero-byte blob downstream.
- The container is whichever of `audio/webm;codecs=opus`, `audio/mp4` or `audio/webm` the browser supports, in that order. The chosen type travels with the blob and is never renamed.
- A finished recording is held in the form and never played back: there is no playback control, because the words it produced are on screen in the description field, which is the reader-usable form of it. The blob itself is posted for transcription and then dropped; it is never stored. See [voice-transcription](voice-transcription.md).
- The form reports a capture only when one happened. A cancelled, denied or empty recording delivers nothing, so no transcription is attempted and no status line appears for a gesture that produced no audio.
- The screen covers the app and slides up from the bottom edge, the same entrance the report sheet uses, and slides back down before it unmounts, so opening and closing are one motion rather than an appearance and a disappearance. It holds: a live `mm:ss` timer, a microphone disc, an animated bar field and a Cancel control, in that order down the card. There is no separate Stop control: releasing a held disc, or tapping it again after a tap, is what stops it; the disc carries a microphone glyph at rest and a square one while recording, which names the gesture's effect without adding a second control.
- The bar field is decorative. It animates on a fixed pattern and does not measure what the microphone hears; it is grey and still until the disc is held, and the app's reduced-motion rule stops it entirely.
- The key that started a recording is watched on the document as well as on the disc, so a release still lands if focus has moved.
- Tab cycles between the disc and the Cancel control while the screen is open, which the modal dialog enforces rather than a focus trap of the view's own, and focus returns to the voice button when it closes.
- Cancel and Escape both discard the recording and close the screen. There is no back control and no title bar: the screen carries no heading of its own on screen, only the "AI transcription" chip and the headline below it, and its accessible name is given to assistive technology alone.
- The view is its own modal `<dialog>`, opened with `showModal()` above the report sheet, so the browser supplies the focus trap, the inert background and Escape. It also locks body scrolling while open and restores the previous value on close.

## Examples

| State / input | Behavior |
|---|---|
| Tap the voice button | The recording screen opens, idle: no microphone opened, timer at 00:00 |
| Hold the disc for three seconds, then release | One blob delivered, screen closes, microphone closed, the form reports a capture |
| Tap the voice button, then Cancel without holding | Nothing delivered, screen closes, the form reports nothing |
| Hold the disc, then Cancel | Nothing delivered, screen closes, microphone closed, the form reports nothing |
| Hold, then release before the permission prompt is answered | No recorder built, nothing delivered, microphone released |
| Tap the disc, speak, tap it again | One blob delivered, screen closes; between the taps the headline reads "Recording. Tap to stop" |
| VoiceOver or TalkBack double-tap on the disc, then again | The same as two taps: it records between them |
| Tap the disc, then Cancel | Nothing delivered, microphone closed |
| Tap the disc, then switch tabs | Nothing delivered, microphone closed |
| Permission denied | A message naming the browser setting, button idle, nothing delivered |
| Hold, then press Escape | Nothing delivered, microphone closed |
| Hold, then switch tabs | Nothing delivered, microphone closed |
| Two pointers press the button at once | One recorder, one recording |
| Hold on a page served over plain HTTP | A message that recording needs HTTPS; the microphone is never opened |

## Verify
- `pnpm vitest run tests/unit/audio-recorder.test.ts` covers release, early release during the prompt, cancel, unmount, denial and duplicate presses against a fake microphone.
- `pnpm vitest run tests/unit/voice-gesture.test.ts` covers the hold and tap rules: a short press latches, the next press stops, a press of exactly `TAP_MS` is a hold, and a cut-off press never latches.
- Manual drill with `pnpm dev`, signed in, on `localhost` (a secure context, so the microphone is allowed):
  - Open the Report sheet, tap the voice button, hold the microphone disc, speak, release. The clock runs while held, the screen closes on release, and the browser's recording indicator goes out.
  - Keyboard only: Tab to the voice button, press Enter to open the screen, hold Space on the disc, release. Then hold Space and press Escape, and confirm nothing is reported.
  - Hold the disc and switch tabs. Confirm the recording indicator goes out and the form reports nothing.
  - Tap the disc once, speak, tap again: it records between the taps. Then, with VoiceOver (iOS) and TalkBack (Android), double-tap the disc, speak, double-tap again, and confirm each state change is spoken and the form reports the capture.
  - Deny microphone permission in site settings, then hold the disc: the screen closes and the form explains how to re-enable it.
- The unit tests mock the microphone. A real device in the target desktop and mobile browsers is a separate check no test covers.

## Constraints & decisions
- A tap latches rather than doing nothing, because press-and-hold is a gesture assistive tech cannot perform: a screen reader's double-tap sends the press and the release together. 350 ms is long enough that a deliberate hold is never mistaken for a tap, and short enough that a screen reader's activation always is.
- The microphone lifecycle lives in a plain module, not a hook, so the ordering that matters (release during the permission prompt, cancel before the first chunk) is unit testable without a browser.
- The recording is uploaded for transcription and then dropped, never stored. Capture shipped before transcription existed, which kept the dead end visible rather than inventing a storage decision; the endpoint that now receives it still stores nothing, so no blob container or retention decision was needed. See [voice-transcription](voice-transcription.md).
- There is no duration or size limit in the recorder. The limit belongs with the endpoint that receives the audio, and [voice-transcription](voice-transcription.md) sets it: the form checks the blob against that one cap before sending.
- The button is typed against `AudioRecorder`, a structural subset of `MediaRecorder`. The real one is cast at the single call site; the fake in the test satisfies the same subset, which is what lets the test exist at all.
- Status is announced with `aria-live="polite"` on the label rather than a separate live region, so a screen reader hears the state change on the control the person is holding.

## Out of scope
- Turning the recording into text, which [voice-transcription](voice-transcription.md) owns: the endpoint, the gateway seam and what lands in the description field. This spec covers the capture only. The screen's "AI transcription" chip now names behavior that exists.
- Rendering the recording view's controls under test. The repo has no DOM test environment, so the view is covered by the manual drill rather than by `tests/unit`; adding one is a dependency decision, not an oversight.
- Storing audio with the incident: no column, no blob container and no retention decision.
- Photo and file attachments, which [self-report](self-report.md) also lists as out of scope.
- Generating a title or summary from what was said; see the forward reference in `apps/migrate/src/dispatch-csv.ts`.
- The report fields, the endpoint and attribution, which belong to [self-report](self-report.md).
