"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Megaphone } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/utils";

type Side = "home" | "away";
type Totals = Record<Side, number>;

/** 連打をまとめて送る間隔 */
const FLUSH_MS = 1200;
/** 合計を見に行く間隔(ほかの人の応援を反映する) */
const POLL_MS = 10_000;
/** 1回に送れる数(サーバーの MAX_CHEERS_PER_REQUEST と同じ) */
const MAX_PER_REQUEST = 20;
/** 1人・1試合あたりの上限(サーバーの MAX_CHEERS_PER_VIEWER と同じ。最初の送信までの目安) */
const DEFAULT_MAX = 100;

const formatter = new Intl.NumberFormat("ja-JP");

/**
 * チームを応援するボタン。押すとすぐ画面の数が増え、まとめてサーバーへ送る。
 * canCheer が false(終わった試合)のときは数を見せるだけ
 */
export function CheerPanel({
  matchId,
  homeName,
  awayName,
  initialTotals,
  initialRemaining,
  canCheer,
}: {
  matchId: string;
  homeName: string;
  awayName: string;
  initialTotals: Totals;
  /** この人があと何回押せるか(サーバーで数えたもの。読めなかったときは undefined) */
  initialRemaining?: number;
  canCheer: boolean;
}) {
  const [totals, setTotals] = useState<Totals>(initialTotals);
  const [pending, setPending] = useState<Totals>({ home: 0, away: 0 });
  const [remaining, setRemaining] = useState(initialRemaining ?? DEFAULT_MAX);
  const [notice, setNotice] = useState<string | null>(null);
  const [pop, setPop] = useState<{ side: Side; key: number } | null>(null);
  const pendingRef = useRef<Totals>({ home: 0, away: 0 });
  const sendingRef = useRef(false);

  const pendingTotal = pending.home + pending.away;
  const left = Math.max(0, remaining - pendingTotal);

  const flush = useCallback(async () => {
    if (sendingRef.current) return;
    const side: Side | null =
      pendingRef.current.home > 0 ? "home" : pendingRef.current.away > 0 ? "away" : null;
    if (!side) return;
    const count = Math.min(pendingRef.current[side], MAX_PER_REQUEST);
    sendingRef.current = true;
    try {
      const res = await fetch("/api/cheer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matchId, side, count }),
      });
      const data = (await res.json().catch(() => null)) as {
        totals?: Totals;
        remaining?: number;
      } | null;
      // 送ったぶん(または断られたぶん)を、まだ送っていない数から引く
      pendingRef.current = { ...pendingRef.current, [side]: pendingRef.current[side] - count };
      if (res.status === 429) {
        // 上限に届いた:まだ送っていない数も捨てる
        pendingRef.current = { home: 0, away: 0 };
        setRemaining(0);
        setNotice("この試合で応援できる回数を使い切りました。ありがとうございます！");
      } else if (res.status === 404) {
        pendingRef.current = { home: 0, away: 0 };
        setNotice("この試合の応援は締め切られました。");
      } else if (!res.ok) {
        setNotice("応援を送れませんでした。時間をおいて押してください。");
      }
      if (data?.totals) setTotals(data.totals);
      if (typeof data?.remaining === "number") setRemaining(data.remaining);
      setPending({ ...pendingRef.current });
    } catch {
      setNotice("応援を送れませんでした。通信を確かめてください。");
    } finally {
      sendingRef.current = false;
    }
  }, [matchId]);

  // 押された数をまとめて送る
  useEffect(() => {
    if (!canCheer) return;
    const id = setInterval(() => void flush(), FLUSH_MS);
    return () => clearInterval(id);
  }, [canCheer, flush]);

  // ページを閉じる・ほかのタブに移るときに、残りを送る
  useEffect(() => {
    if (!canCheer) return;
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [canCheer, flush]);

  // ほかの人の応援を反映する(見ているときだけ。送っていない数があるときは待つ)
  useEffect(() => {
    if (!canCheer) return;
    const id = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      if (sendingRef.current || pendingRef.current.home + pendingRef.current.away > 0) return;
      try {
        const res = await fetch(`/api/cheer?matchId=${encodeURIComponent(matchId)}`, {
          cache: "no-store",
        });
        const data = (await res.json()) as { totals?: Totals };
        if (data.totals) setTotals(data.totals);
      } catch {
        // 次の回にまた見る
      }
    }, POLL_MS);
    return () => clearInterval(id);
  }, [canCheer, matchId]);

  const cheer = (side: Side) => {
    if (!canCheer) return;
    if (left <= 0) {
      setNotice("この試合で応援できる回数を使い切りました。ありがとうございます！");
      return;
    }
    pendingRef.current = { ...pendingRef.current, [side]: pendingRef.current[side] + 1 };
    setPending({ ...pendingRef.current });
    setPop((prev) => ({ side, key: (prev?.key ?? 0) + 1 }));
  };

  const shown: Totals = { home: totals.home + pending.home, away: totals.away + pending.away };
  const sum = shown.home + shown.away;
  const homeRatio = sum === 0 ? 50 : Math.round((shown.home / sum) * 100);

  const teams: { side: Side; name: string; color: string; ring: string }[] = [
    { side: "home", name: homeName, color: "bg-sky-500", ring: "hover:bg-sky-500/15 ring-sky-500/40" },
    { side: "away", name: awayName, color: "bg-amber-400", ring: "hover:bg-amber-400/15 ring-amber-400/40" },
  ];

  return (
    <Card className="p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <Megaphone className="h-4 w-4 text-sky-400" />
          応援する
        </h2>
        <p className="text-xs text-slate-400">
          {canCheer ? `あと ${left} 回押せます` : "応援は締め切りました"}
        </p>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3">
        {teams.map((t) => (
          <button
            key={t.side}
            type="button"
            onClick={() => cheer(t.side)}
            disabled={!canCheer}
            aria-label={`${t.name}を応援する(いま ${shown[t.side]} 回)`}
            className={cn(
              "relative flex flex-col items-center gap-1 overflow-hidden rounded-xl bg-white/5 px-3 py-4 ring-1 ring-inset transition active:scale-95 disabled:cursor-default disabled:active:scale-100",
              t.ring,
            )}
          >
            <span className="line-clamp-1 text-sm font-semibold text-slate-100">{t.name}</span>
            <span className="text-2xl font-bold tabular-nums text-slate-50">
              {formatter.format(shown[t.side])}
            </span>
            {pop?.side === t.side && (
              <span
                key={pop.key}
                aria-hidden
                className="pointer-events-none absolute right-3 top-2 animate-[cheer-pop_0.6s_ease-out_forwards] text-sm font-bold text-emerald-300"
              >
                +1
              </span>
            )}
          </button>
        ))}
      </div>

      <div
        className="mt-3 flex h-2 overflow-hidden rounded-full bg-white/5"
        role="img"
        aria-label={`${homeName} ${homeRatio}%、${awayName} ${100 - homeRatio}%`}
      >
        <div className="bg-sky-500 transition-all duration-500" style={{ width: `${homeRatio}%` }} />
        <div className="bg-amber-400 transition-all duration-500" style={{ width: `${100 - homeRatio}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-xs tabular-nums text-slate-400">
        <span>{homeRatio}%</span>
        <span>{100 - homeRatio}%</span>
      </div>

      {notice && (
        <p aria-live="polite" className="mt-2 text-xs text-amber-300">
          {notice}
        </p>
      )}
    </Card>
  );
}
