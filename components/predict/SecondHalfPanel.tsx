"use client";

import { useActionState } from "react";
import { Bot, CheckCircle2, Swords, XCircle } from "lucide-react";
import { secondHalfPredictAction, type PredictState } from "@/app/live/[matchId]/actions";
import { Card } from "@/components/ui/Card";
import { SECOND_HALF_CLOSE_AFTER_GAMES, versusAi, type VersusAi } from "@/lib/predict/second-half";
import { cn } from "@/lib/utils";

type Side = "home" | "away";

const RESULT_TEXT: Record<VersusAi, { text: string; good: boolean }> = {
  "beat-ai": { text: "AI に勝ちました！", good: true },
  "both-hit": { text: "AI と一緒に当たり", good: true },
  "both-miss": { text: "AI と一緒にはずれ", good: false },
  "lost-to-ai": { text: "今回は AI の勝ち", good: false },
};

/**
 * 後半予想(観客 vs AI)。AI の予想を見たうえで、AI に乗るか・逆らうかを1回だけ選ぶ。
 *   open   … ログインした人が選べる(選ぶと、乗った人・逆らった人の割合が見える)
 *   closed … 締め切り。割合と、勝者が入っていれば答え合わせ(AI に勝った人の数)
 * お金や景品はなし(画面にも書く)
 */
export function SecondHalfPanel({
  matchId,
  homeName,
  awayName,
  aiPick,
  status,
  winner,
  totals,
  mine,
  isLoggedIn,
}: {
  matchId: string;
  homeName: string;
  awayName: string;
  aiPick: Side;
  status: "open" | "closed";
  winner?: Side;
  totals: Record<Side, number>;
  mine?: Side;
  isLoggedIn: boolean;
}) {
  const [state, formAction, pending] = useActionState<PredictState, FormData>(
    secondHalfPredictAction,
    null,
  );

  const names: Record<Side, string> = { home: homeName, away: awayName };
  const against: Side = aiPick === "home" ? "away" : "home";
  const open = status === "open";
  const sum = totals.home + totals.away;
  const withRatio = sum === 0 ? 50 : Math.round((totals[aiPick] / sum) * 100);
  // 割合は、自分が選んだあとか、締め切ったあとに見せる(先に見せると流されやすいため)
  const showRatio = !open || !!mine;
  const beatAi = winner && winner !== aiPick ? totals[winner] : 0;
  const result = winner && mine ? RESULT_TEXT[versusAi(mine, aiPick, winner)] : undefined;

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <h2 className="flex items-center gap-2 whitespace-nowrap text-sm font-semibold text-slate-100">
          <Swords className="h-4 w-4 text-violet-300" />
          後半予想:観客 vs AI
        </h2>
        <p className="text-xs text-slate-400">
          {sum === 0 ? "まだだれも予想していません" : `${sum.toLocaleString("ja-JP")}人が予想`}
        </p>
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-300">
        <Bot className="h-4 w-4 text-violet-300" />
        AI の予想:<span className="font-semibold text-slate-100">{names[aiPick]}</span> が有利
      </p>

      {/* 答え合わせ */}
      {winner && (
        <div className="mt-3 text-sm">
          <p className="font-semibold text-slate-100">
            結果:{names[winner]}の勝ち(AI の予想は{winner === aiPick ? "当たり" : "はずれ"})
          </p>
          <p className="text-slate-400">AI に勝った人 {beatAi.toLocaleString("ja-JP")}人</p>
          {result && (
            <p
              className={cn(
                "mt-1 flex items-center gap-1.5 font-semibold",
                result.good ? "text-emerald-400" : "text-slate-400",
              )}
            >
              {result.good ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
              {result.text}
            </p>
          )}
        </div>
      )}

      {/* 選ぶ */}
      {open && !mine && (
        <div className="mt-3">
          <p className="text-sm text-slate-300">
            AI の予想に乗りますか？ 逆らいますか？(1回だけ・選び直せません)
          </p>
          {isLoggedIn ? (
            <form action={formAction} className="mt-2 grid grid-cols-2 gap-3">
              <input type="hidden" name="matchId" value={matchId} />
              {([aiPick, against] as const).map((side) => (
                <button
                  key={side}
                  type="submit"
                  name="side"
                  value={side}
                  disabled={pending}
                  className={cn(
                    "rounded-xl bg-white/5 px-3 py-3 text-sm font-semibold text-slate-100 ring-1 ring-inset transition disabled:opacity-50",
                    side === aiPick
                      ? "ring-violet-400/40 hover:bg-violet-400/15"
                      : "ring-rose-400/40 hover:bg-rose-400/15",
                  )}
                >
                  <span className="block text-xs font-normal text-slate-400">
                    {side === aiPick ? "AI に乗る" : "AI に逆らう"}
                  </span>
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
          <p className="mt-2 text-xs text-slate-500">
            第2セットで {SECOND_HALF_CLOSE_AFTER_GAMES} ゲームが終わると締め切ります。
          </p>
        </div>
      )}

      {mine && !winner && (
        <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-emerald-400">
          <CheckCircle2 className="h-4 w-4" />
          あなたは AI に{mine === aiPick ? "乗りました" : "逆らいました"}({names[mine]}の勝ち)
        </p>
      )}
      {!open && !winner && !mine && (
        <p className="mt-3 text-sm text-slate-400">後半の予想は締め切りました。</p>
      )}

      {/* 乗った人・逆らった人 */}
      {showRatio && sum > 0 && (
        <div className="mt-3">
          <div
            className="flex h-2 overflow-hidden rounded-full bg-white/5"
            role="img"
            aria-label={`AI に乗った人 ${withRatio}%、逆らった人 ${100 - withRatio}%`}
          >
            <div className="bg-violet-400" style={{ width: `${withRatio}%` }} />
            <div className="bg-rose-400" style={{ width: `${100 - withRatio}%` }} />
          </div>
          <div className="mt-1 flex justify-between gap-2 text-xs text-slate-400">
            <span>AI に乗った人 {withRatio}%</span>
            <span className="text-right">逆らった人 {100 - withRatio}%</span>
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
