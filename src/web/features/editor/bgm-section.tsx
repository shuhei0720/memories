import { type ChangeEvent, useRef, useState } from "react";
import { checkUpload, MEDIA_RULES } from "../../../shared/media/media-rules";
import type { PageContent } from "../../../shared/page/page-content";
import { ConfirmButton } from "./confirm-button";
import { mediaSrc } from "../../lib/media-src";
import { audioContentType } from "./audio-type";
import { isStorageFull, STORAGE_FULL_MESSAGE, uploadMedia } from "./editor-api";

type Props = {
  content: PageContent;
  update: (change: (content: PageContent) => PageContent) => void;
  /** 音楽を送りはじめるとき true、送り終えたとき false で呼ぶ。 */
  onUploading: (active: boolean) => void;
};

const MAX_MB = Math.floor(MEDIA_RULES.audio.maxBytes / (1024 * 1024));

/** BGM。1曲だけ設定でき、最初のタップから最後まで繰り返し流れる。 */
export function BgmSection({ content, update, onUploading }: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const contentType = audioContentType(file);
    const check = checkUpload({ kind: "audio", contentType, size: file.size });
    if (!check.ok) {
      setMessage(
        check.reason === "too_large"
          ? `ファイルが大きすぎます（${MAX_MB}MBまで）。`
          : "この形式は使えません。MP3・M4A・AAC・WAV のファイルを選んでください。",
      );
      return;
    }

    setBusy(true);
    setMessage(null);
    onUploading(true);
    try {
      const media = await uploadMedia("audio", file.slice(0, file.size, check.contentType), 0, 0);
      // 前の曲は、この変更の保存が済んだあとで自動的に削除される
      update((current) => ({ ...current, bgmMediaId: media.id }));
    } catch (cause) {
      setMessage(isStorageFull(cause) ? STORAGE_FULL_MESSAGE : "アップロードに失敗しました。通信環境を確認して、もう一度お試しください。");
    } finally {
      setBusy(false);
      onUploading(false);
    }
  };

  return (
    <section className="card" aria-labelledby="section-bgm">
      <h2 id="section-bgm" className="card__title">
        <span className="card__step">3</span>音楽
      </h2>
      <p className="card__lead">
        最初のタップで流れはじめ、最後まで繰り返します。なくてもかまいません（MP3・M4A・AAC・WAV、{MAX_MB}MBまで）。
      </p>

      {content.bgmMediaId && (
        <div className="bgm" data-testid="bgm-current">
          <audio controls preload="none" src={mediaSrc(content.bgmMediaId)} />
          <ConfirmButton label="音楽をはずす" confirmLabel="はずす" onConfirm={() => update((current) => ({ ...current, bgmMediaId: null }))} />
        </div>
      )}

      <input
        ref={inputRef}
        className="visually-hidden"
        type="file"
        accept="audio/*,.mp3,.m4a,.aac,.wav"
        aria-label="音楽を選ぶ"
        data-testid="bgm-input"
        onChange={(event) => void choose(event)}
      />
      <button type="button" className="button button--primary" disabled={busy} onClick={() => inputRef.current?.click()}>
        {busy ? "アップロードしています…" : content.bgmMediaId ? "別の曲に替える" : "音楽を選ぶ"}
      </button>
      {message && (
        <p className="note note--warn" role="alert">
          {message}
        </p>
      )}
      <p className="note">
        相手のスマホが消音モードだと鳴らないことがあります。当日は音量も確認しておくと安心です。
      </p>
    </section>
  );
}
