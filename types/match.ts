// スポーツ種目のカテゴリ
export type SportCategory =
  | "beach-volleyball"
  | "beach-tennis"
  | "beach-soccer"
  | "footvolley"
  | "surfing";

export const SPORT_LABELS: Record<SportCategory, string> = {
  "beach-volleyball": "ビーチバレーボール",
  "beach-tennis": "ビーチテニス",
  "beach-soccer": "ビーチサッカー",
  footvolley: "フットバレー",
  surfing: "サーフィン",
};

// 配信ステータス
export type BroadcastStatus = "live" | "upcoming" | "archived";

// 試合の1チーム/選手ペア
export interface Competitor {
  id: string;
  name: string;
}

// スコア(セット制スポーツ想定。単一スコアの場合はcurrentのみ使用)
export interface Score {
  home: number;
  away: number;
  periodLabel?: string; // 例: "第2セット", "後半12分", "第3ピリオド"
}

// 会場情報
export interface Venue {
  prefecture: string;
  name: string;
}

// 1ポイントずつの記録(いまはビーチテニスだけ)。計算は lib/scoring/beach-tennis.ts
export interface PointRecord {
  /** 1文字が1ポイント。"h"=home が取った、"a"=away が取った */
  log: string;
  /** 何セットマッチか・最後をマッチタイブレークにするか */
  format: { sets: 1 | 3; finalMatchTiebreak: boolean };
  /** 最初にサーブしたチーム */
  firstServer: "home" | "away";
}

// 試合(配信)のメインエンティティ
export interface Match {
  id: string;
  sport: SportCategory;
  tournamentName: string; // 例: "ジャパンビーチバレーツアー 2024 決勝"
  round?: string; // 例: "関東オープン準決勝A"
  status: BroadcastStatus;
  startTime: string; // ISO8601
  home: Competitor;
  away: Competitor;
  score?: Score;
  points?: PointRecord; // 1ポイントずつの記録(あれば score はここから計算して入れる)
  winner?: "home" | "away"; // 勝ったほう(管理画面で入れる。勝敗予想の答え合わせに使う)
  venue: Venue;
  viewerCount?: number;
  thumbnailUrl?: string;
  // AWS IVS再生用
  playbackUrl?: string; // https://xxxx.m3u8 (ライブ)
  court?: number; // 配信しているコートの番号(infra のコートごとのチャンネル)
  chatRoomArn?: string; // ライブコメントのルーム(IVS Chat)。ないときはコメントがタブの中だけで動く
  archiveUrl?: string; // アーカイブ動画URL
  archiveDurationLabel?: string; // 例: "47分"
  archiveViews?: number;
}

// 大会(同一 tournamentName の試合をまとめた単位)
export interface Tournament {
  id: string;
  name: string;
  sport: SportCategory;
  venue: Venue; // 代表会場(最も早い試合の会場)
  venueCount: number; // 大会全体の会場数。2以上なら「他N会場」と補足表示する
  matchCount: number;
  liveCount: number;
  startTime: string; // 大会内で最も早い試合の開始時刻 (ISO8601)
  status: BroadcastStatus;
}

// トップページ集計統計
export interface HomeStats {
  liveCount: number;
  todayMatchCount: number;
  registeredSportsCount: number;
  totalViewers: number;
}
