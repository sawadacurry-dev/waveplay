// 配信の録画(IVS が S3 に自動で保存したもの)を探す(サーバー専用。管理画面で使う)。
//
// IVS は録画を次の場所に置く:
//   ivs/v1/<アカウント>/<チャンネル>/<年>/<月>/<日>/<時>/<分>/<録画id>/
//     events/recording-started.json  … 録画が始まった
//     events/recording-ended.json    … 録画が終わった(長さなどが入っている)
//     media/hls/master.m3u8          … 再生するファイル
//     media/thumbnails/thumb<N>.jpg  … 1分ごとの画像
// 再生は CloudFront(RECORDINGS_CDN)を通す。S3 には直接つながない。

import "server-only";

import { GetObjectCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";

const BUCKET = process.env.RECORDINGS_BUCKET;
const CDN = process.env.RECORDINGS_CDN;

/** 録画が使えるか(バケットと CDN の両方が設定されているか) */
export function recordingsEnabled(): boolean {
  return !!BUCKET && !!CDN;
}

export interface Recording {
  /** 録画の場所(ivs/v1/…/<録画id>/)。画面からはこれだけを送る */
  prefix: string;
  startedAt: string; // ISO8601
  endedAt?: string; // まだ録画中なら undefined
  durationMs?: number;
  /** 再生用の URL(CloudFront) */
  playbackUrl: string;
  /** サムネイル(真ん中あたりの1枚) */
  thumbnailUrl?: string;
}

/** 録画の場所として正しい形か(画面から送られた値を確かめる) */
const PREFIX = /^ivs\/v1\/\d{12}\/[A-Za-z0-9]+\/\d{4}\/\d{1,2}\/\d{1,2}\/\d{1,2}\/\d{1,2}\/[A-Za-z0-9]+\/$/;

let client: S3Client | undefined;
function getClient() {
  client ??= new S3Client({ region: process.env.AWS_REGION ?? "ap-northeast-1" });
  return client;
}

/** 再生URL(https://….m3u8)から、そのチャンネルの録画の場所(ivs/v1/<アカウント>/<チャンネル>/)を出す */
export function channelRecordingPrefix(playbackUrl: string): string | undefined {
  const m = /\.(\d{12})\.channel\.([A-Za-z0-9]+)\.m3u8$/.exec(playbackUrl);
  return m ? `ivs/v1/${m[1]}/${m[2]}/` : undefined;
}

/** prefix のすぐ下の「フォルダ」を、新しい(数の大きい)順に */
async function childPrefixes(prefix: string): Promise<string[]> {
  const res = await getClient().send(
    new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, Delimiter: "/", MaxKeys: 1000 }),
  );
  const names = (res.CommonPrefixes ?? [])
    .map((p) => p.Prefix)
    .filter((p): p is string => !!p);
  const last = (p: string) => p.slice(prefix.length, -1);
  return names.sort((a, b) => {
    const na = Number(last(a));
    const nb = Number(last(b));
    return Number.isNaN(na) || Number.isNaN(nb) ? last(b).localeCompare(last(a)) : nb - na;
  });
}

async function readJson(key: string): Promise<Record<string, unknown> | undefined> {
  try {
    const res = await getClient().send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
    const text = await res.Body?.transformToString();
    return text ? (JSON.parse(text) as Record<string, unknown>) : undefined;
  } catch (err) {
    if ((err as { name?: string })?.name === "NoSuchKey") return undefined;
    throw err;
  }
}

/** 録画1本の情報。場所が正しくない・録画が見つからないときは undefined */
export async function getRecording(prefix: string): Promise<Recording | undefined> {
  if (!recordingsEnabled() || !PREFIX.test(prefix)) return undefined;
  const ended = await readJson(`${prefix}events/recording-ended.json`);
  const started = ended ?? (await readJson(`${prefix}events/recording-started.json`));
  if (!started) return undefined;

  const media = (ended?.media ?? {}) as {
    hls?: { duration_ms?: number; path?: string; playlist?: string };
    thumbnails?: { path?: string };
  };
  const hlsPath = media.hls?.path ?? "media/hls";
  const playlist = media.hls?.playlist ?? "master.m3u8";
  const durationMs = typeof media.hls?.duration_ms === "number" ? media.hls.duration_ms : undefined;
  // サムネイルは1分ごと。真ん中あたり(最大で5分目)の1枚を使う
  const thumbIndex = durationMs ? Math.min(5, Math.floor(durationMs / 60_000 / 2)) : 0;

  return {
    prefix,
    startedAt: String(started.recording_started_at ?? ""),
    endedAt: ended ? String(ended.recording_ended_at ?? "") : undefined,
    durationMs,
    playbackUrl: `https://${CDN}/${prefix}${hlsPath}/${playlist}`,
    thumbnailUrl: ended
      ? `https://${CDN}/${prefix}${media.thumbnails?.path ?? "media/thumbnails"}/thumb${thumbIndex}.jpg`
      : undefined,
  };
}

/**
 * そのチャンネル(コート)の新しい録画を、新しい順に最大 limit 本。
 * 年→月→日→時→分→録画id の順に、新しいほうから降りていく(全部のファイルを読まない)
 */
export async function listRecordings(playbackUrl: string, limit = 8): Promise<Recording[]> {
  const root = recordingsEnabled() ? channelRecordingPrefix(playbackUrl) : undefined;
  if (!root) return [];

  const found: string[] = [];
  async function walk(prefix: string, depth: number) {
    if (found.length >= limit) return;
    const children = await childPrefixes(prefix);
    for (const child of children) {
      if (found.length >= limit) return;
      // 年・月・日・時・分の5段の下が録画id
      if (depth === 5) found.push(child);
      else await walk(child, depth + 1);
    }
  }
  await walk(root, 0);

  const list = await Promise.all(found.map((p) => getRecording(p)));
  return list
    .filter((r): r is Recording => !!r)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/** 「47分」のような長さの表示 */
export function durationLabel(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes}分`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}時間${m}分` : `${h}時間`;
}
