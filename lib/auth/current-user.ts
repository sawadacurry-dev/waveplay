// サーバーの画面(Server Component)と Server Action から、ログイン中の人を調べる。
// クッキー(wp_id)の署名をその場で確かめるので、画面から送られた値は信用しない。

import "server-only";

import { cookies } from "next/headers";
import { AUTH_DRIVER, ID_COOKIE, verifyIdToken, type SessionUser } from "./session";

/** ログイン中の人。ログインしていない・期限切れ・仮ログイン(mock)なら null */
export async function getCurrentUser(): Promise<SessionUser | null> {
  if (AUTH_DRIVER !== "cognito") return null;
  const token = (await cookies()).get(ID_COOKIE)?.value;
  return verifyIdToken(token);
}

/**
 * 管理者なら、その人を返す。そうでなければ null。
 * 管理画面のすべての Server Action の最初に呼ぶ(画面を出し分けるだけでは守れないため)。
 */
export async function getAdminUser(): Promise<SessionUser | null> {
  const user = await getCurrentUser();
  return user?.isAdmin ? user : null;
}
