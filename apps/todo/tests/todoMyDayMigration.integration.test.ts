import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { expect, it } from "vitest";
import { postgresConnectionConfig } from "@/lib/postgres-connection";

const databaseUrl = process.env.TODO_INTEGRATION_DATABASE_URL;

it.runIf(Boolean(databaseUrl))("backfills existing My Day pins on the migration's UTC date", async () => {
  const client = new pg.Client(postgresConnectionConfig(databaseUrl!));
  const schema = `todo_plans_${randomUUID().replaceAll("-", "")}`;
  const migration = await readFile(new URL(
    "../prisma/migrations/20261208120000_my_day_plans/migration.sql", import.meta.url,
  ), "utf8");

  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}"`);
    await client.query(`
      SET TIME ZONE 'Pacific/Kiritimati';
      CREATE TABLE "TodoProfile" ("id" TEXT PRIMARY KEY);
      CREATE TABLE "Task" (
        "id" TEXT PRIMARY KEY, "userId" TEXT, "listId" TEXT, "isCompleted" BOOLEAN,
        "dueDate" TIMESTAMP(3), "completedAt" TIMESTAMP(3), "isMyDay" BOOLEAN NOT NULL DEFAULT false
      );
      CREATE TABLE "TaskPersonalState" ("taskId" TEXT, "userId" TEXT, "isMyDay" BOOLEAN NOT NULL DEFAULT false);
      INSERT INTO "TodoProfile" VALUES ('owner'), ('editor');
      INSERT INTO "Task" ("id", "userId", "isMyDay") VALUES ('pin', 'owner', true), ('other', 'owner', false);
      INSERT INTO "TaskPersonalState" VALUES ('pin', 'owner', true), ('pin', 'editor', false), ('other', 'editor', true);
    `);
    const utcDate = async () => (await client.query("SELECT ((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date)::text AS date")).rows[0].date;
    const before = await utcDate();
    await client.query(migration);

    const creator = await client.query('SELECT "id", "myDayDate"::text AS date FROM "Task" ORDER BY "id"');
    const date = creator.rows[1].date;
    expect([before, await utcDate()]).toContain(date);
    expect(creator.rows).toEqual([{ id: "other", date: null }, { id: "pin", date }]);
    const personal = await client.query('SELECT "taskId", "userId", "myDayDate"::text AS date FROM "TaskPersonalState" ORDER BY 1, 2');
    expect(personal.rows).toEqual([
      { taskId: "other", userId: "editor", date },
      { taskId: "pin", userId: "editor", date: null },
      { taskId: "pin", userId: "owner", date },
    ]);
    const settings = await client.query('SELECT "timeZone", "showAllTasks", "showCompletedTasks" FROM "TodoProfile" WHERE id = $1', ["owner"]);
    expect(settings.rows).toEqual([{ timeZone: "UTC", showAllTasks: false, showCompletedTasks: false }]);
  } finally {
    try {
      await client.query("ROLLBACK");
      await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await client.end();
    }
  }
});
