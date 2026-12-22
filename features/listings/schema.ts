import { z } from "zod";

import { indianPhoneSchema } from "@/features/auth/schema";
import { isGoogleMapsUrl } from "@/lib/maps";

/**
 * Listing form validation. Mirrors the database constraints in
 * supabase/migrations/0005 so the user sees a field error before the
 * database would reject the row, and the database stays the final authority.
 *
 * Numbers arrive as strings from FormData, hence z.coerce.
 */

export const propertyTypeValues = ["pg", "shared_room", "single_room", "flat", "hostel"] as const;
export const furnishingValues = ["furnished", "semi_furnished", "unfurnished"] as const;
export const genderPreferenceValues = ["any", "male", "female"] as const;
export const listingIntentValues = ["draft", "submit"] as const;
export const electricityBillingValues = ["included", "metered"] as const;
export const billValues = ["water", "wifi", "cooking_gas", "housekeeping", "food"] as const;
export const guestPolicyValues = ["anytime", "until", "not_allowed"] as const;
/** Sentinel the city picker sends when the owner types a city that is not listed. */
export const OTHER_CITY = "other";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .transform((v) => (v.length === 0 ? null : v))
    .nullable()
    .optional();

/**
 * Plain digits only (optionally 2 decimals). `Number("1e5")` is 100000, so without
 * this a crafted or pasted "1e5", "+5" or "0x10" would slip past z.coerce. Anything
 * else becomes NaN, which the number schema rejects with the field's message.
 */
const digitsOnly = (allowDecimals: boolean) => (v: unknown) => {
  if (typeof v !== "string") return v;
  const trimmed = v.trim();
  if (trimmed === "") return v;
  return (allowDecimals ? /^\d+(\.\d{1,2})?$/ : /^\d+$/).test(trimmed) ? trimmed : Number.NaN;
};

const wholeNumber = (message: string) =>
  z.preprocess(digitsOnly(false), z.coerce.number({ message }).int(message));

const timeOfDay = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "Pick a time")
  .transform((v) => v.slice(0, 5));

const optionalTime = z
  .string()
  .trim()
  .transform((v) => (v.length === 0 ? null : v))
  .nullable()
  .optional()
  .pipe(timeOfDay.nullable().optional());

const yesNo = z
  .enum(["yes", "no"])
  .default("no")
  .transform((v) => v === "yes");

const checkboxList = <T extends string>(values: readonly [T, ...T[]]) =>
  z
    .preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(z.enum(values)))
    .transform((v) => Array.from(new Set(v)));

const money = (label: string, min: number) =>
  z.preprocess(digitsOnly(true), z.coerce.number({ message: `${label} must be a number` })).pipe(
    z
      .number()
      .min(
        min,
        min > 0
          ? `${label} must be at least ₹${min.toLocaleString("en-IN")}`
          : `${label} cannot be negative`,
      )
      .max(10_000_000, `${label} looks too large`),
  );

const optionalMoney = (label: string) =>
  z.preprocess((v) => (v === "" || v === undefined || v === null ? 0 : v), money(label, 0));

/** A coordinate from the browser's geolocation, sent in a hidden field; empty means none. */
const coordinate = (min: number, max: number) =>
  z.preprocess(
    (v) => (v === "" || v === undefined || v === null ? null : v),
    z.coerce.number().min(min).max(max).nullable(),
  );

