"use client";

import { useActionState } from "react";
import { Radio, Save } from "lucide-react";
import { updateMatchAction, type AdminActionState } from "@/app/admin/actions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SPORT_LABELS, type Match } from "@/types/match";
import { cn } from "@/lib/utils";

const STATUS_LABELS = { upcoming: "配信予定", live: "ライブ中", archived: "終了" } as const;

export const inputClass =
  "w-full rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus-visible:border-sky-500/50";
export const labelClass = "mb-1 block text-xs font-semibold text-slate-400";

function formatStart(iso: string): string {
  return new Date(iso).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** 1試合ぶんの編集フォーム:状態・配信するコート・スコア */
export function MatchEditForm({ match, courts }: { match: Match; courts: number[] }) {
  const [state, formAction, pending] = useActionState<AdminActionState, FormData>(
    updateMatchAction,
    null
  );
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

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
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
        </div>

        <div className="flex items-center justify-end gap-3">
          {state && (
            <p
              aria-live="polite"
              className={cn("text-sm", state.ok ? "text-emerald-400" : "text-red-400")}
            >
              {state.message}
            </p>
          )}
          <Button type="submit" disabled={pending} icon={<Save className="h-4 w-4" />}>
            {pending ? "保存中…" : "保存"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
