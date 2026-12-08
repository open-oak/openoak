"use server";

import { revalidatePath } from "next/cache";
import { ensureTodoProfile } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { editableListWhere } from "@/lib/todo-access";
import { isValidAppearancePatch, type AppearancePatch } from "@/lib/appearance-options";
import type { SmartListType } from "@/lib/types";

const profileFields = {
  "my-day": { theme: "myDayTheme", background: "myDayBg" },
  important: { theme: "importantTheme", background: "importantBg" },
  planned: { theme: "plannedTheme", background: "plannedBg" },
  tasks: { theme: "tasksTheme", background: "tasksBg" },
} as const satisfies Record<SmartListType, { theme: string; background: string }>;

export async function updateAppearance(
  patch: AppearancePatch,
  target: { listId: string } | { smartListType?: SmartListType },
) {
  const user = await ensureTodoProfile();
  if (!isValidAppearancePatch(patch)) return { error: "Invalid appearance choice" };

  const { themeColor, backgroundImage } = patch;
  try {
    if ("listId" in target) {
      await prisma.list.update({
        where: { id: target.listId, AND: editableListWhere(user.id) },
        data: { themeColor, backgroundImage },
      });
    } else {
      const type = target.smartListType;
      if (!type || !Object.hasOwn(profileFields, type)) return { error: "Invalid appearance target" };
      const fields = profileFields[type];
      await prisma.todoProfile.update({
        where: { id: user.id },
        data: {
          [fields.theme]: themeColor,
          [fields.background]: backgroundImage,
        },
      });
    }
  } catch (error) {
    console.error("updateAppearance failed:", error);
    return { error: "Could not save appearance" };
  }

  revalidatePath("/", "layout");
}
