import { NextResponse, type NextRequest } from "next/server";
import { searchAll } from "@/lib/api/matches";

/** 長すぎる検索語は切る(DB を読む量は変わらないが、無駄な処理を避ける) */
const MAX_QUERY_LENGTH = 100;

/**
 * 検索 API。検索画面(ブラウザ側)は DB を直接読めないので、ここを経由する。
 *   GET /api/search?q=田中  →  { results: Match[] }
 */
export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, MAX_QUERY_LENGTH);
  const results = await searchAll(q);
  return NextResponse.json({ results });
}
