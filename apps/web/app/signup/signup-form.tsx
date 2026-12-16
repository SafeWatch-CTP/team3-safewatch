"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useForm, type FieldErrors } from "react-hook-form";
import { z } from "zod";

// Each says what to fix and none names an age (docs/specs/auth/github-oauth.md).
const BIRTH_DATE_REQUIRED = "Date of birth is required";
const BIRTH_DATE_PARTIAL = "Enter the whole date: day, month and year.";
const BIRTH_DATE_RANGE = "Enter a date between 1 January 1900 and today.";

const signupSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100, "Name is too long"),
  phoneNumber: z
    .string()
    .trim()
    .min(10, "Please enter a valid phone number")
    .max(30, "Please enter a valid phone number")
    .regex(/^[0-9+\-\s()]+$/, "Invalid phone number format"),
  // The same range the server enforces, checked against this device's date;
  // the server's UTC check is the one that counts. No message names an age.
  birthDate: z
    .string()
    .min(1, BIRTH_DATE_REQUIRED)
    .date(BIRTH_DATE_RANGE)
    .refine((date) => date >= "1900-01-01" && date <= localToday(), BIRTH_DATE_RANGE),
});

// Form order, so the first field that failed is the one that takes focus.
const FIELD_ORDER = ["name", "phoneNumber", "birthDate"] as const;

function localToday() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

type SignupFormData = z.infer<typeof signupSchema>;

// The fill and text colour are the same in every state, error included; only
// the border changes. Focus is the house outline, never a ring: a pale ring
// on a red border was all an invalid field showed (design-system.md). The error state once dropped the dark fill and
// text, which left typed text near-black on the dark card
// (docs/specs/auth/github-oauth.md).
function fieldClass(invalid: boolean) {
  // Edges, placeholders and the dark-mode outline clear 3:1 / 4.5:1 against
  // the card: gray-500 edge 4.8:1 on white, gray-400 5.6:1 on gray-800, the
  // accent outline only 2.6:1 on gray-800 so dark mode takes blue-400.
  return `mt-1 block w-full rounded-md border bg-white p-2.5 text-sm text-gray-900 shadow-sm transition-colors placeholder:text-gray-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent dark:bg-gray-700 dark:text-white dark:placeholder:text-gray-300 dark:focus-visible:outline-blue-400 ${
    invalid
      ? "border-red-500 dark:border-red-400"
      : "border-gray-500 focus:border-blue-500 dark:border-gray-400"
  }`;
}

