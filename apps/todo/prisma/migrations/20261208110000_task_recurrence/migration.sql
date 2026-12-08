ALTER TABLE "Task"
  ADD COLUMN "recurrence" JSONB,
  ADD COLUMN "repeatAdvanced" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "Task_recurrence_requires_due_date"
    CHECK ("recurrence" IS NULL OR "dueDate" IS NOT NULL);
