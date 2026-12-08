import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { expect, it } from "vitest";
import { postgresConnectionConfig } from "@/lib/postgres-connection";

const databaseUrl = process.env.TODO_INTEGRATION_DATABASE_URL;

it.runIf(Boolean(databaseUrl))("adds nullable reminders and keeps task text private on existing profiles", async () => {
  const client = new pg.Client(postgresConnectionConfig(databaseUrl!));
  const schema = `todo_reminder_migration_${randomUUID().replaceAll("-", "")}`;
  const migration = await readFile(new URL(
    "../prisma/migrations/20261208140000_task_reminders/migration.sql", import.meta.url,
  ), "utf8");

  await client.connect();
  try {
    await client.query(`
      CREATE SCHEMA "${schema}";
      SET search_path TO "${schema}";
      CREATE TABLE "TodoProfile" ("id" TEXT PRIMARY KEY);
      CREATE TABLE "Task" ("id" TEXT PRIMARY KEY, "isCompleted" BOOLEAN);
      INSERT INTO "TodoProfile" VALUES ('old-profile');
      INSERT INTO "Task" VALUES ('old-task', false);
    `);
    await client.query(migration);

    expect((await client.query('SELECT "id", "reminderAt", "reminderZone" FROM "Task"')).rows)
      .toEqual([{ id: "old-task", reminderAt: null, reminderZone: null }]);
    expect((await client.query('SELECT "showTaskTextInNotifications" FROM "TodoProfile"')).rows)
      .toEqual([{ showTaskTextInNotifications: false }]);
    await expect(client.query(`UPDATE "Task" SET "reminderAt" = '2026-12-09'`))
      .rejects.toMatchObject({ code: "23514" });
  } finally {
    try {
      await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await client.end();
    }
  }
});
