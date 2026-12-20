"use client";

import { useEffect } from "react";

/** 「まだ見ている」を送る間隔 */
const BEAT_MS = 60_000;

/**
 * 検証用の計測。試合ページを開いているあいだ、1分ごとに「まだ見ている」を送る。
 * 画面を隠している(別のタブ・スマホのロック)あいだは送らない。見た目には何も出さない。
 */
export function ViewBeacon({ matchId, group }: { matchId: string; group: "a" | "b" }) {
  useEffect(() => {
    const send = () => {
      if (document.visibilityState !== "visible") return;
      void fetch("/api/view", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matchId, group }),
        keepalive: true,
      }).catch(() => {});
    };
    send();
    const id = setInterval(send, BEAT_MS);
    document.addEventListener("visibilitychange", send);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", send);
    };
  }, [matchId, group]);
  return null;
}
