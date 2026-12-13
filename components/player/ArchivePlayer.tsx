"use client";

import { useEffect, useRef, useState } from "react";
import type { MediaPlayer } from "amazon-ivs-player";
import { AlertTriangle, Loader2, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { createIVSPlayer, loadIVSPlayer } from "@/lib/ivs/client";
import { cn } from "@/lib/utils";

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/**
 * アーカイブ(録画)のプレイヤー。ライブ用の IVSPlayer と違い、好きな場所へ移れる(シーク)。
 * 録画は CloudFront から HLS で読む
 */
export function ArchivePlayer({ url, className }: { url: string; className?: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const playerRef = useRef<MediaPlayer | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "playing" | "paused" | "error">("loading");
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const IVS = await loadIVSPlayer();
        if (cancelled || !videoRef.current) return;
        const player = createIVSPlayer(IVS, videoRef.current);
        playerRef.current = player;
        const S = IVS.PlayerState;
        const E = IVS.PlayerEventType;
        player.addEventListener(S.READY, () => {
          if (cancelled) return;
          setDuration(player.getDuration());
          setState("ready");
        });
        player.addEventListener(S.PLAYING, () => !cancelled && setState("playing"));
        player.addEventListener(S.IDLE, () => !cancelled && setState("paused"));
        player.addEventListener(S.ENDED, () => !cancelled && setState("paused"));
        player.addEventListener(E.DURATION_CHANGED, (d: number) => !cancelled && setDuration(d));
        player.addEventListener(E.TIME_UPDATE, (t: number) => !cancelled && setPosition(t));
        player.addEventListener(E.ERROR, () => !cancelled && setState("error"));
        player.load(url);
      } catch {
        if (!cancelled) setState("error");
      }
    })();
    return () => {
      cancelled = true;
      playerRef.current?.pause();
      playerRef.current?.delete();
      playerRef.current = null;
    };
  }, [url]);

  const togglePlay = () => {
    const p = playerRef.current;
    if (!p) return;
    if (state === "playing") p.pause();
    else p.play();
  };
  const toggleMute = () => {
    const p = playerRef.current;
    if (!p) return;
    p.setMuted(!muted);
    setMuted(!muted);
  };
  const seek = (seconds: number) => {
    playerRef.current?.seekTo(seconds);
    setPosition(seconds);
  };

  const canControl = state !== "loading" && state !== "error";

  return (
    <div className={cn("relative overflow-hidden rounded-xl bg-black", className)}>
      <video
        ref={videoRef}
        playsInline
        onClick={togglePlay}
        className="aspect-video w-full cursor-pointer bg-black"
      />

      {state === "loading" && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/50">
          <Loader2 className="h-8 w-8 animate-spin text-sky-400" />
        </div>
      )}
      {state === "error" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/90 text-center">
          <AlertTriangle className="h-6 w-6 text-amber-400" />
          <p className="text-sm text-slate-300">動画を読み込めませんでした</p>
        </div>
      )}
      {state === "ready" && (
        <button
          type="button"
          onClick={togglePlay}
          aria-label="再生する"
          className="absolute inset-0 flex items-center justify-center bg-black/30"
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-sky-500/90 text-slate-950">
            <Play className="h-8 w-8 translate-x-0.5" />
          </span>
        </button>
      )}

      <div className="flex items-center gap-3 bg-slate-950/90 px-3 py-2">
        <button
          type="button"
          onClick={togglePlay}
          disabled={!canControl}
          aria-label={state === "playing" ? "一時停止" : "再生"}
          className="text-slate-200 hover:text-white disabled:opacity-40"
        >
          {state === "playing" ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
        </button>
        <span className="w-24 shrink-0 text-xs tabular-nums text-slate-400">
          {formatTime(position)} / {formatTime(duration)}
        </span>
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={1}
          value={Math.min(position, duration || 0)}
          onChange={(e) => seek(Number(e.target.value))}
          disabled={!canControl || !duration}
          aria-label="再生位置"
          className="h-1 flex-1 cursor-pointer accent-sky-500"
        />
        <button
          type="button"
          onClick={toggleMute}
          disabled={!canControl}
          aria-label={muted ? "音を出す" : "音を消す"}
          className="text-slate-200 hover:text-white disabled:opacity-40"
        >
          {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
        </button>
      </div>
    </div>
  );
}
