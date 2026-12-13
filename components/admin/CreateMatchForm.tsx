"use client";

import { useActionState, useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import { createMatchAction, type AdminActionState } from "@/app/admin/actions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import { MatchDetailsFields } from "./MatchDetailsFields";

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
        <MatchDetailsFields idPrefix="new" />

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
