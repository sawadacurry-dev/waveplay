// ライブ中のコートの、いま見ている人の数(IVS の GetStream)を読む(サーバー専用)。
//
// IVS が数える「同時視聴数」は、だいたい15秒ごとに更新される目安の数。
// 💰 GetStream は無料だが、1秒に呼べる回数に上限があるので、サーバーの中で30秒ためておく。

import "server-only";

import { GetStreamCommand, IvsClient } from "@aws-sdk/client-ivs";

const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; value: number | undefined }>();
let client: IvsClient | undefined;

/** 再生URLから、そのチャンネルの ARN を出す */
export function channelArnFromPlaybackUrl(playbackUrl: string): string | undefined {
  const m = /\/api\/video\/v1\/([a-z0-9-]+)\.(\d{12})\.channel\.([A-Za-z0-9]+)\.m3u8$/.exec(playbackUrl);
  return m ? `arn:aws:ivs:${m[1]}:${m[2]}:channel/${m[3]}` : undefined;
}

/**
 * そのチャンネルの同時視聴数。配信していない・読めないときは undefined
 * (画面は「○人が視聴中」を出さない)
 */
export async function getViewerCount(playbackUrl: string): Promise<number | undefined> {
  const arn = channelArnFromPlaybackUrl(playbackUrl);
  if (!arn) return undefined;
  const hit = cache.get(arn);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

  client ??= new IvsClient({ region: process.env.AWS_REGION ?? "ap-northeast-1" });
  let value: number | undefined;
  try {
    const res = await client.send(new GetStreamCommand({ channelArn: arn }));
    value = typeof res.stream?.viewerCount === "number" ? res.stream.viewerCount : undefined;
  } catch (err) {
    // 配信していないとき(ChannelNotBroadcasting)はふつうのこと。それ以外だけ記録する
    if ((err as { name?: string })?.name !== "ChannelNotBroadcasting") {
      console.error("[viewers] 視聴数を読めませんでした", err);
    }
    value = undefined;
  }
  cache.set(arn, { at: Date.now(), value });
  return value;
}
