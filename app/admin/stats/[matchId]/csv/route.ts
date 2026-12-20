// 検証の数字の CSV(1人1行)。管理者だけがダウンロードできる。
//   GET /admin/stats/<試合id>/csv

import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/auth/current-user";
import { loadMatchStats } from "@/lib/stats/load";
import { statsCsv } from "@/lib/stats/match-stats";

export async function GET(_request: Request, { params }: { params: Promise<{ matchId: string }> }) {
  if (!(await getAdminUser())) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { matchId } = await params;
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(matchId)) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const loaded = await loadMatchStats(matchId);
  if (!loaded) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return new NextResponse(statsCsv(loaded.match, loaded.stats), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="waveplay-${matchId}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
