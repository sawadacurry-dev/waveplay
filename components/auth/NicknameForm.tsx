"use client";

import { useActionState, useEffect } from "react";
import { MessageSquare } from "lucide-react";
import { saveNicknameAction, type NicknameActionState } from "@/app/account/actions";
import { useAuth } from "@/lib/auth/AuthProvider";
import { NICKNAME_MAX_LENGTH } from "@/lib/auth/nickname";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/utils";

/** ライブコメントに出す名前を決める(Cognito でログインしているときだけ) */
export function NicknameForm() {
  const { user, applyNickname } = useAuth();
  const [state, formAction, pending] = useActionState<NicknameActionState, FormData>(
    saveNicknameAction,
    null
  );

  // 保存できたら、画面の右上などの名前もそろえる
  useEffect(() => {
    if (state?.ok && state.nickname) applyNickname(state.nickname);
  }, [state, applyNickname]);

  return (
    <Card className="p-6">
      <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-200">
        <MessageSquare className="h-4 w-4" />
        ニックネーム
      </h2>
      <p className="mb-4 text-sm text-slate-400">
        ライブコメントに出る名前です。ほかの視聴者に見えます。
        {!user?.nickname && "決めるまでは、メールアドレスの頭3文字で出ます。"}
      </p>
      <form action={formAction} className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="flex-1">
          <label htmlFor="nickname" className="sr-only">
            ニックネーム
          </label>
          <input
            id="nickname"
            name="nickname"
            required
            maxLength={NICKNAME_MAX_LENGTH * 2}
            defaultValue={user?.nickname ?? ""}
            placeholder={`${NICKNAME_MAX_LENGTH}文字まで`}
            className="w-full rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus-visible:border-sky-500/50"
          />
          {state && (
            <p
              aria-live="polite"
              className={cn("mt-2 text-sm", state.ok ? "text-emerald-400" : "text-red-400")}
            >
              {state.message}
            </p>
          )}
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "保存中…" : "保存"}
        </Button>
      </form>
    </Card>
  );
}
