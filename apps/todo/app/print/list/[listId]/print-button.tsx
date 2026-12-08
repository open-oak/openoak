"use client";

export function PrintButton() {
  return (
    <button className="mb-6 rounded-lg border px-4 py-2 print:hidden" onClick={() => window.print()}>
      Print list
    </button>
  );
}
