"use client";

import { createContext, useContext, useLayoutEffect, useMemo } from "react";
import { useAppStore } from "@/store/app-store";
import type { ListItem, SidebarCounts, UserSettings } from "@/lib/types";
import { setTaskViewCacheUser } from "@/lib/task-view-cache";

type InitialAppData = {
  lists: ListItem[];
  counts: SidebarCounts;
  defaultListId: string;
  userSettings: UserSettings;
};

// The server data of this request. Unlike the global store, it exists during
// server rendering, so components can render it into the initial HTML.
const InitialAppDataContext = createContext<InitialAppData | null>(null);

export function useInitialAppData() {
  return useContext(InitialAppDataContext);
}

/**
 * The app data from the store, or from this request until the store hydrates.
 * The server HTML then already contains the page, the lists and the counts, so
 * they do not pop in after the first paint. Only `hydrate` sets `userSettings`.
 */
export function useAppData(): Omit<InitialAppData, "userSettings"> & { userSettings: UserSettings | null } {
  const initial = useContext(InitialAppDataContext);
  const lists = useAppStore((s) => s.lists);
  const counts = useAppStore((s) => s.counts);
  const defaultListId = useAppStore((s) => s.defaultListId);
  const userSettings = useAppStore((s) => s.userSettings);
  if (userSettings || !initial) return { lists, counts, defaultListId, userSettings };
  return initial;
}

export function StoreInitializer({
  lists,
  counts,
  defaultListId,
  userSettings,
  children,
}: {
  lists: ListItem[];
  counts: SidebarCounts;
  defaultListId: string;
  userSettings: UserSettings;
  children: React.ReactNode;
}) {
  // Configure the browser cache before descendants request their hydration snapshot.
  if (typeof window !== "undefined") setTaskViewCacheUser(userSettings.id);

  // Hydrate before the browser paints and repeat whenever refreshed server props change.
  useLayoutEffect(() => {
    useAppStore.getState().hydrate({ lists, counts, defaultListId, userSettings });
  }, [lists, counts, defaultListId, userSettings]);

  const initialData = useMemo(
    () => ({ lists, counts, defaultListId, userSettings }),
    [lists, counts, defaultListId, userSettings],
  );
  return <InitialAppDataContext.Provider value={initialData}>{children}</InitialAppDataContext.Provider>;
}
