import { useCallback, useEffect, useRef, useState } from "react";
import { mediaUrl } from "../../../shared/media/media-api";

export type Bgm = {
  /** BGMが設定されていて、読み込みに失敗していない。 */
  available: boolean;
  playing: boolean;
  muted: boolean;
  /** 再生を始める。ブラウザの制約のため、必ずタップなどの操作の中から呼ぶ。 */
  start: () => void;
  toggleMuted: () => void;
};

/**
 * BGMの再生を受け持つ。読み込みや再生に失敗しても、ページの進行は止めない。
 * 画面が隠れたら止め、戻ったら続きから流す。
 */
export function useBgm(mediaId: string | null): Bgm {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const wantedRef = useRef(false);
  const [available, setAvailable] = useState(mediaId !== null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    if (mediaId === null) return;
    const audio = new Audio(mediaUrl(mediaId));
    audio.loop = true;
    audio.preload = "auto";
    audioRef.current = audio;

    const onPlaying = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onError = () => setAvailable(false);
    const onVisibility = () => {
      if (document.hidden) audio.pause();
      else if (wantedRef.current) void audio.play().catch(() => undefined);
    };
    audio.addEventListener("playing", onPlaying);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("error", onError);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("error", onError);
      document.removeEventListener("visibilitychange", onVisibility);
      audio.pause();
      audio.removeAttribute("src");
      audioRef.current = null;
    };
  }, [mediaId]);

  const start = useCallback(() => {
    wantedRef.current = true;
    // 再生が拒否されても（消音モードや読み込み失敗）、進行は続ける
    void audioRef.current?.play().catch(() => undefined);
  }, []);

  const toggleMuted = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = !audio.muted;
    setMuted(audio.muted);
  }, []);

  return { available, playing, muted, start, toggleMuted };
}
