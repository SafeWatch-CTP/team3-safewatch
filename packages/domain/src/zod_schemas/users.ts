import { z } from "zod";

export const CompleteUserProfileSchema = z.object({
    name: z.string().trim().min(1, "Name is required").max(100, "Name is too long"),
    phoneNumber: z
        .string()
        .trim()
        .min(10, "Invalid phone number")
        .max(30, "Invalid phone number")
        .regex(/^[0-9+\-\s()]+$/, "Invalid phone number"),
});

export type CompleteUserProfileInput = z.infer<typeof CompleteUserProfileSchema>;