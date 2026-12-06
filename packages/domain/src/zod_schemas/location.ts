import { z } from "zod";

// No @project/db import here: the location form imports this file directly,
// and it must stay safe to bundle for the browser.
export const updateLocationSchema = z.object({
  latitude: z
    .number({ required_error: "Latitude is required.", invalid_type_error: "Latitude must be a number." })
    .min(-90, "Latitude must be between -90 and 90.")
    .max(90, "Latitude must be between -90 and 90."),
  longitude: z
    .number({ required_error: "Longitude is required.", invalid_type_error: "Longitude must be a number." })
    .min(-180, "Longitude must be between -180 and 180.")
    .max(180, "Longitude must be between -180 and 180."),
});

export type UpdateLocationInput = z.infer<typeof updateLocationSchema>;

// The address form checks this before sending; GET /api/v1/geocode checks it again.
export const geocodeQuerySchema = z.object({
  q: z
    .string({ required_error: "Enter an address.", invalid_type_error: "Enter an address." })
    .trim()
    .min(3, "Enter at least 3 characters of the address.")
    .max(200, "Keep the address under 200 characters."),
});

export type GeocodeQueryInput = z.infer<typeof geocodeQuerySchema>;
