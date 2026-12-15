/**
 * How a contact's saved values are read out loud on the screen. Kept out of
 * the components so it can be unit tested in node, like orbit-seats.ts.
 * Behavior: docs/specs/contact-management.md
 */

// A phone number is shown masked: enough to recognize whose it is, not enough
// to read over a shoulder. Nothing here changes what is saved or what the call
// button dials — this is display only.
export const PHONE_MASK = "••••";

/** The last four digits behind a mask, e.g. "•••• 4759". */
export function maskPhone(phoneNumber: string): string {
    const last4 = phoneNumber.replace(/\D/g, "").slice(-4);
    return last4.length === 4 ? `${PHONE_MASK} ${last4}` : PHONE_MASK;
}

/**
 * What a screen reader says instead. The mask is punctuation, which readers
 * either skip or spell out one bullet at a time, so the visible text is
 * hidden from them and this is read in its place.
 */
export function maskedPhoneLabel(phoneNumber: string): string {
    const last4 = phoneNumber.replace(/\D/g, "").slice(-4);
    return last4.length === 4 ? `Phone number ending in ${last4}` : "Phone number hidden";
}

/**
 * The relationship as a word rather than a shout. It is stored as an enum
 * member, so "FRIEND" becomes "Friend" without touching what was saved.
 */
export function relationshipLabel(relationship: string): string {
    return relationship.charAt(0).toUpperCase() + relationship.slice(1).toLowerCase();
}
