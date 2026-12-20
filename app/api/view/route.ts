// 検証用の計測:試合ページを見ている人の画面が、1分ごとに「まだ見ている」を送ってくる。
//   POST /api/view  { matchId, group }   group は "a"(予想や AI なしで見る)か "b"(いつもどおり)
//
// 残すのは「最初に来た時刻・最後に来た時刻・グループ」だけ(lib/api/engagement.ts の recordView)。
// 名前やメールは残さない。ログインしていない人は、応援と同じクッキー(wp_vid)の番号で見分ける。
// 💰 1人1分に1回書くだけ(20人×90分でも 2,000回ほど。DynamoDB で1円もかからない)

import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { recordView, validVisitorId, VIEWER_COOKIE, viewerKey } from "@/lib/api/engagement";
import { AUTH_DRIVER, ID_COOKIE, verifyIdToken } from "@/lib/auth/session";

const MATCH_ID = /^[A-Za-z0-9_-]{1,100}$/;

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { matchId?: unknown; group?: unknown } | null;
  const matchId = typeof body?.matchId === "string" ? body.matchId : "";
  const group = body?.group;
  if (!MATCH_ID.test(matchId) || (group !== "a" && group !== "b")) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const user =
    AUTH_DRIVER === "cognito" ? await verifyIdToken(request.cookies.get(ID_COOKIE)?.value) : null;
  const cookieId = request.cookies.get(VIEWER_COOKIE)?.value;
  const visitorId = validVisitorId(cookieId) ?? randomUUID();
  const viewerId = viewerKey(user?.userId, visitorId)!;

  try {
    await recordView(matchId, viewerId, group);
  } catch (err) {
    // 計測が失敗しても、見るのには困らないので静かに返す
    console.error("[view] 記録できませんでした", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  const res = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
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
}
