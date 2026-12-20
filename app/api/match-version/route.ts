// 試合ページを開いたままでも新しくなるように、画面が10秒ごとに「変わったか」を聞きに来る。
//   GET /api/match-version?matchId=…  → { version }
// 💰 1試合の1行だけを読む(表を丸ごと読まない)。100人が90分見ても DynamoDB で数円以下

import { NextResponse, type NextRequest } from "next/server";
import { getMatchRow } from "@/lib/api/store";
import { matchVersion } from "@/lib/live/match-version";

const MATCH_ID = /^[A-Za-z0-9_-]{1,100}$/;

export async function GET(request: NextRequest) {
  const matchId = request.nextUrl.searchParams.get("matchId") ?? "";
  if (!MATCH_ID.test(matchId)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    const match = await getMatchRow(matchId);
    if (!match) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json(
      { version: matchVersion(match) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[match-version] 読めませんでした", err);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
