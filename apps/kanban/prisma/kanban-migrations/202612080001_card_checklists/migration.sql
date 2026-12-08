BEGIN;

ALTER TABLE "KanbanCard" ADD COLUMN "checklist" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "KanbanCardTrash" ADD COLUMN "checklist" JSONB NOT NULL DEFAULT '[]';

CREATE OR REPLACE FUNCTION kanban_preserve_deleted_card() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "KanbanBoard" b JOIN "KanbanTransition" t ON t."ownerId"=b."ownerId" WHERE b."boardKey"=OLD."boardKey" AND t."storageMode"='modular') THEN
    INSERT INTO "KanbanCardTrash" ("boardKey","id","listId","position","title","description","dueDate","color","contentVersion","placementVersion","createdAt","updatedAt","checklist")
    VALUES (OLD."boardKey",OLD."id",OLD."listId",OLD."position",OLD."title",OLD."description",OLD."dueDate",OLD."color",OLD."contentVersion",OLD."placementVersion",OLD."createdAt",OLD."updatedAt",OLD."checklist");
  END IF;
  RETURN OLD;
END;
$$;

COMMIT;
