import { Clapperboard, ExternalLink } from "lucide-react";
import type { Match } from "@/types/match";

/**
 * ビーチショート(別のサイト)のアドレス。Amplify の環境変数 NEXT_PUBLIC_BEACH_SHORTS_URL に入れる。
 * 未設定ならボタンを出さない
 */
const BEACH_SHORTS_URL = process.env.NEXT_PUBLIC_BEACH_SHORTS_URL?.replace(/\/+$/, "");

/**
 * ビーチショートが扱える試合か。
 * アーカイブになっていて、録画(CloudFront の .m3u8)がある試合だけ(ビーチショートは、それ以外を一覧に出さない)
 */
export function canMakeShort(match: Match): boolean {
  if (match.status !== "archived" || !match.archiveUrl) return false;
  try {
    const url = new URL(match.archiveUrl);
    const cdn = process.env.RECORDINGS_CDN;
    const fromCdn = cdn ? url.hostname === cdn : url.hostname.endsWith(".cloudfront.net");
    return url.protocol === "https:" && fromCdn && url.pathname.endsWith(".m3u8");
  } catch {
    return false;
  }
}

/** アーカイブの試合ページの「この試合でショートを作る」。ビーチショートを新しいタブで開く */
export function MakeShortButton({ match }: { match: Match }) {
  if (!BEACH_SHORTS_URL || !canMakeShort(match)) return null;
  const href = `${BEACH_SHORTS_URL}/new?waveplay=${encodeURIComponent(match.id)}`;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-sky-400"
      >
        <Clapperboard className="h-4 w-4" />
        この試合でショートを作る
        <ExternalLink className="h-3.5 w-3.5" />
      </a>
      <p className="text-xs text-slate-400">ビーチショート(別のサイト)が新しいタブで開きます。</p>
    </div>
  );
}
