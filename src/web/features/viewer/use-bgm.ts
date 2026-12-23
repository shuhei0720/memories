import { useCallback, useEffect, useRef, useState } from "react";
import { mediaUrl } from "../../../shared/media/media-api";

export type Bgm = {
  /** BGMが設定されている。 */
  available: boolean;
  playing: boolean;
  muted: boolean;
  /** 再生を始める。ブラウザの制約のため、必ずタップなどの操作の中から呼ぶ。 */
  start: () => void;
  toggleMuted: () => void;
};

/**
 * BGMの再生を受け持つ。読み込みや再生に失敗しても、ページの進行は止めない。
 * 画面が隠れたら止め、戻ったら続きから流す。一度の失敗や中断（着信など）で鳴らないままにせず、次の操作で流し直す。
 */
export function useBgm(mediaId: string | null): Bgm {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const wantedRef = useRef(false);
  const available = mediaId !== null;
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
    const onVisibility = () => {
      if (document.hidden) audio.pause();
      else if (wantedRef.current) void audio.play().catch(() => undefined);
    };
    audio.addEventListener("playing", onPlaying);
    audio.addEventListener("pause", onPause);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("pause", onPause);
      document.removeEventListener("visibilitychange", onVisibility);
      audio.pause();
      audio.removeAttribute("src");
      audioRef.current = null;
    };
  }, [mediaId]);

  /** 流す。読み込みに失敗していたら取り直してから流す。操作（タップ）の中から呼ぶこと。 */
  const play = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.error !== null) audio.load();
    // 再生が拒否されても（消音モードや読み込み失敗）、進行は続ける
    void audio.play().catch(() => undefined);
  }, []);

  const start = useCallback(() => {
    wantedRef.current = true;
    play();
  }, [play]);

  const toggleMuted = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = !audio.muted;
    setMuted(audio.muted);
    // 音を出す操作のときに止まっていたら（着信などの中断のあと）、流し直す
    if (!audio.muted && audio.paused && wantedRef.current) play();
  }, [play]);

  return { available, playing, muted, start, toggleMuted };
}
