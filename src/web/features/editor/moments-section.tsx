import { type ChangeEvent, useRef, useState } from "react";
import { checkUpload } from "../../../shared/media/media-rules";
import { PAGE_LIMITS, type Moment, type PageContent } from "../../../shared/page/page-content";
import { ConfirmButton } from "./confirm-button";
import { mediaSrc } from "../../lib/media-src";
import { randomId } from "../../lib/random-id";
import { isStorageFull, STORAGE_FULL_MESSAGE, uploadMedia } from "./editor-api";
import { TextArea, TextField } from "./field";
import { prepareImage } from "./prepare-image";

type Props = {
  content: PageContent;
  update: (change: (content: PageContent) => PageContent) => void;
  /** 写真を送りはじめるとき true、送り終えたとき false で呼ぶ。 */
  onUploading: (active: boolean) => void;
};

type Progress = { done: number; total: number };

function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (to < 0 || to >= items.length) return items;
  const next = [...items];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) return items;
  next.splice(to, 0, moved);
  return next;
}

/** 写真（ムービー）。選んだ写真は1枚ずつ縮小してから送り、届いた順に並びへ足す。 */
export function MomentsSection({ content, update, onUploading }: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const { moments } = content;
  const room = PAGE_LIMITS.moments - moments.length;

  const setMoment = (id: string, change: Partial<Moment>) =>
    update((current) => ({
      ...current,
      moments: current.moments.map((moment) => (moment.id === id ? { ...moment, ...change } : moment)),
    }));

  const addFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(event.target.files ?? []);
    // 同じ写真をもう一度選べるように、選択を空に戻す
    event.target.value = "";
    if (chosen.length === 0) return;

    const files = chosen.slice(0, room);
    let failed = 0;
    let full = false;
    setMessage(null);
    setProgress({ done: 0, total: files.length });
    onUploading(true);

    // メモリを使いすぎないよう、1枚ずつ順に処理する
    for (const [position, file] of files.entries()) {
      try {
        const image = await prepareImage(file);
        const check = checkUpload({ kind: "image", contentType: image.blob.type, size: image.blob.size });
        if (!check.ok) throw new Error(check.reason);
        const media = await uploadMedia("image", image.blob, image.width, image.height);
        const moment: Moment = { id: randomId(), mediaId: media.id, width: media.width, height: media.height, label: "", caption: "" };
        update((current) =>
          current.moments.length >= PAGE_LIMITS.moments ? current : { ...current, moments: [...current.moments, moment] },
        );
      } catch (cause) {
        if (isStorageFull(cause)) {
          // 保存できる上限に達した。残りを送っても同じなので、ここでやめる
          full = true;
          break;
        }
        failed += 1;
      }
      setProgress({ done: position + 1, total: files.length });
    }

    setProgress(null);
    onUploading(false);
    const notes: string[] = [];
    if (full) notes.push(STORAGE_FULL_MESSAGE);
    if (failed > 0) notes.push(`${failed}枚は追加できませんでした（読み込めない形式か、通信の失敗です）。`);
    if (chosen.length > files.length) notes.push(`写真は${PAGE_LIMITS.moments}枚までです。入りきらない分は追加していません。`);
    setMessage(notes.length > 0 ? notes.join(" ") : null);
  };

  return (
    <section className="card" aria-labelledby="section-moments">
      <h2 id="section-moments" className="card__title">
        <span className="card__step">2</span>写真
      </h2>
      <p className="card__lead">
        上から順に、1枚ずつゆっくり映します。日付や場所と一言を添えられます（{moments.length}/{PAGE_LIMITS.moments}枚）。
        一言は3行くらいまでがおすすめです。長いと字が小さくなり、画面に収まらないぶんは「…」で省かれます。
      </p>

      <ol className="moment-list">
        {moments.map((moment, position) => (
          <li key={moment.id} className="moment-item" data-testid="moment-item">
            <div className="moment-item__media">
              <img src={mediaSrc(moment.mediaId)} alt={`${position + 1}枚目の写真`} loading="lazy" decoding="async" />
              <span className="moment-item__number">{position + 1}</span>
            </div>
            <div className="moment-item__fields">
              <TextField
                label="日付や場所"
                value={moment.label}
                maxLength={PAGE_LIMITS.momentLabel}
                placeholder="例：2024.04 はじめての旅行"
                onChange={(label) => setMoment(moment.id, { label })}
              />
              <TextArea
                label="一言"
                value={moment.caption}
                maxLength={PAGE_LIMITS.momentCaption}
                rows={2}
                onChange={(caption) => setMoment(moment.id, { caption })}
              />
              <div className="moment-item__actions">
                <button
                  type="button"
                  className="button button--quiet"
                  disabled={position === 0}
                  aria-label={`${position + 1}枚目を上へ`}
                  onClick={() => update((current) => ({ ...current, moments: moveItem(current.moments, position, position - 1) }))}
                >
                  ↑ 上へ
                </button>
                <button
                  type="button"
                  className="button button--quiet"
                  disabled={position === moments.length - 1}
                  aria-label={`${position + 1}枚目を下へ`}
                  onClick={() => update((current) => ({ ...current, moments: moveItem(current.moments, position, position + 1) }))}
                >
                  ↓ 下へ
                </button>
                <ConfirmButton
                  label="削除"
                  confirmLabel="削除する"
                  onConfirm={() =>
                    update((current) => ({ ...current, moments: current.moments.filter((item) => item.id !== moment.id) }))
                  }
                />
              </div>
            </div>
          </li>
        ))}
      </ol>

      <input
        ref={inputRef}
        className="visually-hidden"
        type="file"
        accept="image/*"
        multiple
        aria-label="写真を選ぶ"
        data-testid="photo-input"
        onChange={(event) => void addFiles(event)}
      />
      <button
        type="button"
        className="button button--primary"
        disabled={progress !== null || room <= 0}
        onClick={() => inputRef.current?.click()}
      >
        {progress ? `追加しています… ${progress.done}/${progress.total}` : "写真を追加"}
      </button>
      {message && (
        <p className="note note--warn" role="alert">
          {message}
        </p>
      )}
    </section>
  );
}
