import { revalidateTag, unstable_cache } from "next/cache";
import { readNextTodoReminder } from "./todo-reminder-dispatch";

const TAG = "todo-reminders-next";
const MAX_AGE_SECONDS = 60 * 60;

export async function todoRemindersAreDue() {
  const readCached = unstable_cache(readNextTodoReminder, [TAG], { tags: [TAG], revalidate: MAX_AGE_SECONDS });
  const { checkedAt, dueAt } = await readCached();
  const now = Date.now();
  // Next can serve the previous value while refreshing. An old value
  // cannot suppress dispatch, even if the refresh fails.
  return now - checkedAt >= MAX_AGE_SECONDS * 1000 || (dueAt !== null && dueAt <= now);
}

export function invalidateTodoReminderCache() {
  revalidateTag(TAG, { expire: 0 });
}
