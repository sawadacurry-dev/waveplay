import { Sparkles } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import type { AiInsight } from "@/types/match";

/**
 * AI の前半要約・後半予想(試合ページ・管理画面の下書き表示で使う)。
 * 予想は当たるとは限らないこと、お金や景品がないことを画面に書く。
 */
export function AiInsightPanel({
  ai,
  homeName,
  awayName,
  className,
}: {
  ai: AiInsight;
  homeName: string;
  awayName: string;
  className?: string;
}) {
  const names = { home: homeName, away: awayName };
  return (
    <Card className={cn("p-4", className)}>
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
        <Sparkles className="h-4 w-4 text-violet-300" />
        AI の前半まとめ
      </h2>
      <ul className="mt-2 space-y-1 text-sm text-slate-300">
        {ai.summary.map((line, i) => (
          <li key={i} className="flex gap-2">
            <span aria-hidden className="text-violet-300">・</span>
            <span>{line}</span>
          </li>
        ))}
      </ul>

      <div className="mt-3 rounded-lg bg-violet-500/10 p-3 ring-1 ring-inset ring-violet-400/20">
        <p className="text-xs font-semibold text-violet-200">AI の後半予想</p>
        <p
          className={cn(
            "mt-1 text-base font-bold",
            ai.favored === "home" ? "text-sky-300" : "text-amber-300",
          )}
        >
          {names[ai.favored]} が有利そう
        </p>
        <p className="mt-1 text-sm text-slate-300">{ai.reason}</p>
      </div>

      <p className="mt-3 text-[11px] text-slate-500">
        第1セットの記録から AI が書きました。当たるとは限りません。お金や景品はありません。
      </p>
    </Card>
  );
}
