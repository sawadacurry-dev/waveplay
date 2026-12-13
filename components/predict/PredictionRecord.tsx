import { Trophy } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { getUserPredictions } from "@/lib/api/engagement";
import { loadMatches } from "@/lib/api/store";

/** アカウント画面の「勝敗予想の成績」(サーバーで数える) */
export async function PredictionRecord({ userId }: { userId: string }) {
  const [predictions, { schedule, archives }] = await Promise.all([
    getUserPredictions(userId).catch(() => null),
    loadMatches(),
  ]);
  if (!predictions) return null;

  const matches = new Map([...schedule, ...archives].map((m) => [m.id, m]));
  let decided = 0;
  let hits = 0;
  for (const p of predictions) {
    const winner = matches.get(p.matchId)?.winner;
    if (!winner) continue;
    decided += 1;
    if (winner === p.pick) hits += 1;
  }
  const waiting = predictions.length - decided;

  return (
    <Card className="p-6">
      <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-100">
        <Trophy className="h-4 w-4 text-amber-300" />
        勝敗予想の成績
      </h2>
      {predictions.length === 0 ? (
        <p className="text-sm text-slate-400">
          まだ予想していません。配信予定の試合のページから予想できます。
        </p>
      ) : (
        <dl className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-lg bg-white/5 p-3">
            <dt className="text-xs text-slate-400">当たり</dt>
            <dd className="text-2xl font-bold tabular-nums text-emerald-400">{hits}</dd>
          </div>
          <div className="rounded-lg bg-white/5 p-3">
            <dt className="text-xs text-slate-400">結果が出た予想</dt>
            <dd className="text-2xl font-bold tabular-nums text-slate-100">{decided}</dd>
          </div>
          <div className="rounded-lg bg-white/5 p-3">
            <dt className="text-xs text-slate-400">結果待ち</dt>
            <dd className="text-2xl font-bold tabular-nums text-slate-300">{waiting}</dd>
          </div>
        </dl>
      )}
      <p className="mt-3 text-[11px] text-slate-500">予想は楽しむためのものです。お金や景品はありません。</p>
    </Card>
  );
}
