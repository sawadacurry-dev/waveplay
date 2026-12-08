// ニックネームの決まり(画面とサーバーの両方で使う)。
// ライブコメントの名前として、ほかの視聴者に見える。

export const NICKNAME_MAX_LENGTH = 20;

/** 運営になりすませないよう、使えない言葉(大文字・小文字は区別しない) */
const RESERVED_WORDS = ["waveplay", "運営", "公式", "管理者", "admin", "staff", "スタッフ"];

/** 前後の空白を除き、全角英数などをそろえる */
export function normalizeNickname(input: string): string {
  return input.normalize("NFKC").trim().replace(/\s+/g, " ");
}

/** 使えるニックネームなら null、だめならその理由 */
export function nicknameError(nickname: string): string | null {
  if (!nickname) return "ニックネームを入れてください。";
  // 絵文字などは1文字が2つ分に数えられるので、見た目の文字数で数える
  if ([...nickname].length > NICKNAME_MAX_LENGTH) {
    return `ニックネームは${NICKNAME_MAX_LENGTH}文字までです。`;
  }
  // 改行や見えない制御文字は使えない
  if (/[\p{Cc}\p{Cf}]/u.test(nickname)) return "使えない文字が入っています。";
  if (nickname.includes("@")) return "メールアドレスのような名前は使えません。";
  const lower = nickname.toLowerCase();
  if (RESERVED_WORDS.some((w) => lower.includes(w))) {
    return "運営と見まちがえる名前は使えません。";
  }
  return null;
}
