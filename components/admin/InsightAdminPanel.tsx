"use client";

import { useActionState } from "react";
import { Eye, EyeOff, Sparkles, Trash2 } from "lucide-react";
import {
  generateInsightAction,
  insightVisibilityAction,
  type AdminActionState,
} from "@/app/admin/actions";
import { Button } from "@/components/ui/Button";
import { AiInsightPanel } from "@/components/match/AiInsightPanel";
import { firstSetPoints } from "@/lib/scoring/beach-tennis";
import { cn } from "@/lib/utils";
import type { Match } from "@/types/match";

function Message({ state }: { state: AdminActionState }) {
  if (!state?.message) return null;
  return (
    <p aria-live="polite" className={cn("text-sm", state.ok ? "text-emerald-400" : "text-red-400")}>
      {state.message}
    </p>
  );
}

/**
 * 管理画面の「AI の前半要約・後半予想」。
 * 第1セットが終わったら作れる。作ったものは下書きとして見せ、読んでから試合ページに出す。
 */
export function InsightAdminPanel({ match }: { match: Match }) {
  const [genState, genAction, generating] = useActionState<AdminActionState, FormData>(
    generateInsightAction,
    null,
  );
  const [visState, visAction, changing] = useActionState<AdminActionState, FormData>(
    insightVisibilityAction,
    null,
  );

  const points = match.points;
  if (!points || points.format.sets !== 3) return null;
  const setLog = firstSetPoints(points.log, points.format, points.firstServer);
  const ai = match.ai;
  // 作ったあとに、第1セットまでの記録が変わった(1つ戻したなど)
  const stale = !!ai && setLog?.length !== ai.basedOnPoints;

  return (
    <section className="mt-3 space-y-2 border-t border-white/5 pt-3">
      <h3 className="text-sm font-semibold text-slate-300">
        AI の前半要約・後半予想
        <span className="ml-2 font-normal text-slate-400">
          {setLog ? "第1セットの記録から作ります(1回 数円)" : "第1セットが終わると作れます"}
        </span>
      </h3>

      {setLog && (
        <form action={genAction} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="id" value={match.id} />
          <Button
            type="submit"
            variant="secondary"
            disabled={generating}
            icon={<Sparkles className="h-4 w-4" />}
          >
            {generating ? "AI が書いています…(20秒ほど)" : ai ? "作り直す" : "AI に作ってもらう"}
          </Button>
          <Message state={genState} />
        </form>
      )}

      {ai && (
        <>
          {stale && (
            <p className="text-sm text-amber-300">
              作ったあとにポイントの記録が変わりました。「作り直す」を押してください。
            </p>
          )}
          <p className="text-xs text-slate-400">
            {ai.published ? "試合ページに出ています" : "下書き(まだ試合ページに出ていません)"}・
            {new Date(ai.createdAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })} に作成
          </p>
          <AiInsightPanel
            ai={ai}
            homeName={match.home.name}
            awayName={match.away.name}
            className={cn(!ai.published && "opacity-80 ring-1 ring-dashed ring-white/20")}
          />
          <form
            action={visAction}
            onSubmit={(e) => {
              const op = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
              if (op === "delete" && !window.confirm("AI の要約・予想を消します。よろしいですか？")) {
                e.preventDefault();
              }
            }}
            className="flex flex-wrap items-center gap-3"
          >
            <input type="hidden" name="id" value={match.id} />
            {ai.published ? (
              <Button
                type="submit"
                name="op"
                value="hide"
                variant="secondary"
                disabled={changing}
                icon={<EyeOff className="h-4 w-4" />}
              >
                試合ページから隠す
              </Button>
            ) : (
              <Button
                type="submit"
                name="op"
                value="publish"
                disabled={changing || stale}
                icon={<Eye className="h-4 w-4" />}
              >
                試合ページに出す
              </Button>
            )}
            <Button
              type="submit"
              name="op"
              value="delete"
              variant="ghost"
              disabled={changing}
              icon={<Trash2 className="h-4 w-4" />}
              className="text-red-400 hover:bg-red-500/10"
            >
              消す
            </Button>
            <Message state={visState} />
          </form>
        </>
      )}
    </section>
  );
}
