import { useEffect } from "react";

const NIGHT_CLASS = "night";

/**
 * 閲覧ページを表示している間、ページの外側（画面を引っ張ったときに見える余白や、ブラウザの上部の帯）も夜の色にする。
 */
export function useNightChrome(): void {
  useEffect(() => {
    const root = document.documentElement;
    const theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const previous = theme?.content;
    root.classList.add(NIGHT_CLASS);
    if (theme) theme.content = getComputedStyle(root).getPropertyValue("--night-900").trim();
    return () => {
      root.classList.remove(NIGHT_CLASS);
      if (theme && previous !== undefined) theme.content = previous;
    };
  }, []);
}
