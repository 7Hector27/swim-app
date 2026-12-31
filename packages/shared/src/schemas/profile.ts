import { z } from "zod";

export const MeResponseSchema = z.object({
  email: z.string(),
  fullName: z.string().nullable(),
  phone: z.string().nullable(),
  role: z.enum(["coach", "parent"]),
});

export type MeResponse = z.infer<typeof MeResponseSchema>;

const PHONE_CHARACTERS = /^[\d\s().+-]+$/;

// Ten digits in any usual format, with an optional leading 1 or +1.
function isTenDigitPhone(phone: string): boolean {
  if (!PHONE_CHARACTERS.test(phone)) return false;
  const digits = phone.replace(/\D/g, "");
  return digits.length === 10 || (digits.length === 11 && digits.startsWith("1"));
}

export const PatchMeBodySchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(1, "Enter your name.")
      .max(100, "Use 100 characters or fewer.")
      .optional(),
    phone: z
      .string()
      .trim()
      .max(30, "Enter a 10-digit phone number.")
      .refine(isTenDigitPhone, "Enter a 10-digit phone number.")
      .nullable()
      .optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, {
    message: "At least one field is required",
  });

export type PatchMeBody = z.infer<typeof PatchMeBodySchema>;

export const CoachPingResponseSchema = z.object({
  pong: z.literal(true),
});

export type CoachPingResponse = z.infer<typeof CoachPingResponseSchema>;
