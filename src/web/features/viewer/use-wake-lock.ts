import { useCallback, useEffect, useRef } from "react";

/**
 * 見ているあいだ、画面が自動で暗くなったりロックされたりしないようにする
 * （写真や手紙は触らずに見ていられるので、そのままだと途中で画面が消えてしまう）。
 * 返す関数は、取り直しの合図。画面に触れたときに呼ぶ（操作の直後でないと認めない端末があるため）。
 * 対応していない端末や、省電力の設定で断られたときは何もしない（ページの進行は止めない）。
 */
export function useWakeLock(): () => void {
  const lock = useRef<WakeLockSentinel | null>(null);
  const asking = useRef(false);
  const mounted = useRef(false);

  const acquire = useCallback(() => {
    if (!("wakeLock" in navigator) || document.visibilityState !== "visible") return;
    if (asking.current || (lock.current !== null && !lock.current.released)) return;
    asking.current = true;
    navigator.wakeLock.request("screen").then(
      (granted) => {
        asking.current = false;
        if (mounted.current) lock.current = granted;
        else void granted.release().catch(() => undefined);
      },
      () => {
        asking.current = false;
      },
    );
  }, []);

  useEffect(() => {
    mounted.current = true;
    acquire();
    // 別のアプリから戻ってきたときは、端末が解除しているので取り直す
    document.addEventListener("visibilitychange", acquire);
    return () => {
      mounted.current = false;
      document.removeEventListener("visibilitychange", acquire);
      void lock.current?.release().catch(() => undefined);
      lock.current = null;
    };
  }, [acquire]);

  return acquire;
}