export function SignUpForm({ initialName }: { initialName: string }) {
  const [serverError, setServerError] = useState<string | null>(null);
  const router = useRouter();

  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    formState: { errors, isSubmitting, submitCount },
  } = useForm<SignupFormData>({
    resolver: zodResolver(signupSchema),
    // react-hook-form focuses a failed field before it publishes the error,
    // so the reader would land on a field with no aria-invalid and no
    // message. Focus waits for the render that marks it instead (below).
    shouldFocusError: false,
    defaultValues: {
      name: initialName,
      phoneNumber: "",
      // Empty, never a default year: a neutral age screen suggests no answer.
      birthDate: "",
    },
  });

  // The field to focus once the submit that failed it has rendered: its
  // aria-invalid and aria-describedby are on the page, so the reader speaks
  // the field and its message together. Every submit ends in one render that
  // bumps submitCount, whatever the outcome.
  const focusAfterSubmit = useRef<keyof SignupFormData | null>(null);
  useEffect(() => {
    const field = focusAfterSubmit.current;
    focusAfterSubmit.current = null;
    if (field) setFocus(field);
  }, [submitCount, setFocus]);

  const birthDateInput = useRef<HTMLInputElement | null>(null);
  const birthDateField = register("birthDate");

  const onInvalid = (fieldErrors: FieldErrors<SignupFormData>) => {
    // A date the browser holds only part of reads as "", which the schema
    // can only call missing; the input itself knows it is half typed.
    if (fieldErrors.birthDate && birthDateInput.current?.validity.badInput) {
      setError("birthDate", { type: "manual", message: BIRTH_DATE_PARTIAL });
    }
    focusAfterSubmit.current = FIELD_ORDER.find((field) => fieldErrors[field]) ?? null;
  };

  const onSubmit = async (data: SignupFormData) => {
    setServerError(null);

    try {
      const response = await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      if (response.status === 401) {
        setServerError("Your session expired. Please sign in again.");
        return;
      }

      if (response.status === 409) {
        setError("phoneNumber", {
          type: "manual",
          message: "Phone number already registered.",
        });
        focusAfterSubmit.current = "phoneNumber";
        return;
      }

      if (!response.ok) {
        const payload = await response.json();
        // The account is gone and the browser marked; the landing page says so.
        if (response.status === 403 && payload.error?.code === "NOT_ELIGIBLE") {
          router.replace("/");
          router.refresh();
          return;
        }
        setServerError(
          payload.error?.message ?? "An unexpected error occurred.",
        );
        return;
      }

      router.replace("/");
      router.refresh();
    } catch {
      setServerError("Failed to connect to the server. Please try again.");
    }
  };

  return (
    // Scrolls when the card is taller than the screen (docs/specs/auth/github-oauth.md):
    // my-auto centres the card only while it fits, where justify-center would
    // push its top out of reach. The padding clears the nav: the dock on
    // phones (bottom-3 plus its height), the 160px rail from md.
    <main className="fixed inset-0 flex flex-col items-center overflow-y-auto overscroll-contain bg-gray-50 p-6 pb-28 md:pb-6 md:pl-46 dark:bg-gray-900">
      <div className="my-auto w-full max-w-md space-y-6 rounded-xl bg-white p-8 shadow-md dark:bg-gray-800">
        <header className="space-y-2 text-center">
          <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">
            Complete Your Profile
          </h1>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Emergency features require a valid phone number before accessing
            the app.
          </p>
        </header>

        {/* On the page before its text, so the message is announced; it
            takes the card's spacing only when it has something to say. */}
        <div
          role="alert"
          className={
            serverError
              ? "rounded-md bg-red-50 p-3 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-400"
              : "sr-only"
          }
        >
          {serverError}
        </div>

        {/* A press while saving is ignored here: the button stays focusable
            (aria-disabled) rather than dropping focus to the page. */}
        <form
          onSubmit={(event) => {
            if (isSubmitting) {
              event.preventDefault();
              return;
            }
            return handleSubmit(onSubmit, onInvalid)(event);
          }}
          className="space-y-4"
          noValidate
        >
          <p className="text-xs text-gray-600 dark:text-gray-400">
            <span aria-hidden="true" className="text-red-700 dark:text-red-400">*</span> Required
          </p>
          <div>
            <label
              htmlFor="name"
              className="block text-sm font-medium text-gray-700 dark:text-gray-300"
            >
              Name <span aria-hidden="true" className="text-red-700 dark:text-red-400">*</span>
            </label>
            <input
              id="name"
              type="text"
              autoComplete="name"
              aria-required="true"
              aria-invalid={!!errors.name}
              aria-describedby={errors.name ? "name-error" : undefined}
              className={fieldClass(!!errors.name)}
              {...register("name")}
            />
            {errors.name && (
              <p
                id="name-error"
                className="mt-1 text-xs text-red-600 dark:text-red-400"
              >
                {errors.name.message}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="phoneNumber"
              className="block text-sm font-medium text-gray-700 dark:text-gray-300"
            >
              Phone Number <span aria-hidden="true" className="text-red-700 dark:text-red-400">*</span>
            </label>
            <input
              id="phoneNumber"
              type="tel"
              autoComplete="tel"
              aria-required="true"
              placeholder="e.g. 123-456-7890"
              aria-invalid={!!errors.phoneNumber}
              aria-describedby={
                errors.phoneNumber ? "phone-error" : undefined
              }
              className={fieldClass(!!errors.phoneNumber)}
              {...register("phoneNumber")}
            />
            {errors.phoneNumber && (
              <p
                id="phone-error"
                className="mt-1 text-xs text-red-600 dark:text-red-400"
              >
                {errors.phoneNumber.message}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="birthDate"
              className="block text-sm font-medium text-gray-700 dark:text-gray-300"
            >
              Date of Birth <span aria-hidden="true" className="text-red-700 dark:text-red-400">*</span>
            </label>
            {/* No max: today differs between server render and device, and a
                mismatched attribute breaks hydration; the schema checks it.
                color-scheme keeps the picker icon visible on the dark field. */}
            <input
              id="birthDate"
              type="date"
              autoComplete="bday"
              aria-required="true"
              min="1900-01-01"
              aria-invalid={!!errors.birthDate}
              aria-describedby={errors.birthDate ? "birth-date-error" : undefined}
              className={`${fieldClass(!!errors.birthDate)} dark:[color-scheme:dark]`}
              {...birthDateField}
              ref={(element) => {
                birthDateField.ref(element);
                birthDateInput.current = element;
              }}
            />
            {errors.birthDate && (
              <p
                id="birth-date-error"
                className="mt-1 text-xs text-red-600 dark:text-red-400"
              >
                {errors.birthDate.message}
              </p>
            )}
          </div>

          <button
            type="submit"
            aria-disabled={isSubmitting || undefined}
            className="w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white shadow hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-50 dark:focus-visible:outline-blue-400"
          >
            {isSubmitting ? "Saving..." : "Continue to App"}
          </button>
        </form>
      </div>
    </main>
  );
}
