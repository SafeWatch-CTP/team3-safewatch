"use client";

import {useEffect, useRef, useState} from 'react';
import {useRouter} from 'next/navigation';

// The body keys a contact 400 can name (ADR-0024), which are also the ids
// of the fields that edit them.
const FORM_FIELDS = ["firstName", "lastName", "phoneNumber", "email", "relationship"] as const;
type FormField = (typeof FORM_FIELDS)[number];
function isFormField(value: unknown): value is FormField {
    return typeof value === "string" && (FORM_FIELDS as readonly string[]).includes(value);
}

export type ContactFormValues = {
    firstName: string;
    lastName: string;
    phoneNumber: string;
    email?: string | null;
    relationship?: string | null;
    isPrimary?: boolean;
};

export function ContactForm({initial, onSaved, onDeleted}: {
    initial?: ContactFormValues & {id:string};
    onSaved: () => void;
    onDeleted?: () => void;
}) {
    const [firstName, setFirstName] = useState(initial?.firstName ?? "");
    const [lastName, setLastName] = useState(initial?.lastName ?? "");
    const [phoneNumber, setPhoneNumber] = useState(initial?.phoneNumber ?? "");
    const [email, setEmail] = useState(initial?.email ?? "");
    const [relationship, setRelationship] = useState(initial?.relationship ?? "");
    const [isPrimary, setIsPrimary] = useState(initial?.isPrimary ?? false);
    const [status, setStatus] = useState<"idle" | "saving" | "deleting" | "error">("idle");
    const [message, setMessage] = useState<string | null>(null);
    // Delete is two-step rather than immediate. A nested <dialog> inside the
    // sheet would also work, but swapping these buttons in place keeps the
    // contact's name in front of the person doing the deleting.
    const [confirmingDelete, setConfirmingDelete] = useState(false);
    const router = useRouter();
    // Each half of the delete swap removes the button that was pressed, so
    // focus follows it: into Keep when the question appears, back to
    // "Remove this contact" when it goes (Keep, or a failed delete).
    const keepButton = useRef<HTMLButtonElement>(null);
    const removeEntry = useRef<HTMLButtonElement>(null);
    const askedBefore = useRef(false);
    useEffect(() => {
        if (confirmingDelete) keepButton.current?.focus();
        // Only when the question took the focus with it: a user who tabbed on
        // while a slow delete failed keeps their place.
        else if (askedBefore.current && (!document.activeElement || document.activeElement === document.body)) {
            removeEntry.current?.focus();
        }
        askedBefore.current = confirmingDelete;
    }, [confirmingDelete]);

    // A 400 that names its field (ADR-0024) marks that field alone: invalid,
    // described by the message under it, and focused, so a screen reader
    // reads the field and what is wrong with it together. Any other failure
    // keeps the message above the form.
    const [fieldError, setFieldError] = useState<{field: FormField; message: string} | null>(null);

    useEffect(() => {
        if (fieldError) document.getElementById(fieldError.field)?.focus();
    }, [fieldError]);

    function fieldA11y(field: FormField) {
        if (fieldError?.field === field) {
            return {"aria-invalid": true, "aria-describedby": `${field}-error`};
        }
        return {"aria-describedby": message ? "contact-form-error" : undefined};
    }

    function fieldErrorText(field: FormField) {
        return fieldError?.field === field ? (
            <p id={`${field}-error`} className="text-xs text-red-700">{fieldError.message}</p>
        ) : null;
    }

    // Editing the field in error clears its mark.
    function edited(field: FormField) {
        if (fieldError?.field === field) setFieldError(null);
    }

    async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        if (status === "saving" || status === "deleting") return;

        const payload = {
            firstName,
            lastName,
            phoneNumber,
            email,
            relationship: relationship || undefined,
            isPrimary,
        };

        setStatus("saving");
        setMessage(null);
        setFieldError(null);
        
        try {
            const res = await fetch(
                initial ? `/api/v1/contacts/${initial.id}` : "/api/v1/contacts", 
                {
                    method: initial ? "PUT" : "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify(payload),
                },
            );
            
            if (!res.ok) {
                const body = await res.json().catch(() => null);
                const text: string = body?.error?.message ?? "Could not save this contact.";
                const field: unknown = body?.error?.field;
                if (isFormField(field)) setFieldError({field, message: text});
                else setMessage(text);
                setStatus("error");
                return;
            }

            if(!initial) {
                setFirstName("");
                setLastName("");
                setPhoneNumber("");
                setEmail("");
                setRelationship("");
                setIsPrimary(false);
            }

            setStatus("idle");
            router.refresh();
            onSaved();
        } catch {
            setMessage("Could not reach the server. Check your connection and try again.");
            setStatus("error");
        
        }
       
    }

    async function handleDelete() {
        if (!initial || status === "saving" || status === "deleting") return;

        setStatus("deleting");
        setMessage(null);

        try {
            const res = await fetch(`/api/v1/contacts/${initial.id}`, {method: "DELETE"});

            // 204 carries no body, so only a failure has one to read.
            if (!res.ok) {
                const body = await res.json().catch(() => null);
                setMessage(body?.error?.message ?? "Could not delete this contact.");
                setStatus("error");
                setConfirmingDelete(false);
                return;
            }

            setStatus("idle");
            router.refresh();
            (onDeleted ?? onSaved)();
        } catch {
            setMessage("Could not reach the server. Check your connection and try again.");
            setStatus("error");
            setConfirmingDelete(false);
        }
    }

    const busy = status === "saving" || status === "deleting";

    return (
        <div>
            <form onSubmit={handleSubmit} className= "flex flex-col gap-4">
                {/* The asterisks are aria-hidden: each required field says so
                    itself (aria-required), and this line explains the mark. */}
                <p className="text-xs text-muted"><span aria-hidden="true" className="text-accent">*</span> Required</p>
                {message && (
                    <p role="alert" id="contact-form-error" className= "rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                        {message}
                    </p>
                )}
                <div className= "flex flex-col gap-1">
                    <label htmlFor= "firstName" className= "text-[11px] uppercase tracking-widest text-muted">First Name <span aria-hidden="true" className= "text-accent">*</span></label>
                    <input
                        id= "firstName"
                        required
                        aria-required="true"
                        {...fieldA11y("firstName")}
                        type= "text"
                        placeholder="Alex"
                        value={firstName}
                        onChange={(e) => { setFirstName(e.target.value); edited("firstName"); }}
                        className= "min-h-11 w-full rounded-lg border border-muted/70 bg-surface/75 aria-invalid:border-red-600 px-3 py-2 text-fg backdrop-blur-sm placeholder:text-muted focus-visible:border-accent focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    />
                    {fieldErrorText("firstName")}
                </div>
                <div className= "flex flex-col gap-1">
                    <label htmlFor= "lastName" className= "text-[11px] uppercase tracking-widest text-muted">Last Name <span aria-hidden="true" className= "text-accent">*</span></label>
                    <input
                        id= "lastName"
                        required
                        aria-required="true"
                        {...fieldA11y("lastName")}
                        type= "text"
                        placeholder= "Chalif"
                        value= {lastName}
                        onChange={(e) => { setLastName(e.target.value); edited("lastName"); }}
                        className= "min-h-11 w-full rounded-lg border border-muted/70 bg-surface/75 aria-invalid:border-red-600 px-3 py-2 text-fg backdrop-blur-sm placeholder:text-muted focus-visible:border-accent focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    />
                    {fieldErrorText("lastName")}
                </div>
                    <div className= "flex flex-col gap-1">
                        <label htmlFor= "phoneNumber" className= "text-[11px] uppercase tracking-widest text-muted">Phone Number <span aria-hidden="true" className= "text-accent">*</span></label>
                        <input
                            id= "phoneNumber"
                        required
                        aria-required="true"
                        {...fieldA11y("phoneNumber")}
                            type= "tel"
                            placeholder= "561-309-3489"
                            value= {phoneNumber}
                            onChange={(e) => { setPhoneNumber(e.target.value); edited("phoneNumber"); }}
                            className= "min-h-11 w-full rounded-lg border border-muted/70 bg-surface/75 aria-invalid:border-red-600 px-3 py-2 text-fg backdrop-blur-sm placeholder:text-muted focus-visible:border-accent focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        />
                    {fieldErrorText("phoneNumber")}
                    </div>
                    <div className= "flex flex-col gap-1">
                        <label htmlFor= "email" className= "text-[11px] uppercase tracking-widest text-muted">Email</label>
                        <input
                            id= "email"
                            type= "email"
                            {...fieldA11y("email")}
                            placeholder= "bearthecat@gmail.com"
                            value= {email}
                            onChange={(e) => { setEmail(e.target.value); edited("email"); }}
                            className= "min-h-11 w-full rounded-lg border border-muted/70 bg-surface/75 aria-invalid:border-red-600 px-3 py-2 text-fg backdrop-blur-sm placeholder:text-muted focus-visible:border-accent focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        />
                    {fieldErrorText("email")}
                    </div>
                <div className= "grid grid-cols-2 gap-3">
                    <div className= "flex flex-col gap-1">
                        <label htmlFor= "relationship" className= "text-[11px] uppercase tracking-widest text-muted">Relationship</label>
                        <select
                            id= "relationship"
                            {...fieldA11y("relationship")}
                            value= {relationship}
                            onChange={(e) => { setRelationship(e.target.value); edited("relationship"); }}
                            className= "h-11 w-full rounded-lg border border-muted/70 bg-surface/75 aria-invalid:border-red-600 px-3 text-fg backdrop-blur-sm focus-visible:border-accent focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        >
                            <option value= "">Select</option>
                            <option value= "PARENT">Parent</option>
                            <option value= "SPOUSE">Spouse</option>
                            <option value= "SIBLING">Sibling</option>
                            <option value= "FRIEND">Friend</option>
                            <option value= "OTHER">Other</option>
                        </select>
                        {fieldErrorText("relationship")}
                    </div>
                    <label className= "flex flex-col gap-1 pl-4 text-[11px] uppercase tracking-widest text-muted">
                        Primary Contact?
                        <span className= "flex h-11 items-center gap-3 text-base normal-case tracking-normal">
                            <input
                                type= "checkbox"
                                checked= {isPrimary}
                                onChange= {(e) => setIsPrimary(e.target.checked)}
                                className= "peer sr-only"
                            />
                            <span className= "relative h-6 w-11 shrink-0 rounded-full bg-accent/20 ring-1 ring-inset ring-accent/20 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent transition-colors peer-checked:bg-accent peer-checked:ring-transparent after:absolute after:left-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:shadow-[0_1px_3px_rgba(54,88,231,0.35)] after:transition-transform peer-checked:after:translate-x-5" />
                            {isPrimary ? "Yes" : "No"}
                        </span>
                    </label>
                </div>
                    <button type="submit" 
                    disabled={!firstName.trim() || !lastName.trim() || !phoneNumber.trim()}
                    aria-disabled={busy || undefined}
                    className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50 bg-linear-to-r from-accent to-accent-deep text-white hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent min-h-11 font-medium text-sm px-4 py-2.5 text-center leading-5 rounded-2xl transition active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:brightness-100">Save Contact</button>
            </form>

            {/* Only an existing contact can be deleted, so this is absent on
                the Add tab. Deleting is destructive but not an emergency:
                `muted`, never red, so red keeps meaning SOS. */}
            {initial && (
                <div className="mt-4 border-t border-border pt-4">
                    {confirmingDelete ? (
                        <div role="group" aria-labelledby="delete-confirm-label" className="flex flex-col gap-3">
                            <p id="delete-confirm-label" className="text-sm text-muted">
                                Remove <span className="font-semibold text-fg">{initial.firstName} {initial.lastName}</span> from your contacts? They will stop being notified when you press SOS.
                            </p>
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={handleDelete}
                                    aria-disabled={busy || undefined}
                                    className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50 flex-1 min-h-11 rounded-2xl bg-muted px-4 py-2.5 text-sm font-medium leading-5 text-white transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {status === "deleting" ? "Removing..." : "Remove contact"}
                                </button>
                                <button
                                    ref={keepButton}
                                    type="button"
                                    onClick={() => { if (!busy) setConfirmingDelete(false); }}
                                    aria-disabled={busy || undefined}
                                    className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50 min-h-11 flex-1 rounded-2xl border border-border bg-surface px-4 py-2.5 text-sm font-medium leading-5 text-fg transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent hover:bg-tint active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    Keep
                                </button>
                            </div>
                        </div>
                    ) : (
                        <button
                            ref={removeEntry}
                            type="button"
                            onClick={() => { if (!busy) setConfirmingDelete(true); }}
                            aria-disabled={busy || undefined}
                            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50 min-h-11 w-full rounded-2xl border border-border bg-surface px-4 py-2.5 text-sm font-medium leading-5 text-muted transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent hover:bg-tint hover:text-fg active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            Remove this contact
                        </button>
                    )}
                </div>
            )}
        </div>
    )
}