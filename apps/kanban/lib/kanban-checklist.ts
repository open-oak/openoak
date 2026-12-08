import { z } from "zod";

export const MAX_CHECKLIST_ITEMS = 40;
export const MAX_CHECKLIST_TEXT_LENGTH = 160;
// PostgreSQL JSONB rejects NUL and unpaired UTF-16 surrogates.
const jsonText = (value: string) => !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value);
const itemSchema = z.object({
  id: z.string().min(1).max(64).refine(jsonText),
  text: z.string().trim().min(1).max(MAX_CHECKLIST_TEXT_LENGTH).refine(jsonText),
  checked: z.boolean(),
}).strict();

export const checklistSchema = z.array(itemSchema).max(MAX_CHECKLIST_ITEMS)
  .refine((items) => new Set(items.map((item) => item.id)).size === items.length, "Duplicate checklist item IDs");

export type ChecklistItem = z.infer<typeof itemSchema>;
