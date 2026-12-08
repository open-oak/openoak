ALTER TABLE "TodoProfile" ADD COLUMN "showTaskTextInNotifications" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Task"
  ADD COLUMN "reminderAt" TIMESTAMP(3),
  ADD COLUMN "reminderZone" TEXT,
  ADD COLUMN "reminderTime" TEXT,
  ADD COLUMN "reminderUserId" TEXT,
  ADD CONSTRAINT "Task_reminder_schedule_check" CHECK (
    ("reminderAt" IS NULL AND "reminderZone" IS NULL AND "reminderTime" IS NULL AND "reminderUserId" IS NULL)
    OR ("reminderAt" IS NOT NULL AND "reminderZone" IS NOT NULL AND "reminderTime" IS NOT NULL)
  ),
  ADD CONSTRAINT "Task_reminderUserId_fkey" FOREIGN KEY ("reminderUserId") REFERENCES "TodoProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Task_reminderAt_isCompleted_idx" ON "Task"("reminderAt", "isCompleted");
CREATE INDEX "Task_reminderUserId_idx" ON "Task"("reminderUserId");

CREATE TABLE "TodoPushSubscription" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "TodoProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "endpoint" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "TodoPushSubscription_endpoint_key" ON "TodoPushSubscription"("endpoint");
CREATE INDEX "TodoPushSubscription_userId_idx" ON "TodoPushSubscription"("userId");

CREATE TYPE "TodoReminderStatus" AS ENUM ('claimed', 'sent', 'retry', 'failed', 'skipped');
CREATE TABLE "TodoReminderDelivery" (
  "taskId" TEXT NOT NULL,
  "reminderAt" TIMESTAMP(3) NOT NULL,
  "deviceId" TEXT NOT NULL,
  "status" "TodoReminderStatus" NOT NULL,
  "attempts" INTEGER NOT NULL,
  "nextAttemptAt" TIMESTAMP(3),
  PRIMARY KEY ("taskId", "reminderAt", "deviceId")
);
CREATE INDEX "TodoReminderDelivery_reminderAt_idx" ON "TodoReminderDelivery"("reminderAt");
