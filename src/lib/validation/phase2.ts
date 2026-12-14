import { z } from "@/lib/validation/zod";
import { uuidSchema } from "@/lib/validation/phase1";

export const pushSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .trim()
    .url("validation.invalidEndpoint")
    .max(2048)
    .refine((val) => {
      try {
        return new URL(val).protocol === "https:";
      } catch {
        return false;
      }
    }, "validation.invalidEndpoint"),
  keys: z.object({
    p256dh: z.string().trim().min(10).max(512),
    auth: z.string().trim().min(8).max(512),
  }),
});

export const notificationsReadSchema = z
  .object({
    id: uuidSchema.optional(),
    all: z.boolean().optional(),
  })
  .refine((v) => Boolean(v.id) || v.all === true, {
    message: "validation.invalidNotificationTarget",
  });

export const telegramWebhookUpdateSchema = z.object({
  update_id: z.number().optional(),
  message: z
    .object({
      message_id: z.number().optional(),
      text: z.string().max(500).optional(),
      chat: z.object({
        id: z.union([z.number(), z.string()]),
        type: z.string().optional(),
      }),
      from: z
        .object({
          id: z.union([z.number(), z.string()]),
          username: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
});
