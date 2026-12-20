"use client";

import { useActionState } from "react";
import { AlertTriangle, Archive, Radio, Save, Trash2 } from "lucide-react";
import {
  archiveMatchAction,
  deleteMatchAction,
  updateMatchAction,
  updateMatchDetailsAction,
  type AdminActionState,
} from "@/app/admin/actions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SPORT_LABELS, type Match } from "@/types/match";
import { cn } from "@/lib/utils";
import { MatchDetailsFields } from "./MatchDetailsFields";
import { InsightAdminPanel } from "./InsightAdminPanel";
import { PointPanel } from "./PointPanel";
import { inputClass, labelClass } from "./styles";

const STATUS_LABELS = { upcoming: "配信予定", live: "ライブ中", archived: "終了" } as const;


function formatStart(iso: string): string {
  return new Date(iso).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** 管理画面の「録画を選ぶ」欄の1行 */
export interface RecordingOption {
  prefix: string;
  court: number;
  label: string;
  ended: boolean;
}

function ActionMessage({ state }: { state: AdminActionState }) {
  if (!state) return null;
  return (
    <p aria-live="polite" className={cn("text-sm", state.ok ? "text-emerald-400" : "text-red-400")}>
      {state.message}
    </p>
  );
}

/**
 * 1試合ぶんの編集フォーム:状態・配信するコート・スコア。
 * その下に、開くと出る「試合の情報を直す」と「この試合を消す」
 */
export function MatchEditForm({
  match,
  courts,
  courtConflict,
  recordings,
}: {
  match: Match;
  courts: number[];
  /** 同じコートでライブ中のほかの試合(あれば注意を出す) */
  courtConflict?: string;
  /** 新しい録画(録画の設定がないときは undefined) */
  recordings?: RecordingOption[];
}) {
  const [state, formAction, pending] = useActionState<AdminActionState, FormData>(
    updateMatchAction,
    null
  );
  const [detailsState, detailsAction, detailsPending] = useActionState<
    AdminActionState,
    FormData
  >(updateMatchDetailsAction, null);
  const [deleteState, deleteAction, deletePending] = useActionState<AdminActionState, FormData>(
    deleteMatchAction,
    null
  );
  const [archiveState, archiveAction, archivePending] = useActionState<
    AdminActionState,
    FormData
  >(archiveMatchAction, null);
  const isLive = match.status === "live";
  // その試合のコートの録画を先に並べる
  const recordingChoices = recordings
    ? [...recordings].sort(
        (a, b) => Number(b.court === match.court) - Number(a.court === match.court),
      )
    : undefined;
  const idBase = `m-${match.id}`;

  return (
    <Card className="p-4">
      <form action={formAction} className="space-y-3">
        <input type="hidden" name="id" value={match.id} />

        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-xs text-slate-400">
              {SPORT_LABELS[match.sport]} ・ {match.round ?? match.tournamentName} ・{" "}
              {formatStart(match.startTime)} ・ {match.venue.name}
            </p>
            <p className="font-semibold text-slate-100">
              {match.home.name} <span className="text-slate-500">vs</span> {match.away.name}
            </p>
          </div>
          {match.status === "live" && match.court && (
            <span className="flex items-center gap-1 text-xs font-semibold text-red-400">
              <Radio className="h-3.5 w-3.5" />
              コート{match.court}で配信中
            </span>
          )}
        </div>

        {courtConflict && (
          <p className="flex items-center gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            コート{match.court}は「{courtConflict}」もライブ中です。どちらかを直してください。
          </p>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
          <div>
            <label htmlFor={`${idBase}-status`} className={labelClass}>
              状態
            </label>
            <select
              id={`${idBase}-status`}
              name="status"
              defaultValue={match.status}
              className={inputClass}
            >
              {Object.entries(STATUS_LABELS).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${idBase}-court`} className={labelClass}>
              配信するコート
            </label>
            <select
              id={`${idBase}-court`}
              name="court"
              defaultValue={match.court ? String(match.court) : ""}
              className={inputClass}
            >
              <option value="">配信しない</option>
              {courts.map((n) => (
                <option key={n} value={n}>
                  コート{n}
                </option>
              ))}
            </select>
          </div>
          {/* ポイントを1つずつ記録している試合は、スコアを記録から計算するので欄を出さない */}
          {!match.points && (
            <>
            <div>
              <label htmlFor={`${idBase}-home`} className={labelClass}>
                {match.home.name}
              </label>
              <input
                id={`${idBase}-home`}
                name="scoreHome"
                inputMode="numeric"
                pattern="\d{1,3}"
                defaultValue={match.score?.home ?? ""}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor={`${idBase}-away`} className={labelClass}>
                {match.away.name}
              </label>
              <input
                id={`${idBase}-away`}
                name="scoreAway"
                inputMode="numeric"
                pattern="\d{1,3}"
                defaultValue={match.score?.away ?? ""}
                className={inputClass}
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label htmlFor={`${idBase}-period`} className={labelClass}>
                セット・ピリオド
              </label>
              <input
                id={`${idBase}-period`}
                name="periodLabel"
                maxLength={20}
                placeholder="第2セット"
                defaultValue={match.score?.periodLabel ?? ""}
                className={inputClass}
              />
            </div>
            </>
          )}
          <div className="col-span-2 sm:col-span-1">
            <label htmlFor={`${idBase}-winner`} className={labelClass}>
              勝ったチーム
            </label>
            <select
              id={`${idBase}-winner`}
              name="winner"
              defaultValue={match.winner ?? ""}
              className={inputClass}
            >
              <option value="">まだ決まっていない</option>
              <option value="home">{match.home.name}</option>
              <option value="away">{match.away.name}</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3">
          <ActionMessage state={state} />
          <Button type="submit" disabled={pending} icon={<Save className="h-4 w-4" />}>
            {pending ? "保存中…" : "保存"}
          </Button>
        </div>
      </form>

      {match.sport === "beach-tennis" && (
        <section className="mt-3 space-y-2 border-t border-white/5 pt-3">
          <h3 className="text-sm font-semibold text-slate-300">
            ポイント入力
            {!match.points && (
              <span className="ml-2 font-normal text-slate-400">
                1ポイントずつ記録すると、ゲーム・セット・サーブを自動で数えます
              </span>
            )}
          </h3>
          <PointPanel match={match} />
        </section>
      )}
      {match.sport === "beach-tennis" && <InsightAdminPanel match={match} />}
      <p className="mt-3 text-sm">
        <a href={`/admin/stats/${match.id}`} className="text-sky-400 hover:text-sky-300">
          検証の数字(見ていた時間・予想の割合)を見る →
        </a>
        <a href={`/admin/print/${match.id}`} className="ml-4 text-sky-400 hover:text-sky-300">
          紙の予想カードを印刷する →
        </a>
      </p>

      <details className="mt-3 border-t border-white/5 pt-3">
        <summary className="cursor-pointer text-sm font-semibold text-slate-300 hover:text-slate-100">
          試合の情報を直す・消す
        </summary>

        <form action={detailsAction} className="mt-3 space-y-3">
          <input type="hidden" name="id" value={match.id} />
          <MatchDetailsFields idPrefix={`${idBase}-d`} match={match} />
          <div className="flex items-center justify-end gap-3">
            <ActionMessage state={detailsState} />
            <Button
              type="submit"
              variant="secondary"
              disabled={detailsPending}
              icon={<Save className="h-4 w-4" />}
            >
              {detailsPending ? "保存中…" : "情報を保存"}
            </Button>
          </div>
        </form>

        {recordingChoices && (
          <form
            action={archiveAction}
            className="mt-4 space-y-2 border-t border-white/5 pt-3"
          >
            <input type="hidden" name="id" value={match.id} />
            <label htmlFor={`${idBase}-recording`} className={labelClass}>
              録画を付けてアーカイブに出す(「今日の試合」から外れて、アーカイブ一覧に並びます)
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <select
                id={`${idBase}-recording`}
                name="recording"
                required
                disabled={isLive}
                defaultValue=""
                className={cn(inputClass, "w-auto min-w-64 flex-1")}
              >
                <option value="" disabled>
                  {recordingChoices.length ? "録画を選ぶ" : "まだ録画がありません"}
                </option>
                {recordingChoices.map((r) => (
                  <option key={r.prefix} value={r.prefix} disabled={!r.ended}>
                    {r.label}
                  </option>
                ))}
              </select>
              <Button
                type="submit"
                variant="secondary"
                disabled={archivePending || isLive || recordingChoices.length === 0}
                icon={<Archive className="h-4 w-4" />}
              >
                {archivePending ? "出しています…" : "アーカイブに出す"}
              </Button>
            </div>
            {isLive && (
              <p className="text-xs text-slate-400">ライブ中は出せません。先に「終了」にして保存してください。</p>
            )}
            <ActionMessage state={archiveState} />
          </form>
        )}

        <form
          action={deleteAction}
          onSubmit={(e) => {
            const name = `${match.home.name} vs ${match.away.name}`;
            if (!window.confirm(`「${name}」を消します。消したら戻せません。よろしいですか？`)) {
              e.preventDefault();
            }
          }}
          className="mt-4 flex flex-wrap items-center justify-end gap-3 border-t border-white/5 pt-3"
        >
          <input type="hidden" name="id" value={match.id} />
          {isLive && (
            <p className="text-xs text-slate-400">
              ライブ中は消せません。先に状態を「終了」か「配信予定」にして保存してください。
            </p>
          )}
          <ActionMessage state={deleteState} />
          <Button
            type="submit"
            variant="ghost"
            disabled={deletePending || isLive}
            icon={<Trash2 className="h-4 w-4" />}
            className="text-red-400 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {deletePending ? "消しています…" : "この試合を消す"}
          </Button>
        </form>
      </details>
    </Card>
  );
}
