import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { AccountView } from "@/components/auth/AccountView";
import { PredictionRecord } from "@/components/predict/PredictionRecord";
import { getHomeStats } from "@/lib/api/matches";
import { getCurrentUser } from "@/lib/auth/current-user";

export default async function AccountPage() {
  const [stats, user] = await Promise.all([getHomeStats(), getCurrentUser()]);

  return (
    <>
      <Header liveCount={stats.liveCount} />
      <main className="flex-1">
        <div className="mx-auto max-w-2xl space-y-6 px-6 py-10">
          <AccountView />
          {/* 勝敗予想の成績は、本当のログイン(Cognito)のときだけ */}
          {user && <PredictionRecord userId={user.userId} />}
        </div>
      </main>
      <Footer />
    </>
  );
}