export const listingFormSchema = z
  .object({
    intent: z.enum(listingIntentValues).default("draft"),
    title: z
      .string()
      .trim()
      .min(10, "Give the listing a descriptive title (10+ characters)")
      .max(150, "Use at most 150 characters"),
    description: optionalText(5000),
    propertyType: z.enum(propertyTypeValues, { message: "Select a property type" }),
    genderPreference: z.enum(genderPreferenceValues).default("any"),
    furnishing: z.enum(furnishingValues).default("unfurnished"),
    rentAmount: money("Monthly rent", 500),
    securityDeposit: optionalMoney("Security deposit"),
    maintenanceAmount: optionalMoney("Maintenance"),
    addressLine1: z
      .string()
      .trim()
      .min(5, "Enter the full address")
      .max(255, "Use at most 255 characters"),
    addressLine2: optionalText(255),
    locality: z
      .string()
      .trim()
      .min(2, "Enter the area or locality")
      .max(100, "Use at most 100 characters"),
    cityId: z.union([
      z.literal(OTHER_CITY),
      wholeNumber("Select a city").pipe(z.number().positive("Select a city")),
    ]),
    otherCity: optionalText(60),
    state: z.string().trim().min(2, "Enter the state").max(100, "Use at most 100 characters"),
    pincode: z
      .string()
      .trim()
      .regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit pincode"),
    // Google Maps location (issue #64): a pasted link, or the phone's coordinates.
    mapUrl: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? v : null))
      .refine((v) => v === null || isGoogleMapsUrl(v), {
        message:
          "Paste a Google Maps link (it starts with https://maps.app.goo.gl/ or https://www.google.com/maps)",
      }),
    latitude: coordinate(-90, 90),
    longitude: coordinate(-180, 180),
    totalRooms: wholeNumber("Enter the number of rooms").pipe(
      z.number().min(1, "At least 1 room").max(500, "At most 500 rooms"),
    ),
    availableRooms: wholeNumber("Enter available rooms").pipe(
      z.number().min(0, "Cannot be negative").max(500, "At most 500 rooms"),
    ),
    availableFrom: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date")
      .nullable()
      .optional()
      .or(z.literal("").transform(() => null)),
    minLeaseMonths: z.preprocess(
      (v) => (v === "" || v === undefined ? "1" : v),
      wholeNumber("Enter the minimum stay in months").pipe(
        z.number().min(1, "At least 1 month").max(24, "At most 24 months"),
      ),
    ),
    electricityBilling: z.enum(electricityBillingValues).default("included"),
    electricityRate: z.preprocess(
      (v) => (v === "" || v === undefined || v === null ? null : v),
      z
        .preprocess(digitsOnly(true), z.coerce.number({ message: "Enter the rate per unit" }))
        .pipe(z.number().min(0, "Cannot be negative").max(100, "At most ₹100 per unit"))
        .nullable(),
    ),
    includedBills: checkboxList(billValues),
    smokingAllowed: yesNo,
    drinkingAllowed: yesNo,
    gateClosingTime: optionalTime,
    guestPolicy: z.enum(guestPolicyValues).default("anytime"),
    guestsUntil: optionalTime,
    houseRules: optionalText(2000),
    contactPhone: indianPhoneSchema,
    altContactPhone: z
      .string()
      .trim()
      .transform((v) => (v.length === 0 ? null : v))
      .nullable()
      .optional()
      .pipe(indianPhoneSchema.nullable().optional()),
    amenities: z
      .preprocess(
        (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]),
        z.array(z.string().regex(/^[a-z0-9_]+$/)),
      )
      .transform((v) => Array.from(new Set(v))),
  })
  .refine((v) => v.availableRooms <= v.totalRooms, {
    path: ["availableRooms"],
    message: "Available rooms cannot exceed total rooms",
  })
  .refine(
    (v) => v.cityId !== OTHER_CITY || /^[A-Za-z][A-Za-z .'-]{1,59}$/.test(v.otherCity ?? ""),
    {
      path: ["otherCity"],
      message: "Enter the city name (letters only)",
    },
  )
  .refine((v) => (v.latitude === null) === (v.longitude === null), {
    path: ["mapUrl"],
    message: "The location from your phone is incomplete. Use it again or paste a link.",
  })
  .refine((v) => v.guestPolicy !== "until" || Boolean(v.guestsUntil), {
    path: ["guestsUntil"],
    message: "Pick the time guests must leave by",
  });

export type ListingFormInput = z.input<typeof listingFormSchema>;
export type ListingFormValues = z.output<typeof listingFormSchema>;

/**
 * Maps validated form values to the properties table shape (snake_case).
 * `cityId` must already be resolved to a real id (see resolveCityId in owner-actions).
 */
export function toPropertyRow(values: ListingFormValues, cityId: number) {
  return {
    title: values.title,
    description: values.description ?? null,
    property_type: values.propertyType,
    gender_preference: values.genderPreference,
    furnishing: values.furnishing,
    rent_amount: values.rentAmount,
    security_deposit: values.securityDeposit,
    maintenance_amount: values.maintenanceAmount,
    address_line1: values.addressLine1,
    address_line2: values.addressLine2 ?? null,
    locality: values.locality,
    city_id: cityId,
    state: values.state,
    pincode: values.pincode,
    map_url: values.mapUrl,
    latitude: values.latitude,
    longitude: values.longitude,
    total_rooms: values.totalRooms,
    available_rooms: values.availableRooms,
    available_from: values.availableFrom ?? null,
    min_lease_months: values.minLeaseMonths,
    electricity_billing: values.electricityBilling,
    electricity_rate: values.electricityBilling === "metered" ? values.electricityRate : null,
    included_bills: values.includedBills,
    smoking_allowed: values.smokingAllowed,
    drinking_allowed: values.drinkingAllowed,
    gate_closing_time: values.gateClosingTime ?? null,
    guest_policy: values.guestPolicy,
    guests_until: values.guestPolicy === "until" ? (values.guestsUntil ?? null) : null,
    house_rules: values.houseRules ?? null,
    contact_phone: values.contactPhone,
    alt_contact_phone: values.altContactPhone ?? null,
  };
}

/** Photo rules shared by the client uploader and the server registration action. */
export const photoRules = {
  maxFiles: 10,
  maxSourceBytes: 5 * 1024 * 1024,
  targetBytes: 1.2 * 1024 * 1024,
  maxEdge: 1600,
  acceptedTypes: ["image/jpeg", "image/png", "image/webp"],
} as const;

export const registerPhotoSchema = z.object({
  propertyId: z.uuid(),
  storagePath: z
    .string()
    .regex(
      /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/,
      "Unexpected photo path",
    ),
  width: z.number().int().positive().max(10000),
  height: z.number().int().positive().max(10000),
  bytes: z.number().int().positive().max(photoRules.maxSourceBytes),
  /**
   * Perceptual hash (dHash, 16 hex characters) computed in the browser, or null
   * when the image could not be fingerprinted. The database rejects a photo that
   * matches one already in the listing (migration 0027).
   */
  phash: z
    .string()
    .regex(/^[0-9a-f]{16}$/, "Unexpected photo fingerprint")
    .nullable(),
});

export type RegisterPhotoInput = z.infer<typeof registerPhotoSchema>;
