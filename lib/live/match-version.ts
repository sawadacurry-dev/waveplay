// 試合ページを開いたままでも新しくなるように、「画面に出ている中身が変わったか」を短い文字にする。
// ここが変わったら、画面が自分で読み直す(components/match/LiveRefresher.tsx)。
// 画面でもサーバーでも使えるよう、ここには AWS や React を入れない。

import type { Match } from "@/types/match";

/** 試合ページの見た目に関わるものだけを並べる(視聴者数は IVS から別に来るので入れない) */
export function matchVersion(match: Match): string {
  return JSON.stringify([
    match.status,
    match.score ?? null,
    match.winner ?? null,
    match.points?.log.length ?? null,
    match.ai ? [match.ai.createdAt, match.ai.published] : null,
    match.playbackUrl ?? null,
    match.court ?? null,
  ]);
}
