import { z } from "@/lib/validation/zod";
import { isoDateSchema } from "@/lib/validation/phase1";

export const periodModeSchema = z.enum(["day", "week", "month"]);
export type PeriodMode = z.infer<typeof periodModeSchema>;

export const analyticsQuerySchema = z.object({
  mode: periodModeSchema.default("month"),
  anchor: isoDateSchema.optional(),
  memberId: z.string().trim().max(64).optional(),
});
