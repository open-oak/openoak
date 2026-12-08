BEGIN;

ALTER TABLE "TodoProfile"
  ADD COLUMN "timeZone" TEXT NOT NULL DEFAULT 'UTC',
  ADD COLUMN "showAllTasks" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "showCompletedTasks" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Task" ADD COLUMN "myDayDate" DATE;
ALTER TABLE "TaskPersonalState" ADD COLUMN "myDayDate" DATE;

-- Use the UTC calendar date at migration time for existing pins.
UPDATE "Task" SET "myDayDate" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date WHERE "isMyDay";
UPDATE "TaskPersonalState" SET "myDayDate" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date WHERE "isMyDay";

CREATE INDEX "Task_userId_myDayDate_isCompleted_idx" ON "Task"("userId", "myDayDate", "isCompleted");
CREATE INDEX "TaskPersonalState_userId_myDayDate_taskId_idx" ON "TaskPersonalState"("userId", "myDayDate", "taskId");
CREATE INDEX "Task_listId_isCompleted_completedAt_idx" ON "Task"("listId", "isCompleted", "completedAt" DESC);
CREATE INDEX "Task_listId_isCompleted_dueDate_idx" ON "Task"("listId", "isCompleted", "dueDate");

COMMIT;
