import QuickAddComposer from "@/components/quick-add-composer";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "My Day - Open Todo" };

export default function MyDayPage() {
  return <QuickAddComposer />;
}
