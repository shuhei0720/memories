import { useEffect, useRef } from "react";

/**
 * 渡した画像を先に取り寄せておく（ブラウザのキャッシュに載せる）。表示はしない。
 * 取り寄せ中の画像は、一覧から外れても最後まで受け取る（途中でやめると無駄になるため）。
 */
export function usePrefetchImages(urls: readonly string[]): void {
  const started = useRef(new Map<string, HTMLImageElement>());
  const key = urls.join("\n");

  useEffect(() => {
    const wanted = key === "" ? [] : key.split("\n");
    for (const url of wanted) {
      if (started.current.has(url)) continue;
      const image = new Image();
      image.decoding = "async";
      // 失敗したものは控えから外し、次に必要になったときに取り直す
      image.onerror = () => started.current.delete(url);
      image.src = url;
      started.current.set(url, image);
    }
    // 取り寄せ済みの控えが増えつづけないよう、いま要るもの以外で受け取り終えたものは手放す
    for (const [url, image] of started.current) {
      if (!wanted.includes(url) && image.complete) started.current.delete(url);
    }
  }, [key]);
}
