import type { CSSProperties } from "react";
import type { Scene } from "../../../shared/page/scenes";
import { columnChars, verticalFit, type VerticalRule } from "./vertical-fit";

type Props = {
  opening: Extract<Scene, { kind: "opening" }> | null;
  hasBgm: boolean;
  /** 進む先がなければ null（開始ボタンを出さない）。 */
  onStart: (() => void) | null;
};

/**
 * 宛名を縦書きにする長さの決まり（1列の字数と列数）。これを超える宛名は横書きにする。
 * 字数は、宛名のあとに付ける「へ」を含めて数える（「へ」だけが次の列に残らないように）。
 */
const NAME_RULE: VerticalRule = { large: 7, medium: 11, maxColumns: 2 };

/**
 * 最初の画面。封筒の表のように、宛名を縦書きで大きく置く。
 * 開始のタップが、BGMを流すための「利用者の操作」を兼ねる。
 */
export function OpeningScene({ opening, hasBgm, onStart }: Props) {
  const name = opening?.recipientName ?? "";
  const address = `${name}へ`;
  const fit = verticalFit(address, NAME_RULE);
  const column = { "--chars": columnChars(address, fit === "medium" ? NAME_RULE.medium : NAME_RULE.large) } as CSSProperties;

  return (
    <div className="sheet opening">
      <div className="opening__address">
        {name && (
          <h1 className="opening__name" data-fit={fit} style={column}>
            {name}
            <span>へ</span>
          </h1>
        )}
      </div>
      <div className="opening__body">
        {opening?.title && <h2 className="opening__title">{opening.title}</h2>}
        {opening?.subtitle && <p className="opening__subtitle">{opening.subtitle}</p>}
        <div className="opening__foot">
          <p className="opening__from">
            {opening?.senderName && (
              <>
                {opening.senderName}
                <span>より</span>
              </>
            )}
          </p>
          {onStart && (
            <button type="button" className="ink-button opening__start" onClick={onStart}>
              はじめる
            </button>
          )}
        </div>
        {onStart && hasBgm && <p className="opening__sound">はじめると、音楽が流れます</p>}
      </div>
    </div>
  );
}
