// POST /api/chat/token … ライブコメント(IVS Chat)に入るための通行証(チャットトークン)を出す。
//
//   ログインしている人 … コメントを「見る」と「書く」ができる通行証
//   ログインしていない人 … 「見る」だけの通行証
//
// 通行証は IVS Chat のルームに直接つなぐためのもので、60分で切れる(切れたら画面がまたここに来る)。
// IVS_CHAT_ROOM_ARN が設定されていなければ 404 を返し、画面はこれまでどおり自分の画面の中だけで動く。

import { randomUUID } from "node:crypto";
import { CreateChatTokenCommand, IvschatClient } from "@aws-sdk/client-ivschat";
import { NextResponse, type NextRequest } from "next/server";
import { AUTH_DRIVER, ID_COOKIE, verifyIdToken } from "@/lib/auth/session";

const REGION = process.env.AWS_REGION ?? "ap-northeast-1";
let client: IvschatClient | undefined;

/**
 * コメント欄に出す名前。メールアドレスをそのまま見せると、ほかの視聴者に知られてしまうので、
 * 頭の3文字だけを使う(ニックネームを登録できるようになったら、そちらに置き換える)。
 */
function displayNameFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "";
  return local ? `${local.slice(0, 3)}***` : "視聴者";
}

export async function POST(request: NextRequest) {
  const roomArn = process.env.IVS_CHAT_ROOM_ARN;
  if (!roomArn) {
    return NextResponse.json({ error: "chat_disabled" }, { status: 404 });
  }

  // ログイン中かどうかはサーバーで確かめる(画面から送られた名前は信用しない)
  const user =
    AUTH_DRIVER === "cognito" ? await verifyIdToken(request.cookies.get(ID_COOKIE)?.value) : null;

  client ??= new IvschatClient({ region: REGION });
  try {
    const res = await client.send(
      new CreateChatTokenCommand({
        roomIdentifier: roomArn,
        userId: user ? user.userId : `guest-${randomUUID()}`,
        capabilities: user ? ["SEND_MESSAGE"] : [],
        attributes: { displayName: user ? displayNameFromEmail(user.email) : "ゲスト" },
        sessionDurationInMinutes: 60,
      }),
    );
    return NextResponse.json(
      {
        token: res.token,
        sessionExpirationTime: res.sessionExpirationTime,
        tokenExpirationTime: res.tokenExpirationTime,
        region: REGION,
        canSend: Boolean(user),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[chat] CreateChatToken に失敗しました", err);
    return NextResponse.json({ error: "token_failed" }, { status: 502 });
  }
}
