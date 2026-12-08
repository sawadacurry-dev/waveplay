"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Send } from "lucide-react";
import type { ChatRoom } from "amazon-ivs-chat-messaging";
import { useAuth } from "@/lib/auth/AuthProvider";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

interface Comment {
  id: string;
  author: string;
  body: string;
}

const SEED_COMMENTS: Comment[] = [
  { id: "c1", author: "ビーチバレー好き", body: "第2セットから流れが変わりましたね" },
  { id: "c2", author: "湘南在住", body: "現地の風が強そう、サーブ読みにくそう" },
  { id: "c3", author: "観戦初心者", body: "このスコアだとどっちが有利なんですか?" },
];

/** 一度に画面に残すコメントの数(古いものから消す。長時間の配信でも重くならないように) */
const MAX_COMMENTS = 200;
/** 1回のコメントの長さの上限(IVS Chat のルームの設定と同じ。infra/lib/waveplay-stack.ts) */
const MAX_LENGTH = 200;

type ChatMode =
  | { kind: "connecting" }
  /** IVS Chat の設定がない(AWS なしで動かすとき)。コメントはこのタブの中だけ */
  | { kind: "local" }
  | { kind: "live"; canSend: boolean }
  | { kind: "error" };

interface TokenResponse {
  token: string;
  sessionExpirationTime?: string;
  tokenExpirationTime?: string;
  region: string;
  canSend: boolean;
}

/** サーバー(app/api/chat/token)から、その試合のコメントの通行証をもらう。ルームがなければ null */
async function fetchChatToken(matchId: string): Promise<TokenResponse | null> {
  const res = await fetch("/api/chat/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ matchId }),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`chat token: ${res.status}`);
  return (await res.json()) as TokenResponse;
}

/**
 * ライブコメント。その試合(のコート)の IVS Chat のルームにつないで、ほかの視聴者とリアルタイムにやり取りする。
 * ログインしていない人は読むだけ。その試合にルームがないときは、これまでどおり
 * このブラウザタブの中だけで動く(見た目は同じ)。
 */
export function LiveCommentPanel({ matchId }: { matchId: string }) {
  const { user, isLoading } = useAuth();
  const [mode, setMode] = useState<ChatMode>({ kind: "connecting" });
  const [comments, setComments] = useState<Comment[]>([]);
  const [draft, setDraft] = useState("");
  const [isSending, setIsSending] = useState(false);
  const roomRef = useRef<ChatRoom | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // ログイン状態がわかってからつなぐ(ログインしているかで、もらえる通行証が変わるため)。
  // 試合が変わったら(別の試合のページに移ったら)、そのルームにつなぎ直す。
  // ニックネームを変えたときも、新しい名前の通行証でつなぎ直す
  useEffect(() => {
    if (isLoading) return;
    let cancelled = false;
    let room: ChatRoom | null = null;

    (async () => {
      try {
        const first = await fetchChatToken(matchId);
        if (cancelled) return;
        if (!first) {
          setComments(SEED_COMMENTS);
          setMode({ kind: "local" });
          return;
        }

        // WebSocket を使う部品なので、ブラウザで動くときだけ読み込む
        const { ChatRoom } = await import("amazon-ivs-chat-messaging");
        if (cancelled) return;

        // 最初の通行証は手元のものを使い、2回目(期限切れ・つなぎ直し)からはサーバーにもらう
        let pending: TokenResponse | null = first;
        room = new ChatRoom({
          regionOrUrl: first.region,
          tokenProvider: async () => {
            const t = pending ?? (await fetchChatToken(matchId));
            pending = null;
            if (!t) throw new Error("chat disabled");
            return {
              token: t.token,
              sessionExpirationTime: t.sessionExpirationTime,
              tokenExpirationTime: t.tokenExpirationTime,
            };
          },
        });
        room.logLevel = "error";
        room.addListener("connect", () => {
          if (!cancelled) setMode({ kind: "live", canSend: first.canSend });
        });
        room.addListener("disconnect", (reason) => {
          // 自分で切ったとき(ページを離れた)以外は、つながらなくなったことを出す
          if (!cancelled && reason !== "clientDisconnect") setMode({ kind: "error" });
        });
        room.addListener("message", (m) => {
          if (cancelled) return;
          setComments((prev) =>
            [
              ...prev,
              {
                id: m.id,
                author: m.sender.attributes?.displayName ?? "視聴者",
                body: m.content,
              },
            ].slice(-MAX_COMMENTS)
          );
        });
        roomRef.current = room;
        room.connect();
      } catch {
        if (!cancelled) setMode({ kind: "error" });
      }
    })();

    return () => {
      cancelled = true;
      room?.disconnect();
      roomRef.current = null;
      // 次につなぐとき(ログイン状態が変わったとき)は空から始める
      setComments([]);
      setMode({ kind: "connecting" });
    };
  }, [isLoading, user?.id, user?.nickname, matchId]);

  // 新しいコメントは末尾に追加されるため、追加のたびに最下部へ送る。
  // これが無いと自分の投稿がスクロール外に隠れて見えない。
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [comments]);

  const canSend =
    (mode.kind === "local" && Boolean(user)) || (mode.kind === "live" && mode.canSend);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const body = draft.trim();
    if (!body || !canSend) return;

    if (mode.kind === "local") {
      setComments((prev) => [
        ...prev,
        { id: crypto.randomUUID(), author: user?.name ?? "ゲスト", body },
      ]);
      setDraft("");
      return;
    }

    const room = roomRef.current;
    if (!room) return;
    setIsSending(true);
    try {
      const { SendMessageRequest } = await import("amazon-ivs-chat-messaging");
      // 送ったコメントは、ほかの人と同じく "message" で戻ってきて一覧に出る
      await room.sendMessage(new SendMessageRequest(body));
      setDraft("");
    } catch {
      // 送れなかったとき(速すぎる・長すぎるなど)は、入力を残したままにする
    } finally {
      setIsSending(false);
    }
  }

  const placeholder = !user
    ? "コメントにはログインが必要です"
    : mode.kind === "connecting"
      ? "つないでいます…"
      : mode.kind === "error"
        ? "コメントにつなげませんでした"
        : "コメントを入力";

  return (
    <Card className="flex h-full max-h-[560px] flex-col">
      <div className="flex items-center justify-between border-b border-white/5 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-200">ライブコメント</h2>
        {mode.kind === "error" && (
          <span className="text-xs text-red-400">接続が切れました。再読み込みしてください</span>
        )}
      </div>

      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {comments.length === 0 && mode.kind === "live" && (
          <p className="text-sm text-slate-400">まだコメントはありません</p>
        )}
        {comments.map((c) => (
          <div key={c.id} className="text-sm">
            <span className="font-semibold text-sky-400">{c.author}</span>
            <span className="ml-2 break-words text-slate-300">{c.body}</span>
          </div>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2 border-t border-white/5 p-3">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={placeholder}
          aria-label="コメント"
          maxLength={MAX_LENGTH}
          disabled={!canSend || isSending}
          className="flex-1 rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus-visible:border-sky-500/50 disabled:opacity-50"
        />
        <Button type="submit" disabled={!canSend || isSending || !draft.trim()} aria-label="送信">
          <Send className="h-4 w-4" />
        </Button>
      </form>
      {mode.kind === "live" && mode.canSend && !user?.nickname && (
        <p className="px-3 pb-3 text-xs text-slate-400">
          コメントの名前は、メールアドレスの頭3文字で出ます。{" "}
          <Link href="/account" className="text-sky-400 underline-offset-2 hover:underline">
            ニックネームを決める
          </Link>
        </p>
      )}
    </Card>
  );
}
