"use client";

import { useActionState } from "react";
import { CheckCircle2, Trophy, XCircle } from "lucide-react";
import { predictAction, type PredictState } from "@/app/live/[matchId]/actions";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import type { BroadcastStatus } from "@/types/match";

type Side = "home" | "away";

/**
 * 勝敗予想。
 *   配信予定 … ログインした人が1回だけ選べる(選ぶと、みんなの予想の割合が見える)
 *   ライブ中 … 締め切り。割合だけ見せる
 *   終了     … 勝ったチームが入っていれば、答え合わせ
 * お金や景品はなし(画面にも書く)
 */
export function PredictionPanel({
  matchId,
  homeName,
  awayName,
  status,
  winner,
  totals,
  mine,
  isLoggedIn,
}: {
  matchId: string;
  homeName: string;
  awayName: string;
  status: BroadcastStatus;
  winner?: Side;
  totals: Record<Side, number>;
  mine?: Side;
  isLoggedIn: boolean;
}) {
  const [state, formAction, pending] = useActionState<PredictState, FormData>(predictAction, null);

  const open = status === "upcoming";
  const sum = totals.home + totals.away;
  const homeRatio = sum === 0 ? 50 : Math.round((totals.home / sum) * 100);
  const names: Record<Side, string> = { home: homeName, away: awayName };
  // 割合は、自分が選んだあとか、締め切ったあとに見せる(先に見せると、多いほうに流されやすいため)
  const showRatio = !open || !!mine;
  const hitRate = winner && sum > 0 ? Math.round((totals[winner] / sum) * 100) : undefined;

  return (
    <Card className="p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <Trophy className="h-4 w-4 text-amber-300" />
          勝敗予想
        </h2>
        <p className="text-xs text-slate-400">
          {sum === 0 ? "まだだれも予想していません" : `${sum.toLocaleString("ja-JP")}人が予想`}
        </p>
      </div>

      {/* 結果 */}
      {status === "archived" && (
        <div className="mt-3 text-sm">
          {winner ? (
            <>
              <p className="font-semibold text-slate-100">結果:{names[winner]}の勝ち</p>
              {hitRate !== undefined && (
                <p className="text-slate-400">予想が当たった人 {hitRate}%</p>
              )}
              {mine && (
                <p
                  className={cn(
                    "mt-1 flex items-center gap-1.5 font-semibold",
                    mine === winner ? "text-emerald-400" : "text-slate-400",
                  )}
                >
                  {mine === winner ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <XCircle className="h-4 w-4" />
                  )}
                  あなたの予想({names[mine]}){mine === winner ? "は当たり！" : "ははずれ"}
                </p>
              )}
            </>
          ) : (
            <p className="text-slate-400">結果が入るまでお待ちください。</p>
          )}
        </div>
      )}

      {/* 選ぶ */}
      {open && !mine && (
        <div className="mt-3">
          <p className="text-sm text-slate-300">どちらが勝つと思いますか？(1回だけ・選び直せません)</p>
          {isLoggedIn ? (
            <form action={formAction} className="mt-2 grid grid-cols-2 gap-3">
              <input type="hidden" name="matchId" value={matchId} />
              {(["home", "away"] as const).map((side) => (
                <button
                  key={side}
                  type="submit"
                  name="side"
                  value={side}
                  disabled={pending}
                  className={cn(
                    "rounded-xl bg-white/5 px-3 py-3 text-sm font-semibold text-slate-100 ring-1 ring-inset transition disabled:opacity-50",
                    side === "home"
                      ? "ring-sky-500/40 hover:bg-sky-500/15"
                      : "ring-amber-400/40 hover:bg-amber-400/15",
                  )}
                >
                  <span className="line-clamp-1">{names[side]}</span>
                  <span className="text-xs font-normal text-slate-400">が勝つ</span>
                </button>
              ))}
            </form>
          ) : (
            // 外の Cognito へ移るので、ページごと移動する
            <a
              href={`/api/auth/login?next=${encodeURIComponent(`/live/${matchId}`)}`}
              className="mt-2 inline-flex items-center justify-center rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-sky-400"
            >
              ログインして予想する
            </a>
          )}
        </div>
      )}

      {open && mine && (
        <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-emerald-400">
          <CheckCircle2 className="h-4 w-4" />
          あなたの予想:{names[mine]}の勝ち
        </p>
      )}
      {status === "live" && (
        <p className="mt-3 text-sm text-slate-400">
          試合が始まったので、予想は締め切りました。
          {mine && <span className="text-slate-300">(あなたの予想:{names[mine]})</span>}
        </p>
      )}

      {/* みんなの予想 */}
      {showRatio && sum > 0 && (
        <div className="mt-3">
          <div
            className="flex h-2 overflow-hidden rounded-full bg-white/5"
            role="img"
            aria-label={`${homeName} ${homeRatio}%、${awayName} ${100 - homeRatio}%`}
          >
            <div className="bg-sky-500" style={{ width: `${homeRatio}%` }} />
            <div className="bg-amber-400" style={{ width: `${100 - homeRatio}%` }} />
          </div>
          <div className="mt-1 flex justify-between gap-2 text-xs text-slate-400">
            <span className="line-clamp-1">
              {homeName} {homeRatio}%
            </span>
            <span className="line-clamp-1 text-right">
              {awayName} {100 - homeRatio}%
            </span>
          </div>
        </div>
      )}

      {state && !state.ok && (
        <p aria-live="polite" className="mt-2 text-xs text-red-400">
          {state.message}
        </p>
      )}
      <p className="mt-3 text-[11px] text-slate-500">
        予想は楽しむためのものです。お金や景品はありません。
      </p>
    </Card>
  );
}
