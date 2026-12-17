"use client";

import { useActionState } from "react";
import { Play, RotateCcw, Undo2 } from "lucide-react";
import {
  pointAction,
  startPointsAction,
  type AdminActionState,
} from "@/app/admin/actions";
import { Button } from "@/components/ui/Button";
import { computeScore, pointLabel, setLabel } from "@/lib/scoring/beach-tennis";
import { cn } from "@/lib/utils";
import type { Match } from "@/types/match";
import { inputClass, labelClass } from "./styles";

function Message({ state }: { state: AdminActionState }) {
  if (!state?.message) return null;
  return (
    <p
      aria-live="polite"
      className={cn("text-sm", state.ok ? "text-emerald-400" : "text-red-400")}
    >
      {state.message}
    </p>
  );
}

/** 記録を始める前:形式と最初のサーブを選ぶ */
function StartForm({ match }: { match: Match }) {
  const [state, action, pending] = useActionState<AdminActionState, FormData>(
    startPointsAction,
    null,
  );
  const idBase = `p-${match.id}`;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={match.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${idBase}-sets`} className={labelClass}>
            試合の形式
          </label>
          <select
            id={`${idBase}-sets`}
            name="sets"
            defaultValue="3mtb"
            className={inputClass}
          >
            <option value="3mtb">
              3セットマッチ(1-1 ならマッチタイブレーク10点)
            </option>
            <option value="3">3セットマッチ(3セット目も普通のセット)</option>
            <option value="1">1セットマッチ</option>
          </select>
        </div>
        <div>
          <label htmlFor={`${idBase}-server`} className={labelClass}>
            最初にサーブするチーム
          </label>
          <select
            id={`${idBase}-server`}
            name="firstServer"
            defaultValue="home"
            className={inputClass}
          >
            <option value="home">{match.home.name}</option>
            <option value="away">{match.away.name}</option>
          </select>
        </div>
      </div>
      <div className="flex items-center justify-end gap-3">
        <Message state={state} />
        <Button
          type="submit"
          variant="secondary"
          disabled={pending}
          icon={<Play className="h-4 w-4" />}
        >
          {pending ? "準備中…" : "ポイントの記録を始める"}
        </Button>
      </div>
    </form>
  );
}

/**
 * 管理画面の「ポイント入力」。取ったチームのボタンを1回押すと1ポイント。
 * ゲーム・セット・サーブは記録から自動で計算し、試合ページのスコアも書き換わる。
 */
export function PointPanel({ match }: { match: Match }) {
  const [state, action, pending] = useActionState<AdminActionState, FormData>(
    pointAction,
    null,
  );
  const points = match.points;
  if (!points) return <StartForm match={match} />;

  const st = computeScore(points.log, points.format, points.firstServer);
  const name = { home: match.home.name, away: match.away.name };
  const last = points.log.at(-1);

  return (
    <form
      action={action}
      onSubmit={(e) => {
        const op = (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
          "value",
        );
        if (
          op === "reset" &&
          !window.confirm(
            "ポイントの記録をすべて消します。戻せません。よろしいですか？",
          )
        ) {
          e.preventDefault();
        }
      }}
      className="space-y-3"
    >
      <input type="hidden" name="id" value={match.id} />
      <input type="hidden" name="count" value={points.log.length} />

      {/* 今のスコア */}
      <div className="rounded-lg bg-slate-950/60 p-3 text-sm">
        <table className="w-full tabular-nums">
          <thead>
            <tr className="text-xs text-slate-500">
              <th className="text-left font-normal">チーム</th>
              {st.sets.map((s, i) => (
                <th key={i} className="w-12 text-center font-normal">
                  {s.matchTiebreak ? "MTB" : `S${i + 1}`}
                </th>
              ))}
              {!st.finished && (
                <th className="w-16 text-center font-normal">
                  {st.current.kind === "matchTiebreak" ? "MTB" : `S${st.current.set}`}
                </th>
              )}
              {!st.finished && (
                <th className="w-16 text-center font-normal">ポイント</th>
              )}
            </tr>
          </thead>
          <tbody>
            {(["home", "away"] as const).map((side) => (
              <tr
                key={side}
                className={cn(st.winner === side && "text-emerald-300")}
              >
                <td className="py-1 font-semibold text-slate-100">
                  {!st.finished && st.server === side && (
                    <span className="mr-1 text-amber-300" title="サーブ">
                      ●
                    </span>
                  )}
                  {name[side]}
                </td>
                {st.sets.map((s, i) => (
                  <td key={i} className="text-center">
                    {s[side]}
                    {s.tiebreak && (
                      <sup className="text-[10px] text-slate-500">
                        {s.tiebreak[side]}
                      </sup>
                    )}
                  </td>
                ))}
                {!st.finished && (
                  <td className="text-center text-slate-100">
                    {st.current.kind === "matchTiebreak"
                      ? "-"
                      : st.current.games[side]}
                  </td>
                )}
                {!st.finished && (
                  <td className="text-center font-bold text-sky-300">
                    {pointLabel(st).split("-")[side === "home" ? 0 : 1]}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-slate-400">
          {st.finished
            ? `試合終了:${name[st.winner!]}の勝ち。上の「状態」を「終了」にして、「勝ったチーム」も選んで保存してください。`
            : `${setLabel(st)}・ここまで ${st.totalPoints} ポイント${
                st.current.kind === "game" &&
                st.current.points.home === 3 &&
                st.current.points.away === 3
                  ? "・40-40 なので次の1点でゲームが決まります"
                  : ""
              }`}
        </p>
      </div>

      {/* 取ったチームを押す */}
      <div className="grid grid-cols-2 gap-3">
        {(["home", "away"] as const).map((side) => (
          <button
            key={side}
            type="submit"
            name="op"
            value={side}
            disabled={pending || st.finished}
            className={cn(
              "rounded-xl px-3 py-5 text-base font-bold transition disabled:cursor-not-allowed disabled:opacity-40",
              side === "home"
                ? "bg-sky-500 text-slate-950 hover:bg-sky-400"
                : "bg-slate-200 text-slate-950 hover:bg-white",
            )}
          >
            ＋1 {name[side]}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            type="submit"
            name="op"
            value="undo"
            variant="secondary"
            disabled={pending || points.log.length === 0}
            icon={<Undo2 className="h-4 w-4" />}
          >
            1つ戻す
            {last ? `(${name[last === "h" ? "home" : "away"]}の1点)` : ""}
          </Button>
          {pending && <span className="text-xs text-slate-400">保存中…</span>}
          <Message state={state} />
        </div>
        <Button
          type="submit"
          name="op"
          value="reset"
          variant="ghost"
          disabled={pending}
          icon={<RotateCcw className="h-4 w-4" />}
          className="text-red-400 hover:bg-red-500/10"
        >
          記録を消してやり直す
        </Button>
      </div>
    </form>
  );
}
