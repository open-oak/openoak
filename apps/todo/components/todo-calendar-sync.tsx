"use client";

import { useLayoutEffect } from "react";
import { useRouter } from "next/navigation";
import { saveTodoTimeZone } from "@/app/actions";
import { getDeviceTimeZone, getMyDayDates, getTodoDay, normalizeTodoTimeZone } from "@/lib/todo-day";
import { useAppStore } from "@/store/app-store";

export function TodoCalendarSync() {
  const router = useRouter();

  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let previousKey = "";
    let savedZone = "";
    const syncCalendar = () => {
      clearTimeout(timer);
      const zone = normalizeTodoTimeZone(getDeviceTimeZone());
      const now = new Date();
      const { today } = getMyDayDates(zone, now);
      const key = `${zone}:${today.toISOString().slice(0, 10)}`;
      const cookie = document.cookie.split("; ").find((entry) => entry.startsWith("todo-time-zone="));
      const nextCookie = `todo-time-zone=${encodeURIComponent(zone)}`;
      const zoneChanged = cookie !== nextCookie;
      if (zoneChanged) {
        document.cookie = `${nextCookie}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
      }
      if (savedZone !== zone) {
        savedZone = zone;
        void saveTodoTimeZone(zone).catch(() => {
          if (savedZone === zone) savedZone = "";
        });
      }
      if (key !== previousKey) {
        useAppStore.getState().setCalendarKey(key);
        if (previousKey || zoneChanged) router.refresh();
        previousKey = key;
      }
      const { tomorrowStart } = getTodoDay(zone, now);
      // Recheck periodically for time-zone changes while the app stays open.
      timer = setTimeout(syncCalendar, Math.max(100, Math.min(60_000, tomorrowStart.getTime() - now.getTime())));
    };
    syncCalendar();
    window.addEventListener("focus", syncCalendar);
    document.addEventListener("visibilitychange", syncCalendar);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", syncCalendar);
      document.removeEventListener("visibilitychange", syncCalendar);
    };
  }, [router]);

  return null;
}
