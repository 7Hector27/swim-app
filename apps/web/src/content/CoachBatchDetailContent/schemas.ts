import { z } from "zod";

export const CoachBatchActionStateSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("idle") }),
  z.object({ status: z.literal("success") }),
  z.object({ status: z.literal("error"), message: z.string() }),
]);
export type CoachBatchActionState = z.infer<typeof CoachBatchActionStateSchema>;
