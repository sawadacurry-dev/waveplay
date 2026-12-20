import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/admin/PrintButton";
import { getAdminUser } from "@/lib/auth/current-user";
import { loadMatches } from "@/lib/api/store";

export const metadata: Metadata = {
  title: "紙の予想カード | WAVEPLAY",
  robots: { index: false },
};

/** 1枚の A4 に入れるカードの数(切って配る) */
const CARDS_PER_PAGE = 4;

function Box({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-block h-4 w-4 border border-black" />
      {label}
    </span>
  );
}

/**
 * 会場の通信が切れたときの代わり:紙の予想カードと集計表。
 * 通信が切れてからは開けないので、試合の前に印刷しておく(docs/aws-setup.md の 20)。
 * 名前は書かせない(番号だけ)。お金や景品がないことも紙に書く。
 */
export default async function PrintPage({ params }: { params: Promise<{ matchId: string }> }) {
  const [{ matchId }, admin] = await Promise.all([params, getAdminUser()]);
  if (!admin) {
    return <p className="p-10 text-slate-100">管理者としてログインしてから開いてください。</p>;
  }
  const { schedule, archives } = await loadMatches();
  const match = [...schedule, ...archives].find((m) => m.id === matchId);
  if (!match) notFound();

  const home = match.home.name;
  const away = match.away.name;
  const ai = match.ai?.published ? match.ai : undefined;
  const aiName = ai ? (ai.favored === "home" ? home : away) : undefined;
  const title = match.round ?? match.tournamentName;

  return (
    <div className="bg-white text-black print:p-0">
      <div className="mx-auto max-w-[210mm] space-y-4 p-6 print:hidden">
        <p className="text-sm">
          会場の通信が切れたときに配る、紙の予想カードです(A4 に {CARDS_PER_PAGE} 枚。切って配ります)。
          通信が切れてからは開けないので、試合の前に印刷しておいてください。2枚目は集計表です。
        </p>
        <PrintButton />
      </div>

      {/* 1枚目:予想カード */}
      <div className="mx-auto grid max-w-[210mm] grid-cols-1 border-black print:max-w-none">
        {Array.from({ length: CARDS_PER_PAGE }, (_, i) => (
          <section
            key={i}
            className="flex h-[64mm] flex-col justify-between border-b border-dashed border-black px-8 py-4 text-[13px] leading-relaxed"
          >
            <div className="flex items-baseline justify-between">
              <p className="font-bold">WAVEPLAY 予想カード</p>
              <p>番号 ________(名前は書きません)</p>
            </div>
            <p className="text-[15px] font-bold">
              {home} vs {away}
              <span className="ml-2 text-xs font-normal">{title}</span>
            </p>
            <div>
              <p className="font-semibold">① 試合前:どちらが勝つ?</p>
              <p className="flex gap-8 pl-4">
                <Box label={home} />
                <Box label={away} />
              </p>
            </div>
            <div>
              <p className="font-semibold">
                ② 第1セットのあと:AI の予想は「
                {aiName ?? "____________"}」が有利。AI に乗る?逆らう?
              </p>
              <p className="flex gap-8 pl-4">
                <Box label="AI に乗る" />
                <Box label="AI に逆らう" />
              </p>
            </div>
            <p className="text-[10px]">予想は楽しむためのものです。お金や景品はありません。</p>
          </section>
        ))}
      </div>

      {/* 2枚目:集計表(運営が使う) */}
      <div className="mx-auto max-w-[210mm] break-before-page space-y-6 px-8 py-8 text-sm print:max-w-none">
        <h1 className="text-lg font-bold">
          集計表:{home} vs {away}({title})
        </h1>
        <p className="text-xs">
          紙のカードを数えて、正の字で書きます。通信が戻ったら、管理画面のスコアと勝ったチームを入れ直します。
        </p>
        <table className="w-full border-collapse text-left">
          <tbody>
            {[
              `① 試合前:${home} の勝ち`,
              `① 試合前:${away} の勝ち`,
              "② AI に乗る",
              "② AI に逆らう",
              "AI に勝った人(AI がはずれて、自分は当たった)",
            ].map((row) => (
              <tr key={row}>
                <th className="w-1/2 border border-black px-2 py-3 font-normal">{row}</th>
                <td className="border border-black px-2 py-3" />
              </tr>
            ))}
          </tbody>
        </table>

        <div>
          <p className="font-semibold">スコアの控え(セットごとのゲーム数)</p>
          <table className="mt-2 w-full border-collapse text-center">
            <thead>
              <tr>
                <th className="border border-black px-2 py-1" />
                <th className="border border-black px-2 py-1">第1セット</th>
                <th className="border border-black px-2 py-1">第2セット</th>
                <th className="border border-black px-2 py-1">第3セット</th>
                <th className="border border-black px-2 py-1">AI の予想(第1セットのあと)</th>
              </tr>
            </thead>
            <tbody>
              {[home, away].map((name) => (
                <tr key={name}>
                  <th className="border border-black px-2 py-3 text-left font-normal">{name}</th>
                  <td className="border border-black" />
                  <td className="border border-black" />
                  <td className="border border-black" />
                  <td className="border border-black" />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs">勝ったチーム:________________ 通信が切れた時刻:______ 戻った時刻:______</p>
      </div>
    </div>
  );
}
