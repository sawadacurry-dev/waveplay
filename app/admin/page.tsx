import type { Metadata } from "next";
import { ShieldAlert } from "lucide-react";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { Card } from "@/components/ui/Card";
import { MatchEditForm } from "@/components/admin/MatchEditForm";
import { CreateMatchForm } from "@/components/admin/CreateMatchForm";
import { getCurrentUser } from "@/lib/auth/current-user";
import { canWrite, loadMatches } from "@/lib/api/store";

export const metadata: Metadata = {
  title: "管理画面 | WAVEPLAY",
  robots: { index: false },
};

/**
 * 管理画面。Cognito の admins グループに入っている人だけが使える。
 * ここで出し分けるのは見た目のためで、保存のたびに app/admin/actions.ts でも確かめる。
 */
export default async function AdminPage() {
  const [user, { schedule, courts }] = await Promise.all([getCurrentUser(), loadMatches()]);
  const live = schedule.filter((m) => m.status === "live");
  const liveCount = live.length;
  // 同じコートでライブ中のほかの試合(前の版で保存されたものなど)を見つけて、注意を出す
  const conflictFor = (id: string, court?: number) => {
    if (!court) return undefined;
    const other = live.find((m) => m.id !== id && m.court === court);
    return other ? `${other.home.name} vs ${other.away.name}` : undefined;
  };

  return (
    <>
      <Header liveCount={liveCount} />
      <main className="flex-1">
        <div className="mx-auto max-w-5xl space-y-8 px-6 py-10">
          <h1 className="text-2xl font-bold text-slate-100">管理画面</h1>

          {!user?.isAdmin ? (
            <Card className="flex flex-col items-start gap-4 p-6">
              <p className="flex items-center gap-2 font-semibold text-slate-100">
                <ShieldAlert className="h-5 w-5 text-amber-400" />
                {user ? "このアカウントは管理者ではありません" : "管理者としてログインしてください"}
              </p>
              <p className="text-sm text-slate-400">
                {user
                  ? "管理者にしてもらったあとは、一度ログアウトしてログインし直すと使えるようになります。"
                  : "ログインが1時間で切れたときも、ここに来ます。"}
              </p>
              {!user && (
                // 外の Cognito へ移る API なので、ページごと移動する(Link だと辿れない)
                <a
                  href="/api/auth/login?next=%2Fadmin"
                  className="inline-flex items-center justify-center rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
                >
                  ログイン
                </a>
              )}
            </Card>
          ) : (
            <>
              {!canWrite() && (
                <Card className="p-4 text-sm text-amber-300">
                  いまは仮データ(DB_DRIVER=mock)なので、保存できません。
                </Card>
              )}
              {courts.length === 0 && canWrite() && (
                <Card className="p-4 text-sm text-amber-300">
                  コートの情報が DB にありません。PC で `npm run db:seed` を実行してください
                  (docs/aws-setup.md の手順9)。
                </Card>
              )}

              <section className="space-y-3">
                <div>
                  <h2 className="text-lg font-semibold text-slate-100">今日の試合</h2>
                  <p className="text-sm text-slate-400">
                    「ライブ中」にして配信するコートを選ぶと、その試合のページでコートの映像とコメントが出ます。
                    同じコートで2つの試合を同時に「ライブ中」にはできません。
                    試合が終わったら「終了」にして「勝ったチーム」を選ぶと、勝敗予想の答え合わせが出ます。
                  </p>
                </div>
                {schedule.map((m) => (
                  <MatchEditForm
                    key={m.id}
                    match={m}
                    courts={courts.map((c) => c.court)}
                    courtConflict={m.status === "live" ? conflictFor(m.id, m.court) : undefined}
                  />
                ))}
              </section>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-slate-100">試合を作る</h2>
                <CreateMatchForm />
              </section>
            </>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
