BEGIN;

-- Existing rows have a stable initial version (their primary key and NULL).
-- Assign revisions in the database so bulk writes, imports and older app
-- versions also invalidate sync. Adding nullable columns avoids a table rewrite.
ALTER TABLE "TodoProfile" ADD COLUMN "syncRevision" UUID;
ALTER TABLE "List" ADD COLUMN "syncRevision" UUID;
ALTER TABLE "Task" ADD COLUMN "syncRevision" UUID;
ALTER TABLE "Subtask" ADD COLUMN "syncRevision" UUID;
ALTER TABLE "TaskPersonalState" ADD COLUMN "syncRevision" UUID;

CREATE FUNCTION "set_todo_sync_revision"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."syncRevision" := gen_random_uuid();
  RETURN NEW;
END;
$$;

CREATE TRIGGER "TodoProfile_sync_revision" BEFORE INSERT OR UPDATE ON "TodoProfile"
FOR EACH ROW EXECUTE FUNCTION "set_todo_sync_revision"();
CREATE TRIGGER "List_sync_revision" BEFORE INSERT OR UPDATE ON "List"
FOR EACH ROW EXECUTE FUNCTION "set_todo_sync_revision"();
CREATE TRIGGER "Task_sync_revision" BEFORE INSERT OR UPDATE ON "Task"
FOR EACH ROW EXECUTE FUNCTION "set_todo_sync_revision"();
CREATE TRIGGER "Subtask_sync_revision" BEFORE INSERT OR UPDATE ON "Subtask"
FOR EACH ROW EXECUTE FUNCTION "set_todo_sync_revision"();
CREATE TRIGGER "TaskPersonalState_sync_revision" BEFORE INSERT OR UPDATE ON "TaskPersonalState"
FOR EACH ROW EXECUTE FUNCTION "set_todo_sync_revision"();

COMMIT;
