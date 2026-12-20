"use client";

import { Printer } from "lucide-react";

/** 印刷のボタン(印刷した紙には出ない) */
export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 print:hidden"
    >
      <Printer className="h-4 w-4" />
      印刷する
    </button>
  );
}
