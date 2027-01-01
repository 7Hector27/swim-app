import { z } from "zod";

const PHONE_MESSAGE = "Enter a 10-digit phone number.";
const PHONE_CHARACTERS = /^[\d\s().+-]+$/;

// Ten digits in any usual format, with an optional leading 1 or +1.
function isTenDigitPhone(phone: string): boolean {
  if (!PHONE_CHARACTERS.test(phone)) return false;
  const digits = phone.replace(/\D/g, "");
  return digits.length === 10 || (digits.length === 11 && digits.startsWith("1"));
}

// Shared by signup and the account page. Blank is sent as null.
export const PhoneSchema = z
  .string()
  .trim()
  .max(30, PHONE_MESSAGE)
  .refine(isTenDigitPhone, PHONE_MESSAGE);
