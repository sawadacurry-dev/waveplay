import { notFound } from "next/navigation";
import { MapPin } from "lucide-react";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { IVSPlayer } from "@/components/player/IVSPlayer";
import { ViewerCount } from "@/components/player/ViewerCount";
import { ScoreBoard } from "@/components/match/ScoreBoard";
import { AiInsightPanel } from "@/components/match/AiInsightPanel";
import { ViewBeacon } from "@/components/match/ViewBeacon";
import { LiveRefresher } from "@/components/match/LiveRefresher";
import { matchVersion } from "@/lib/live/match-version";
import { LiveBadge, SportBadge } from "@/components/ui/Badge";
import { LiveCommentPanel } from "@/components/live/LiveCommentPanel";
import { CheerPanel } from "@/components/cheer/CheerPanel";
import { PredictionPanel } from "@/components/predict/PredictionPanel";
import { SecondHalfPanel } from "@/components/predict/SecondHalfPanel";
import { secondHalfStatus } from "@/lib/predict/second-half";
import { ContentRail, RailItem } from "@/components/rail/ContentRail";
import { MatchTile } from "@/components/rail/MatchTile";
import { SPORT_BADGE_STYLES } from "@/constants/sports";
import { SPORT_LABELS } from "@/types/match";
import { getHomeStats, getLiveMatches, getMatchById } from "@/lib/api/matches";
import { cookies } from "next/headers";
import {
  getCheers,
  getPredictionSummary,
  getRemainingCheers,
  validVisitorId,
  VIEWER_COOKIE,
  viewerKey,
} from "@/lib/api/engagement";
import { getCurrentUser } from "@/lib/auth/current-user";

interface LivePageProps {
  params: Promise<{ matchId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function LivePage({ params, searchParams }: LivePageProps) {
  const [{ matchId }, query] = await Promise.all([params, searchParams]);
  // 観戦会の A/B。?g=a で開くと「普通に見る」(予想と AI を出さない)。それ以外はいつもどおり(b)
  const group = query.g === "a" ? "a" : "b";
  const withPredictions = group === "b";
  // 応援の「あと何回押せるか」を出すために、だれが見ているかを調べる
  const [user, cookieStore] = await Promise.all([getCurrentUser(), cookies()]);
  const viewerId = viewerKey(user?.userId, validVisitorId(cookieStore.get(VIEWER_COOKIE)?.value));

  const [match, stats, liveMatches, cheers, cheersLeft, prediction, secondHalf] = await Promise.all([
    getMatchById(matchId),
    getHomeStats(),
    getLiveMatches(),
    // 応援の数が読めなくても、試合のページは出す
    getCheers(matchId).catch(() => ({ home: 0, away: 0 })),
    getRemainingCheers(matchId, viewerId).catch(() => undefined),
    getPredictionSummary(matchId, user?.userId).catch(() => undefined),
    getPredictionSummary(matchId, user?.userId, "second-half").catch(() => undefined),
  ]);

  if (!match) {
    notFound();
  }

  // 後半予想(観客 vs AI)は、AI の予想が試合ページに出ているときだけ
  const secondHalfState = secondHalfStatus(match);

  // 視聴中の試合は他の試合レールから除く
  const otherLive = liveMatches.filter((m) => m.id !== match.id);

  return (
    <>
      <Header liveCount={stats.liveCount} />

      <main className="flex-1">
        {/*
          プレイヤーは映像を主役にするため、左右の余白を詰めて幅いっぱいに置く。
          コメント欄は大画面では右に並べ、狭い画面では試合情報の下に回り込む。
          出し分けを display ではなくグリッドの配置で行っているのは、
          2つ描画するとコメントの状態が分裂して投稿が消えてしまうため。
        */}
        <div className="mx-auto grid max-w-[1600px] grid-cols-1 lg:grid-cols-[1fr_340px]">
          <div>
            <div className="bg-black">
              {match.playbackUrl ? (
                <IVSPlayer
                  playbackUrl={match.playbackUrl}
                  className="rounded-none"
                />
              ) : (
                <div className="flex aspect-video items-center justify-center bg-slate-900 text-slate-500">
                  現在この試合の配信はありません
                </div>
              )}
            </div>

            <div className="px-4 py-6 sm:px-6 lg:px-10">
              <div className="flex flex-wrap items-center gap-3">
                {match.status === "live" && <LiveBadge label="LIVE NOW" />}
                {match.viewerCount !== undefined && (
                  <ViewerCount count={match.viewerCount} />
                )}
                <SportBadge
                  label={SPORT_LABELS[match.sport]}
                  className={SPORT_BADGE_STYLES[match.sport]}
                />
              </div>

              <p className="mt-4 text-sm font-semibold text-sky-400">
                {match.round ?? match.tournamentName}
              </p>

              <div className="mt-3">
                <ScoreBoard
                  home={match.home}
                  away={match.away}
                  score={match.score}
                  size="md"
                />
              </div>

              <span className="mt-4 flex items-center gap-1.5 text-sm text-slate-400">
                <MapPin className="h-4 w-4" />
                {match.venue.prefecture}・{match.venue.name}
              </span>

              {/* AI の前半要約・後半予想(管理画面で「試合ページに出す」を押したものだけ) */}
              {withPredictions && match.ai?.published && (
                <AiInsightPanel
                  ai={match.ai}
                  homeName={match.home.name}
                  awayName={match.away.name}
                  className="mt-6 max-w-3xl"
                />
              )}

              <div className="mt-6 grid max-w-3xl gap-4 md:grid-cols-2">
                {withPredictions && prediction && (
                  <PredictionPanel
                    matchId={match.id}
                    homeName={match.home.name}
                    awayName={match.away.name}
                    status={match.status}
                    winner={match.winner}
                    totals={prediction.totals}
                    mine={prediction.mine}
                    isLoggedIn={!!user}
                  />
                )}
                {withPredictions && match.ai && secondHalfState !== "none" && secondHalf && (
                  <SecondHalfPanel
                    matchId={match.id}
                    homeName={match.home.name}
                    awayName={match.away.name}
                    aiPick={match.ai.favored}
                    status={secondHalfState}
                    winner={match.winner}
                    totals={secondHalf.totals}
                    mine={secondHalf.mine}
                    isLoggedIn={!!user}
                  />
                )}
                <CheerPanel
                  matchId={match.id}
                  homeName={match.home.name}
                  awayName={match.away.name}
                  initialTotals={cheers}
                  initialRemaining={cheersLeft}
                  canCheer={match.status === "live" || match.status === "upcoming"}
                />
              </div>

              <ViewBeacon matchId={match.id} group={group} />
              {/* ライブ中・配信予定のあいだは、開いたままでも新しくなる */}
              {(match.status === "live" || match.status === "upcoming") && (
                <LiveRefresher matchId={match.id} version={matchVersion(match)} />
              )}
              <p className="mt-4 max-w-3xl text-[11px] text-slate-500">
                探究の検証のため、このページを見ていた時間を、名前のない番号で記録しています。
              </p>
            </div>
          </div>

          <div className="px-4 pb-6 sm:px-6 lg:px-0 lg:pb-0">
            <LiveCommentPanel matchId={match.id} />
          </div>
        </div>

        {otherLive.length > 0 && (
          <div className="mx-auto max-w-[1600px] pb-8">
            <ContentRail title="ほかのライブ配信" moreHref="/schedule">
              {otherLive.map((m) => (
                <RailItem key={m.id}>
                  <MatchTile match={m} />
                </RailItem>
              ))}
            </ContentRail>
          </div>
        )}
      </main>

      <Footer />
    </>
  );
}
