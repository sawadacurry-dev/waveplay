"use client";

import { useActionState, useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import { createMatchAction, type AdminActionState } from "@/app/admin/actions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SPORT_LABELS } from "@/types/match";
import { cn } from "@/lib/utils";
import { inputClass, labelClass } from "./MatchEditForm";

/** 新しい試合を作るフォーム(「配信予定」で作られる。コートやスコアは作ったあとに一覧で直す) */
export function CreateMatchForm() {
  const [state, formAction, pending] = useActionState<AdminActionState, FormData>(
    createMatchAction,
    null
  );
  const formRef = useRef<HTMLFormElement>(null);

  // 作れたら入力を空にする(続けて次の試合を入れやすいように)
  useEffect(() => {
    if (state?.ok) formRef.current?.reset();
  }, [state]);

  return (
    <Card className="p-4">
      <form ref={formRef} action={formAction} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="new-sport" className={labelClass}>
              種目
            </label>
            <select id="new-sport" name="sport" required className={inputClass}>
              {Object.entries(SPORT_LABELS).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="new-start" className={labelClass}>
              開始日時(日本時間)
            </label>
            <input
              id="new-start"
              name="startTime"
              type="datetime-local"
              required
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="new-tournament" className={labelClass}>
              大会名
            </label>
            <input
              id="new-tournament"
              name="tournamentName"
              required
              maxLength={60}
              placeholder="湘南ビーチバレー大会 2026"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="new-round" className={labelClass}>
              ラウンド(なくてもよい)
            </label>
            <input
              id="new-round"
              name="round"
              maxLength={40}
              placeholder="準決勝A"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="new-home" className={labelClass}>
              チーム1
            </label>
            <input id="new-home" name="home" required maxLength={40} className={inputClass} />
          </div>
          <div>
            <label htmlFor="new-away" className={labelClass}>
              チーム2
            </label>
            <input id="new-away" name="away" required maxLength={40} className={inputClass} />
          </div>
          <div>
            <label htmlFor="new-prefecture" className={labelClass}>
              都道府県
            </label>
            <input
              id="new-prefecture"
              name="prefecture"
              required
              maxLength={10}
              placeholder="神奈川"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="new-venue" className={labelClass}>
              会場
            </label>
            <input
              id="new-venue"
              name="venue"
              required
              maxLength={40}
              placeholder="湘南海岸"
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
          <Button type="submit" disabled={pending} icon={<Plus className="h-4 w-4" />}>
            {pending ? "作成中…" : "試合を作る"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
