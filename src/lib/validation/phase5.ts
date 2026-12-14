import { z } from "@/lib/validation/zod";
import {
  isoDateSchema,
  needWantSchema,
  positiveMoneySchema,
  uuidSchema,
} from "@/lib/validation/phase1";
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  MAX_FILE_BYTES,
  MAX_RECEIPT_FILES,
  validateUploadFileLimits,
} from "@/lib/validation/quick-money";

export {
  ALLOWED_RECEIPT_MIME_TYPES,
  MAX_FILE_BYTES,
  MAX_RECEIPT_FILES,
  validateUploadFileLimits,
};

export const ALLOWED_IMPORT_EXTENSIONS = [".csv", ".xlsx", ".txt"] as const;

export const importSourceSchema = z.enum(["upi_bank", "excel_csv"]);

export const importRowCommitSchema = z.object({
  tx_date: isoDateSchema,
  amount: positiveMoneySchema,
  type: z.enum(["income", "expense"]),
  item: z.string().trim().min(1, "validation.required").max(200),
  note: z
    .string()
    .trim()
    .max(1000)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  category_id: uuidSchema.nullable().optional().default(null),
  need_want: needWantSchema.nullable().optional().default(null),
  merchant_key: z.string().trim().max(160).optional(),
});

export const importCommitBatchSchema = z.object({
  source: importSourceSchema,
  file_name: z
    .string()
    .trim()
    .max(180)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  rows: z.array(importRowCommitSchema).min(1).max(1000),
  skipped_count: z.number().int().min(0).max(5000).optional().default(0),
  needs_review_count: z.number().int().min(0).max(5000).optional().default(0),
  save_merchant_mappings: z.boolean().optional().default(true),
});

export const merchantMappingUpsertSchema = z.object({
  normalized_merchant: z.string().trim().min(1).max(160),
  category_id: uuidSchema,
  type: z.enum(["income", "expense"]).default("expense"),
});
