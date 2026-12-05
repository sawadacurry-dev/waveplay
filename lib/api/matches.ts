import "server-only";

import {
  SPORT_LABELS,
  type HomeStats,
  type Match,
  type SportCategory,
  type Tournament,
} from "@/types/match";
import { loadMatches } from "./store";

/**
 * 画面が使う試合データの取得関数。
 * 中身(仮データか DynamoDB か)は lib/api/store.ts の DB_DRIVER で切り替わる。
 * 画面側はこのファイルの関数だけを使い、戻り値の型は変えない。
 *
 * DB を読むのでサーバー専用。ブラウザ側(クライアントコンポーネント)から
 * 使いたいときは app/api/ の Route Handler を経由する(例: 検索 /api/search)。
 */

// --- 公開API ---------------------------------------------------------------

// ライブ配信が1件も無い時間帯は存在しうるので undefined を返しうる。
// 呼び出し側で「注目試合なし」の表示を出し分けること。
export async function getHeroMatch(): Promise<Match | undefined> {
  const { schedule } = await loadMatches();
  return schedule.find((m) => m.status === "live");
}

export async function getLiveMatches(): Promise<Match[]> {
  const { schedule } = await loadMatches();
  return schedule.filter((m) => m.status === "live");
}

export async function getTodaySchedule(): Promise<Match[]> {
  const { schedule } = await loadMatches();
  return schedule;
}

export async function getMatchById(id: string): Promise<Match | undefined> {
  const { schedule } = await loadMatches();
  return schedule.find((m) => m.id === id);
}

export async function getArchives(): Promise<Match[]> {
  const { archives } = await loadMatches();
  return archives;
}

export async function getArchiveById(id: string): Promise<Match | undefined> {
  // 検索結果やスケジュールに出てくる「録画済みの試合」もアーカイブ詳細として
  // 開けるようにする。アーカイブ一覧に無い場合は試合データ側からも探す。
  // (これが無いと /archive/match-006 のようなURLが404になる)
  const { schedule, archives } = await loadMatches();
  return (
    archives.find((m) => m.id === id) ??
    schedule.find((m) => m.id === id && m.status === "archived")
  );
}

export async function searchAll(query: string): Promise<Match[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const [live, archives] = await Promise.all([getTodaySchedule(), getArchives()]);
  const all = [...live, ...archives];

  return all.filter((m) => {
    const haystack = [
      m.tournamentName,
      m.round ?? "",
      m.home.name,
      m.away.name,
      m.venue.name,
      m.venue.prefecture,
      SPORT_LABELS[m.sport],
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}

export interface SportRail {
  sport: SportCategory;
  label: string;
  matches: Match[];
}

/**
 * トップページの種目別レール用。
 * 配信予定・録画・アーカイブを種目ごとにまとめて返す。
 * 中身が無い種目(まだ試合が登録されていない種目)は返さない。
 */
export async function getSportRails(): Promise<SportRail[]> {
  const { schedule, archives } = await loadMatches();
  const all = [...schedule, ...archives];

  return (Object.keys(SPORT_LABELS) as SportCategory[])
    .map((sport) => ({
      sport,
      label: SPORT_LABELS[sport],
      matches: all.filter((m) => m.sport === sport),
    }))
    .filter((rail) => rail.matches.length > 0);
}

export async function getUpcomingMatches(): Promise<Match[]> {
  const { schedule } = await loadMatches();
  return schedule.filter((m) => m.status === "upcoming");
}

export async function getTournaments(): Promise<Tournament[]> {
  // MVPでは大会を独立したエンティティとして持たず、試合の tournamentName で
  // グルーピングして組み立てている。Phase2で大会APIができたら、戻り値の型を
  // 変えずにこの関数の中身だけを差し替える。
  const { schedule } = await loadMatches();
  const groups = new Map<string, Match[]>();

  for (const match of schedule) {
    const existing = groups.get(match.tournamentName);
    if (existing) existing.push(match);
    else groups.set(match.tournamentName, [match]);
  }

  const tournaments = [...groups.entries()].map(([name, matches]) => {
    const liveCount = matches.filter((m) => m.status === "live").length;
    const hasUpcoming = matches.some((m) => m.status === "upcoming");
    const earliest = matches.reduce((a, b) =>
      a.startTime <= b.startTime ? a : b
    );

    return {
      // 大会側にIDが無いため、その大会で最も早い試合のIDから安定したIDを作る
      id: `tour-${earliest.id}`,
      name,
      sport: earliest.sport,
      venue: earliest.venue,
      venueCount: new Set(
        matches.map((m) => `${m.venue.prefecture}/${m.venue.name}`)
      ).size,
      matchCount: matches.length,
      liveCount,
      startTime: earliest.startTime,
      status: liveCount > 0 ? "live" : hasUpcoming ? "upcoming" : "archived",
    } satisfies Tournament;
  });

  // 配信中の大会を先頭に、あとは開始が早い順
  return tournaments.sort(
    (a, b) =>
      b.liveCount - a.liveCount || a.startTime.localeCompare(b.startTime)
  );
}

export async function getHomeStats(): Promise<HomeStats> {
  // 固定値を返すと画面に並ぶカードの枚数とズレるため、一覧と同じデータから集計する。
  // 実API化の際も「一覧と統計が同じソースを見る」この形を保つこと。
  const { schedule } = await loadMatches();
  const live = schedule.filter((m) => m.status === "live");

  return {
    liveCount: live.length,
    todayMatchCount: schedule.length,
    // サービスが対応しているスポーツ種目の数(試合が無い種目も含む)
    registeredSportsCount: Object.keys(SPORT_LABELS).length,
    totalViewers: live.reduce((sum, m) => sum + (m.viewerCount ?? 0), 0),
  };
}
