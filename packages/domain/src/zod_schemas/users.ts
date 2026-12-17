import { z } from "zod";

// Profile completion and its date-of-birth question: docs/specs/auth/github-oauth.md.
// No message here names an age: the question is a neutral screen.
// Imports nothing but zod: the /signup form reuses BirthDateSchema in the
// browser, so client and server judge a date the same way.

const MINIMUM_AGE = 13;
const EARLIEST_BIRTH_DATE = "1900-01-01";
const BIRTH_DATE_REQUIRED = "Date of birth is required";
const BIRTH_DATE_RANGE = "Enter a date between 1 January 1900 and today.";

/** Today's UTC calendar date as YYYY-MM-DD, the day age is counted against. */
function utcToday(now: Date): string {
    return now.toISOString().slice(0, 10);
}

// A real calendar date in YYYY-MM-DD, not in the future, not before 1900.
// YYYY-MM-DD strings compare correctly as strings. Empty is "required", alone:
// the pipe stops there, so no range message follows it.
export const BirthDateSchema = z
    .string({ required_error: BIRTH_DATE_REQUIRED, invalid_type_error: BIRTH_DATE_RANGE })
    .min(1, BIRTH_DATE_REQUIRED)
    .pipe(
        z
            .string()
            .date(BIRTH_DATE_RANGE)
            .refine((date) => date >= EARLIEST_BIRTH_DATE && date <= utcToday(new Date()), BIRTH_DATE_RANGE),
    );

export const CompleteUserProfileSchema = z.object({
    name: z.string().trim().min(1, "Name is required").max(100, "Name is too long"),
    phoneNumber: z
        .string()
        .trim()
        .min(10, "Invalid phone number")
        .max(30, "Invalid phone number")
        .regex(/^[0-9+\-\s()]+$/, "Invalid phone number"),
    birthDate: BirthDateSchema,
});

export type CompleteUserProfileInput = z.infer<typeof CompleteUserProfileSchema>;

/**
 * Whether someone born on `birthDate` (YYYY-MM-DD) is under 13 on `now`'s UTC
 * date. The thirteenth birthday counts as 13. A 29 February birthday reaches
 * it on 1 March in a non-leap year, which is what Date.UTC rolls over to.
 */
export function isUnderMinimumAge(birthDate: string, now: Date = new Date()): boolean {
    const [year, month, day] = birthDate.split("-").map(Number);
    const birthday = Date.UTC(year + MINIMUM_AGE, month - 1, day);
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return today < birthday;
}
