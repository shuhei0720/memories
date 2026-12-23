import type { Scene } from "../../../shared/page/scenes";

type Props = {
  opening: Extract<Scene, { kind: "opening" }> | null;
  hasBgm: boolean;
  /** 進む先がなければ null（開始ボタンを出さない）。 */
  onStart: (() => void) | null;
};

/** 最初の画面。開始のタップが、BGMを流すための「利用者の操作」を兼ねる。 */
export function OpeningScene({ opening, hasBgm, onStart }: Props) {
  return (
    <div className="opening">
      {opening?.recipientName && (
        <>
          <p className="opening__dear">Dear</p>
          <h1 className="opening__name">
            {opening.recipientName}
            <span>へ</span>
          </h1>
        </>
      )}
      <div className="ornament" aria-hidden="true" />
      {opening?.title && <h2 className="opening__title">{opening.title}</h2>}
      {opening?.subtitle && <p className="opening__subtitle">{opening.subtitle}</p>}
      {onStart && (
        <button type="button" className="pill-button opening__start" onClick={onStart}>
          タップしてはじめる
        </button>
      )}
      {onStart && hasBgm && <p className="opening__sound">♪ 音楽が流れます</p>}
      {opening?.senderName && <p className="opening__from">from {opening.senderName}</p>}
    </div>
  );
}
