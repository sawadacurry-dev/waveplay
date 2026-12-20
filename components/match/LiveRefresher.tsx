"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/** 「変わったか」を聞きに行く間隔 */
const POLL_MS = 10_000;

/**
 * 試合ページを開いたままでも、スコア・AI のまとめ・後半予想の欄などが新しくなるようにする。
 * 10秒ごとに /api/match-version を見て、変わっていたらページを読み直す(router.refresh)。
 * 読み直しても、コメント・応援・映像はそのまま続く(画面の部品は作り直さない)。
 * 画面を隠しているあいだは聞きに行かず、戻ってきたらすぐ聞きに行く。
 */
export function LiveRefresher({ matchId, version }: { matchId: string; version: string }) {
  const router = useRouter();
  // 読み直したあとは、サーバーから新しい version が渡ってくる
  const current = useRef(version);
  useEffect(() => {
    current.current = version;
  }, [version]);

  useEffect(() => {
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const res = await fetch(`/api/match-version?matchId=${encodeURIComponent(matchId)}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const { version: latest } = (await res.json()) as { version?: string };
        if (latest && latest !== current.current) {
          current.current = latest;
          router.refresh();
        }
      } catch {
        // 通信が切れていても、次の回にまた聞く
      } finally {
        busy = false;
      }
    };
    const id = setInterval(check, POLL_MS);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [matchId, router]);

  return null;
}
