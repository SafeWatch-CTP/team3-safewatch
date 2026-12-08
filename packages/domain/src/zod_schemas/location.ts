import { z } from "zod";

// No @project/db import here: the location form imports this file directly,
// and it must stay safe to bundle for the browser.

// Redis GEOADD rejects latitudes beyond ±85.05112878 (the Web Mercator
// limit), so the schema stops just inside it instead of letting Redis fail.
export const MAX_LOCATION_LATITUDE = 85.05;
const LATITUDE_RANGE = `Latitude must be between -${MAX_LOCATION_LATITUDE} and ${MAX_LOCATION_LATITUDE}.`;

export const updateLocationSchema = z.object({
  latitude: z
    .number({ required_error: "Latitude is required.", invalid_type_error: "Latitude must be a number." })
    .min(-MAX_LOCATION_LATITUDE, LATITUDE_RANGE)
    .max(MAX_LOCATION_LATITUDE, LATITUDE_RANGE),
  longitude: z
    .number({ required_error: "Longitude is required.", invalid_type_error: "Longitude must be a number." })
    .min(-180, "Longitude must be between -180 and 180.")
    .max(180, "Longitude must be between -180 and 180."),
});

export type UpdateLocationInput = z.infer<typeof updateLocationSchema>;

// Query-string numbers arrive as text; an empty or non-numeric one is an error,
// never 0.
function coordinateParam(min: number, max: number, message: string) {
  return z
    .string()
    .trim()
    .min(1, message)
    .transform(Number)
    .pipe(z.number({ invalid_type_error: message }).finite(message).min(min, message).max(max, message))
    .optional();
}

// The address field checks this before sending; GET /api/v1/geocode checks it
// again. lat/lon are an optional area to bias results toward.
export const geocodeQuerySchema = z
  .object({
    q: z
      .string({ required_error: "Enter an address.", invalid_type_error: "Enter an address." })
      .trim()
      .min(3, "Enter at least 3 characters of the address.")
      .max(200, "Keep the address under 200 characters."),
    lat: coordinateParam(-90, 90, "lat must be a number between -90 and 90."),
    lon: coordinateParam(-180, 180, "lon must be a number between -180 and 180."),
  })
  .refine((query) => (query.lat === undefined) === (query.lon === undefined), {
    message: "Send lat and lon together, or neither.",
  });

export type GeocodeQueryInput = z.infer<typeof geocodeQuerySchema>;
