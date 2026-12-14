import { z } from "@/lib/validation/zod";
import { uuidSchema } from "@/lib/validation/phase1";

export const UNUSUAL_ALERT_SENSITIVITIES = ["low", "medium", "high"] as const;

export const unusualAlertSensitivitySchema = z.enum(["low", "medium", "high"]);

export const unusualAlertFeedbackSchema = z
  .object({
    alertId: uuidSchema.optional(),
    notificationId: uuidSchema.optional(),
    action: z.enum(["normal", "dismiss"]).default("normal"),
  })
  .refine((v) => Boolean(v.alertId || v.notificationId), {
    message: "validation.required",
  });
