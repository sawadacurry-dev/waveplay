// 応援の数。
//   GET  /api/cheer?matchId=…                         … その試合の応援の合計(画面が10秒ごとに見に来る)
//   POST /api/cheer  { matchId, side, count }        … 応援を足す(連打をまとめて送る)
//
// 応援できるのは「ライブ中」と「配信予定」の試合だけ。終わった試合は数を見るだけ。
// 1人・1試合あたりの上限は lib/api/engagement.ts の MAX_CHEERS_PER_VIEWER。
// 💰 合計を読むのは1行だけで、試合の表は読まない(10秒ごとに来ても安い)

import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getMatchById } from "@/lib/api/matches";
import {
  addCheer,
  getCheers,
  MAX_CHEERS_PER_REQUEST,
  MAX_CHEERS_PER_VIEWER,
  validVisitorId,
  VIEWER_COOKIE,
  viewerKey,
  type CheerSide,
} from "@/lib/api/engagement";
import { AUTH_DRIVER, ID_COOKIE, verifyIdToken } from "@/lib/auth/session";

const MATCH_ID = /^[A-Za-z0-9_-]{1,100}$/;

export async function GET(request: NextRequest) {
  const matchId = request.nextUrl.searchParams.get("matchId") ?? "";
  if (!MATCH_ID.test(matchId)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const totals = await getCheers(matchId);
  return NextResponse.json({ totals }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    matchId?: unknown;
    side?: unknown;
    count?: unknown;
  } | null;
  const matchId = typeof body?.matchId === "string" ? body.matchId : "";
  const side = body?.side;
  const count = body?.count;
  if (
    !MATCH_ID.test(matchId) ||
    (side !== "home" && side !== "away") ||
    typeof count !== "number" ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > MAX_CHEERS_PER_REQUEST
  ) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const match = await getMatchById(matchId);
  if (!match || (match.status !== "live" && match.status !== "upcoming")) {
    return NextResponse.json({ error: "closed" }, { status: 404 });
  }

  // だれが押したか:ログインしている人はその人、していない人はクッキーの番号
  const user =
    AUTH_DRIVER === "cognito" ? await verifyIdToken(request.cookies.get(ID_COOKIE)?.value) : null;
  const cookieId = request.cookies.get(VIEWER_COOKIE)?.value;
  const visitorId = validVisitorId(cookieId) ?? randomUUID();
  const viewerId = viewerKey(user?.userId, visitorId)!;

  try {
    const result = await addCheer(matchId, side as CheerSide, count, viewerId);
    const res = NextResponse.json(
      { ok: result.ok, totals: result.totals, remaining: result.remaining, max: MAX_CHEERS_PER_VIEWER },
      { status: result.ok ? 200 : 429 },
    );
    if (!user && cookieId !== visitorId) {
      res.cookies.set(VIEWER_COOKIE, visitorId, {
        httpOnly: true,
        sameSite: "lax",
        secure: request.nextUrl.protocol === "https:",
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
      });
    }
    return res;
  } catch (err) {
    console.error("[cheer] 応援を足せませんでした", err);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
