import { z } from "zod";

export const CoachRescheduleStateSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("idle") }),
  z.object({
    status: z.literal("error"),
    message: z.string(),
    // The API's error code, when it sent one.
    code: z.string().optional(),
  }),
]);
export type CoachRescheduleState = z.infer<typeof CoachRescheduleStateSchema>;
