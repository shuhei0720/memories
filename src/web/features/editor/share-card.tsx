import { useEffect, useState } from "react";
import { TextField } from "./field";
import { renderShareCard } from "./share-card-image";

type Props = {
  url: string;
  recipient: string;
  sender: string;
  passphraseSet: boolean;
  /** ほかの操作（公開の切り替え・URLの作り直しなど）の途中は、作ることも保存することも止める。 */
  disabled: boolean;
  /** 公開まわりの操作が失敗した回数。増えたら、前のカードは出したままにしない（URLがいまも使えるか分からないため）。 */
  doubts: number;
  /** 相手に渡すURLを、サーバーに確かめて返す。非公開になっていたら null。 */
  confirmUrl: () => Promise<string | null>;
};

const NOTE_MAX = 30;
const DEFAULT_NOTE = "カメラで読み取ってください";
const FILE_NAME = "card.png";
const MAKE_FAILED =
  "カードを作れませんでした。通信環境を確認して、もう一度お試しください。何度やっても作れないときは、画面を開き直してください。";
const SHARE_NOT_OPENED = "共有の画面を開けませんでした。もう一度押しても開かないときは、カードの画像を長押しして保存してください。";
const SAVED_AS_FILE = "共有の画面を開けなかったので、ファイルとして保存しました。写真に入れるには、カードの画像を長押ししてください。";

/** 作ったカード。key は、作ったときの内容（URL・宛名・差出人・一言）と、そのときまでに公開まわりの操作が失敗した回数。 */
type Card = { key: string; file: File; src: string };

/**
 * 相手に渡すカード。URLとQRコードを載せた画像を作り、保存・共有できるようにする。
 * 画像はブラウザの中だけで作る。作る前に、URLがいまも使えるかをサーバーに確かめる（印刷して渡したあとでは直せないため）。
 * 内容（URLなど）が変わったら、前のカードは出したままにしない。
 */
export function ShareCard({ url, recipient, sender, passphraseSet, disabled, doubts, confirmUrl }: Props) {
  const [note, setNote] = useState(DEFAULT_NOTE);
  const [card, setCard] = useState<Card | null>(null);
  const [making, setMaking] = useState(false);
  const [notice, setNotice] = useState<{ key: string; text: string } | null>(null);
  const keyOf = (target: string) => JSON.stringify([doubts, target, recipient, sender, note]);
  const key = keyOf(url);
  const current = card?.key === key ? card : null;

  // 作り直したとき・画面を離れたときに、前の画像を片づける
  useEffect(() => {
    if (!card) return;
    return () => URL.revokeObjectURL(card.src);
  }, [card]);

  const make = async () => {
    setMaking(true);
    setNotice(null);
    // 確かめ直しているあいだと、作れなかったときに、前のカード（URLがいまも使えるか確かめられていない）を残さない
    setCard(null);
    let target = url;
    try {
      const confirmed = await confirmUrl();
      // 非公開になっていたら、作らない（画面の状態が更新されて、この欄ごと閉じる）
      if (confirmed === null) return;
      target = confirmed;
      const blob = await renderShareCard({ url: target, recipient, sender, note });
      const file = new File([blob], FILE_NAME, { type: "image/png" });
      setCard({ key: keyOf(target), file, src: URL.createObjectURL(file) });
    } catch {
      setNotice({ key: keyOf(target), text: MAKE_FAILED });
    } finally {
      setMaking(false);
    }
  };

  const save = async () => {
    if (!current) return;
    setNotice(null);
    // スマホでは共有の画面を開く（写真への保存・プリント・送信を選べる）。渡すのは画像だけ。使えない端末では、ファイルとして保存する
    const data = { files: [current.file] };
    if (typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare(data)) {
      try {
        await navigator.share(data);
        return;
      } catch (error) {
        // 共有をやめたときは、何もしない
        if (error instanceof DOMException && error.name === "AbortError") return;
        // 前の共有の画面がまだ開いている扱いのとき（つづけて押した）は、保存はせず、長押しでも保存できることを案内する
        if (error instanceof DOMException && error.name === "InvalidStateError") {
          setNotice({ key, text: SHARE_NOT_OPENED });
          return;
        }
        // 共有できなかったときは、ファイルとして保存し、写真に入れる方法を案内する
        setNotice({ key, text: SAVED_AS_FILE });
      }
    }
    const link = document.createElement("a");
    link.href = current.src;
    link.download = FILE_NAME;
    link.click();
  };

  return (
    <div className="subsection">
      <h3 className="subsection__title">相手に渡すカード</h3>
      <p className="card__lead">
        URLとQRコードを載せたカードの画像を作ります。写真として印刷して手渡したり、画像のまま送ったりできます。
      </p>
      {passphraseSet ? (
        <p className="note">合言葉はカードに載りません。カードとは別に伝えてください。</p>
      ) : (
        <p className="note note--warn">合言葉がないので、このカードを手にした人は誰でも開けます。</p>
      )}
      <TextField
        label="カードに添える一言"
        value={note}
        maxLength={NOTE_MAX}
        hint="合言葉は書かないでください。この欄は保存されません（画面を開き直すと、元の文に戻ります）。"
        onChange={setNote}
      />
      <div className="button-row">
        <button type="button" className="button button--primary" disabled={disabled || making} onClick={() => void make()}>
          カードを作る
        </button>
      </div>
      {making && (
        <p className="note" role="status">
          カードを作っています…
        </p>
      )}
      {notice?.key === key && (
        <p className="note note--warn" role="status" data-testid="card-notice">
          {notice.text}
        </p>
      )}
      {current && (
        <div className="share-card">
          <img className="share-card__image" src={current.src} alt="相手に渡すカード" />
          <button type="button" className="button button--quiet" disabled={disabled} onClick={() => void save()}>
            カードを保存する
          </button>
          <p className="note">
            画像を長押ししても保存できます。印刷するときは、写真のL判（89×127mm）を選ぶと、ちょうどの大きさになります。
          </p>
          <p className="note">渡す前に、別のスマホのカメラで読み取って、開けることを確かめてください。</p>
        </div>
      )}
    </div>
  );
}
