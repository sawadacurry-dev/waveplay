import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, ShieldAlert } from "lucide-react";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { Card } from "@/components/ui/Card";
import { getAdminUser } from "@/lib/auth/current-user";
import { getHomeStats } from "@/lib/api/matches";
import { loadMatchStats } from "@/lib/stats/load";
import { STAGE_LABELS, type GroupSummary, type LeaveStage } from "@/lib/stats/match-stats";

export const metadata: Metadata = {
  title: "検証の数字 | WAVEPLAY",
  robots: { index: false },
};

const pct = (n: number, d: number) => (d === 0 ? "—" : `${Math.round((n / d) * 100)}%`);

const STAGE_ORDER: LeaveStage[] = ["before", "set1", "set2", "set3", "end", "after", "unknown"];

function GroupCard({ title, note, g }: { title: string; note: string; g: GroupSummary }) {
  return (
    <Card className="p-5">
      <h3 className="font-semibold text-slate-100">{title}</h3>
      <p className="text-xs text-slate-400">{note}</p>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-white/5 p-2">
          <dt className="text-xs text-slate-400">見た人</dt>
          <dd className="text-xl font-bold tabular-nums text-slate-100">{g.viewers}</dd>
        </div>
        <div className="rounded-lg bg-white/5 p-2">
          <dt className="text-xs text-slate-400">最後まで</dt>
          <dd className="text-xl font-bold tabular-nums text-emerald-400">
            {g.judged === 0 ? "—" : `${g.finished}人`}
          </dd>
          <dd className="text-xs text-slate-400">{pct(g.finished, g.judged)}</dd>
        </div>
        <div className="rounded-lg bg-white/5 p-2">
          <dt className="text-xs text-slate-400">見ていた時間(真ん中)</dt>
          <dd className="text-xl font-bold tabular-nums text-slate-100">
            {g.medianMinutes === undefined ? "—" : `${Math.round(g.medianMinutes)}分`}
          </dd>
        </div>
      </dl>
      {g.viewers > 0 && (
        <table className="mt-3 w-full text-sm">
          <caption className="mb-1 text-left text-xs text-slate-400">見るのをやめたとき</caption>
          <tbody>
            {STAGE_ORDER.filter((s) => g.stages[s] > 0).map((s) => (
              <tr key={s} className="border-t border-white/5">
                <td className="py-1 text-slate-300">{STAGE_LABELS[s]}</td>
                <td className="py-1 text-right tabular-nums text-slate-100">{g.stages[s]}人</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

/** 管理画面の「検証の数字」。観戦会・大会の A/B を比べるための数を出す */
export default async function MatchStatsPage({ params }: { params: Promise<{ matchId: string }> }) {
  const [{ matchId }, admin, { liveCount }] = await Promise.all([params, getAdminUser(), getHomeStats()]);

  if (!admin) {
    return (
      <>
        <Header liveCount={liveCount} />
        <main className="flex-1">
          <div className="mx-auto max-w-3xl px-6 py-10">
            <Card className="flex items-center gap-2 p-6 font-semibold text-slate-100">
              <ShieldAlert className="h-5 w-5 text-amber-400" />
              管理者としてログインしてください
            </Card>
          </div>
        </main>
        <Footer />
      </>
    );
  }

  const loaded = /^[A-Za-z0-9_-]{1,100}$/.test(matchId) ? await loadMatchStats(matchId) : undefined;
  if (!loaded) notFound();
  const { match, stats } = loaded;
  const p = stats.predictions;

  return (
    <>
      <Header liveCount={liveCount} />
      <main className="flex-1">
        <div className="mx-auto max-w-4xl space-y-6 px-6 py-10">
          <Link href="/admin" className="inline-flex items-center gap-1 text-sm text-sky-400 hover:text-sky-300">
            <ArrowLeft className="h-4 w-4" />
            管理画面へ
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-slate-100">検証の数字</h1>
            <p className="mt-1 text-slate-300">
              {match.home.name} vs {match.away.name}
              <span className="ml-2 text-sm text-slate-400">{match.round ?? match.tournamentName}</span>
            </p>
            <p className="mt-2 text-xs text-slate-400">
              試合ページを開いている人の画面から、1分ごとに「見ている」が届きます。
              「最後まで」は、試合が終わった時刻(最後のポイントの時刻)まで見ていた人です。
              {stats.endedAt === undefined &&
                " この試合は、まだ終わっていないか、ポイントの時刻がないので、「最後まで」はまだ出ません。"}
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <GroupCard title="B:予想・AI あり" note="いつもの試合ページ" g={stats.groups.b} />
            <GroupCard title="A:普通に見る" note="試合ページの URL の最後に ?g=a を付けて開いた人" g={stats.groups.a} />
          </div>

          <Card className="p-5">
            <h2 className="font-semibold text-slate-100">予想</h2>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
              <div className="rounded-lg bg-white/5 p-2">
                <dt className="text-xs text-slate-400">試合前に予想</dt>
                <dd className="text-xl font-bold tabular-nums text-slate-100">{p.pre}人</dd>
              </div>
              <div className="rounded-lg bg-white/5 p-2">
                <dt className="text-xs text-slate-400">後半も予想した</dt>
                <dd className="text-xl font-bold tabular-nums text-slate-100">{p.both}人</dd>
                <dd className="text-xs text-slate-400">試合前に予想した人の {pct(p.both, p.pre)}</dd>
              </div>
              <div className="rounded-lg bg-white/5 p-2">
                <dt className="text-xs text-slate-400">AI に乗った</dt>
                <dd className="text-xl font-bold tabular-nums text-violet-300">{pct(p.withAi, p.secondHalf)}</dd>
                <dd className="text-xs text-slate-400">
                  後半予想 {p.secondHalf}人のうち {p.withAi}人
                </dd>
              </div>
              <div className="rounded-lg bg-white/5 p-2">
                <dt className="text-xs text-slate-400">AI に勝った</dt>
                <dd className="text-xl font-bold tabular-nums text-emerald-400">
                  {p.beatAi === undefined ? "—" : `${p.beatAi}人`}
                </dd>
                <dd className="text-xs text-slate-400">勝ったチームを入れると出ます</dd>
              </div>
            </dl>
          </Card>

          <div className="flex flex-wrap items-center gap-3">
            <a
              href={`/admin/stats/${match.id}/csv`}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-sky-400"
            >
              <Download className="h-4 w-4" />
              1人ずつの記録(CSV)
            </a>
            <p className="text-xs text-slate-400">
              Excel で開けます。名前・メール・アカウントの番号は入りません。
            </p>
          </div>
          <p className="text-xs text-slate-500">
            観戦後の確認クイズ(3問)とアンケート(「また見たい」「やってみたい」)は、Google フォームなどで集めます。
          </p>
        </div>
      </main>
      <Footer />
    </>
  );
}
