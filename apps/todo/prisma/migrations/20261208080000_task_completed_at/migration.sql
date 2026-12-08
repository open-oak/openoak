BEGIN;

ALTER TABLE "Task" ADD COLUMN "completedAt" TIMESTAMP(3);

-- Existing rows have no completion history. Use their last edit as an estimate.
UPDATE "Task" SET "completedAt" = "updatedAt" WHERE "isCompleted";

-- All writers share this rule, including older app versions during rollout.
-- Keep the timestamp when a completion request is retried.
CREATE FUNCTION todo_set_task_completed_at() RETURNS trigger AS $$
BEGIN
    IF NOT NEW."isCompleted" THEN
        NEW."completedAt" := NULL;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD."isCompleted" THEN
            NEW."completedAt" := OLD."completedAt";
        ELSE
            NEW."completedAt" := statement_timestamp() AT TIME ZONE 'UTC';
        END IF;
    ELSE
        -- A copy or restore can supply its original completion time.
        NEW."completedAt" := COALESCE(NEW."completedAt", statement_timestamp() AT TIME ZONE 'UTC');
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Task_set_completed_at"
BEFORE INSERT OR UPDATE OF "isCompleted", "completedAt" ON "Task"
FOR EACH ROW EXECUTE FUNCTION todo_set_task_completed_at();

COMMIT;
