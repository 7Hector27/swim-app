import { z } from "zod";
import { CoachBookingWarningsSchema } from "@swim-app/shared";

export const CoachRescheduleStateSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("idle") }),
  z.object({
    status: z.literal("error"),
    message: z.string(),
    // The API's error code, when it sent one.
    code: z.string().optional(),
  }),
  // A custom time breaks limits the coach hasn't accepted yet.
  z.object({ status: z.literal("warnings"), warnings: CoachBookingWarningsSchema }),
]);
export type CoachRescheduleState = z.infer<typeof CoachRescheduleStateSchema>;
