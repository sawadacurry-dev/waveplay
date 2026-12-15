export interface User {
  id: string;
  name: string; // 画面に出す名前(ニックネームがあればそれ、なければメールアドレスの@の前)
  nickname?: string; // ライブコメントに出す名前。まだ決めていなければ空
  email: string;
  avatarInitial: string; // アバター画像の代わりに頭文字を表示(MVP)
  isAdmin?: boolean; // 管理画面へのリンクを出すかどうか(本当に使えるかはサーバーが毎回確かめる)
}
