"use server";

// アカウント画面から呼ぶ書き込み(Server Action)。
//
// ニックネームは Cognito の利用者の情報(標準の項目 nickname)に保存する。
// 保存したあと本人の証明(ID トークン)を取り直すので、ライブコメントにもすぐ反映される。
// ⚠️ 画面を通さずに呼ばれることもあるので、ログイン中の本人かをサーバーで確かめ、本人の分だけを書き換える。

import { cookies } from "next/headers";
import {
  AdminUpdateUserAttributesCommand,
  CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";
import { getCurrentUser } from "@/lib/auth/current-user";
import { nicknameError, normalizeNickname } from "@/lib/auth/nickname";
import {
  actionCookieOptions,
  ID_COOKIE,
  ID_COOKIE_MAX_AGE,
  REFRESH_COOKIE,
  refreshIdToken,
  userPoolId,
} from "@/lib/auth/session";

export type NicknameActionState = { ok: boolean; message: string; nickname?: string } | null;

let client: CognitoIdentityProviderClient | undefined;

export async function saveNicknameAction(
  _prev: NicknameActionState,
  formData: FormData,
): Promise<NicknameActionState> {
  const user = await getCurrentUser();
  if (!user) {
    return { ok: false, message: "ログインが切れました。ページを再読み込みしてから、もう一度試してください。" };
  }

  const raw = formData.get("nickname");
  const nickname = normalizeNickname(typeof raw === "string" ? raw.slice(0, 200) : "");
  const error = nicknameError(nickname);
  if (error) return { ok: false, message: error };

  client ??= new CognitoIdentityProviderClient({
    region: process.env.AWS_REGION ?? "ap-northeast-1",
  });
  try {
    await client.send(
      new AdminUpdateUserAttributesCommand({
        UserPoolId: userPoolId(),
        // 書き換える相手は、確かめたクッキーの本人だけ(画面から送られた値では選ばない)
        Username: user.username,
        UserAttributes: [{ Name: "nickname", Value: nickname }],
      }),
    );
  } catch (err) {
    console.error("[account] ニックネームの保存に失敗しました", err);
    return { ok: false, message: "保存に失敗しました。時間をおいて、もう一度試してください。" };
  }

  // 新しいニックネームが入った ID トークンに取り替える
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get(REFRESH_COOKIE)?.value;
  const tokens = refreshToken ? await refreshIdToken(refreshToken) : null;
  if (tokens) {
    cookieStore.set(ID_COOKIE, tokens.id_token, actionCookieOptions(ID_COOKIE_MAX_AGE));
  }

  return {
    ok: true,
    message: tokens
      ? "保存しました。"
      : "保存しました。コメントに反映されるのは、次にログインしたときです。",
    nickname,
  };
}
