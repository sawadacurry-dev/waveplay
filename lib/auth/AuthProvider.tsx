"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { PlanId, User } from "@/types/user";

/**
 * ログイン状態を画面に配るコンテキスト。mode で2通りに動く(app/layout.tsx が渡す)。
 *
 * - mock:    仮のログイン。メールアドレスをブラウザの localStorage に保存するだけ
 *            (パスワードは確かめない。AWS なしで画面を作るとき用)
 * - cognito: Amazon Cognito でログインする。ログイン画面は Cognito のもので、
 *            ログイン中かどうかはサーバー(/api/auth/me)に聞く。
 *            本人の証明は JavaScript から読めないクッキーに入っている(lib/auth/session.ts)
 *
 * 契約プラン(planId)はどちらの mode でも、まだ localStorage に置く仮のもの。
 * 決済(Stripe)を入れるときに、サーバーの DB に移す。
 */

export type AuthMode = "mock" | "cognito";

const STORAGE_KEY = "waveplay:mock-user";
/** cognito のときの仮の契約プラン。人ごとに分けて覚える */
const planKey = (userId: string) => `waveplay:plan:${userId}`;

interface AuthContextValue {
  mode: AuthMode;
  user: User | null;
  isLoading: boolean;
  /** mock のときだけ使う(メールアドレスで仮ログイン) */
  login: (email: string) => void;
  /** cognito のとき:Cognito のログイン(または新規登録)画面へ移る */
  startLogin: (next: string, screen?: "login" | "signup") => void;
  logout: () => void;
  subscribe: (planId: PlanId) => void;
  /** ニックネームを保存できたあと、画面の表示をそろえる(保存はサーバーの app/account/actions.ts) */
  applyNickname: (nickname: string) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

/**
 * localStorageの値はユーザーが自由に書き換えられるうえ、User型を変更した
 * 場合は古い形のデータが残る。JSON.parse が通っても中身がUserとは限らない
 * ため、必要なフィールドが揃っているかを確認してから採用する。
 */
function isValidUser(value: unknown): value is User {
  if (typeof value !== "object" || value === null) return false;
  const u = value as Record<string, unknown>;
  return (
    typeof u.id === "string" &&
    typeof u.name === "string" &&
    typeof u.email === "string" &&
    typeof u.avatarInitial === "string" &&
    (u.planId === null || u.planId === "basic" || u.planId === "premium")
  );
}

function readPlan(userId: string): PlanId | null {
  const v = window.localStorage.getItem(planKey(userId));
  return v === "basic" || v === "premium" ? v : null;
}

/** サーバーが返したログイン中の人を、画面で使う User の形にする */
type SessionResponse = {
  userId: string;
  email: string;
  nickname?: string;
  isAdmin?: boolean;
};

function toUser(session: SessionResponse): User {
  const namePart = session.nickname || session.email.split("@")[0] || "ユーザー";
  return {
    id: session.userId,
    name: namePart,
    nickname: session.nickname ?? "",
    email: session.email,
    avatarInitial: namePart.charAt(0).toUpperCase(),
    planId: readPlan(session.userId),
    isAdmin: session.isAdmin === true,
  };
}

export function AuthProvider({
  mode,
  children,
}: {
  mode: AuthMode;
  children: ReactNode;
}) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (mode !== "cognito") return;
    // ログイン中かどうかはサーバーに聞く(クッキーの中身はブラウザから読めない)
    let cancelled = false;
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : { user: null }))
      .then((data: { user: SessionResponse | null }) => {
        if (!cancelled) setUser(data.user ? toUser(data.user) : null);
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode]);

  useEffect(() => {
    if (mode !== "mock") return;
    // SSR時点ではlocalStorageにアクセスできないため、意図的に
    // マウント後のeffectで読み込んでいる(ハイドレーション不一致を防ぐため)。
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;

      if (isValidUser(parsed)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setUser(parsed);
      } else if (raw) {
        // 形が合わないデータを残すと毎回ここを通るので破棄する
        window.localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // JSONとして壊れている場合も同様に破棄する
      window.localStorage.removeItem(STORAGE_KEY);
    } finally {
      setIsLoading(false);
    }
  }, [mode]);

  const persist = useCallback((next: User | null) => {
    setUser(next);
    if (next) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  const login = useCallback(
    (email: string) => {
      // 実際のパスワード検証は行わない(モック)。メールアドレスから
      // 表示名とアバターの頭文字を生成するだけ。
      const namePart = email.split("@")[0] || "ユーザー";
      persist({
        id: `mock-${namePart}`,
        name: namePart,
        email,
        avatarInitial: namePart.charAt(0).toUpperCase(),
        planId: null,
      });
    },
    [persist]
  );

  const startLogin = useCallback(
    (next: string, screen: "login" | "signup" = "login") => {
      const q = new URLSearchParams({ next });
      if (screen === "signup") q.set("screen", "signup");
      // 画面ではなく、外の Cognito へ移す API なので、ページごと移動する
      // (router.push だと Cognito へのリダイレクトを辿れない)
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = `/api/auth/login?${q}`;
    },
    []
  );

  const logout = useCallback(() => {
    if (mode !== "cognito") {
      persist(null);
      return;
    }
    // ログアウトは POST で送る(app/api/auth/logout/route.ts)。
    // サーバーがクッキーを消し、Cognito からもログアウトしてトップに戻る。
    const form = document.createElement("form");
    form.method = "POST";
    form.action = "/api/auth/logout";
    document.body.appendChild(form);
    form.submit();
  }, [mode, persist]);

  const subscribe = useCallback(
    (planId: PlanId) => {
      if (!user) return;
      if (mode === "cognito") {
        window.localStorage.setItem(planKey(user.id), planId);
        setUser({ ...user, planId });
      } else {
        persist({ ...user, planId });
      }
    },
    [mode, user, persist]
  );

  const applyNickname = useCallback((nickname: string) => {
    setUser((prev) =>
      prev
        ? { ...prev, nickname, name: nickname, avatarInitial: nickname.charAt(0).toUpperCase() }
        : prev
    );
  }, []);

  const value = useMemo(
    () => ({ mode, user, isLoading, login, startLogin, logout, subscribe, applyNickname }),
    [mode, user, isLoading, login, startLogin, logout, subscribe, applyNickname]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
