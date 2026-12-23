import { useCallback, useEffect, useRef, useState } from "react";
import { mediaUrl } from "../../../shared/media/media-api";

export type Bgm = {
  /** BGMが設定されている。 */
  available: boolean;
  playing: boolean;
  muted: boolean;
  /** 再生を始める。ブラウザの制約のため、必ずタップなどの操作の中から呼ぶ。 */
  start: () => void;
  /** 流したいのに止まっていたら流し直す。操作（タップ）の中から呼ぶ。 */
  resume: () => void;
  toggleMuted: () => void;
};

/**
 * 止まっているかどうか。読み込みに失敗したときは paused が false のまま残るので、error も見る
 * （play() のあとの失敗では、仕様どおり paused は変わらない）。
 */
function isStopped(audio: HTMLAudioElement): boolean {
  return audio.paused || audio.error !== null;
}

/** 流す。読み込みに失敗していたら取り直してから流す。再生が拒否されても（消音モードなど）、進行は続ける。 */
function playFrom(audio: HTMLAudioElement): void {
  if (audio.error !== null) audio.load();
  void audio.play().catch(() => undefined);
}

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
      else if (wantedRef.current) playFrom(audio);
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

  const start = useCallback(() => {
    wantedRef.current = true;
    if (audioRef.current) playFrom(audioRef.current);
  }, []);

  const resume = useCallback(() => {
    const audio = audioRef.current;
    if (audio && wantedRef.current && isStopped(audio) && !audio.muted) playFrom(audio);
  }, []);

  const toggleMuted = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    // 流したいのに止まっているとき（読み込みの失敗・着信などの中断のあと）は、消音にせず流し直す
    if (wantedRef.current && isStopped(audio) && !audio.muted) {
      playFrom(audio);
      return;
    }
    audio.muted = !audio.muted;
    setMuted(audio.muted);
    if (!audio.muted && isStopped(audio) && wantedRef.current) playFrom(audio);
  }, []);

  return { available, playing, muted, start, resume, toggleMuted };
}
