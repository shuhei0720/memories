import { type FormEvent, useState } from "react";
import type { EditorPage } from "../../../shared/page/page-api";
import { PAGE_LIMITS, type PageContent } from "../../../shared/page/page-content";
import { normalizePassphrase } from "../../../shared/page/passphrase";
import { buildScenes, type Scene } from "../../../shared/page/scenes";
import { ConfirmButton } from "./confirm-button";
import { copyText } from "../../lib/copy-text";
import { withSpace } from "../../lib/space";
import { getPage, regenerateSlug, setPublished, updateAccess } from "./editor-api";
import { TextField } from "./field";
import { QrCode } from "./qr-code";
import { ShareCard } from "./share-card";

/** 公開まわりの状態（内容そのものは含まない）。 */
export type Access = Pick<EditorPage, "slug" | "published" | "passphraseSet" | "passphraseHint">;

/** 編集用のページの情報から、公開まわりの状態を取り出す。 */
export function accessOf(page: EditorPage): Access {
  return { slug: page.slug, published: page.published, passphraseSet: page.passphraseSet, passphraseHint: page.passphraseHint };
}

/** 公開まわりの状態のうち、相手から見た開き方（URL・公開・合言葉の有無）が同じか。 */
const sameReach = (a: Access, b: Access) => a.slug === b.slug && a.published === b.published && a.passphraseSet === b.passphraseSet;

type Props = {
  access: Access;
  content: PageContent;
  onChange: (access: Access) => void;
};

const SCENE_NAMES: Record<Scene["kind"], string> = {
  opening: "はじまり",
  moments: "写真",
  letter: "手紙",
  question: "問いかけ",
  finale: "結び",
};

const FAILED = "うまくいきませんでした。通信環境を確認して、もう一度お試しください。";
const RESYNCED = "通信が途切れました。いまの実際の状態を表示しています。URLと公開の状態を確かめてください。";
const CHANGED_ELSEWHERE = "ほかの端末での変更を反映しました。いまの状態を表示しています。";
const OLD_CARD_VOID = "前のURLのカードは使えません。";
const UNVERIFIED = "操作が反映されたか確かめられません。通信が戻ってから、画面を開き直して、URLと公開の状態を確かめてください。";

/** 相手に渡すURL。メンバーのスペースでは /m/<ID>/s/… になる。 */
const shareUrl = (slug: string) => `${location.origin}${withSpace(`/s/${slug}`)}`;

/** 公開の設定。合言葉・公開の切り替え・URLとQRコード・相手に渡すカード。 */
export function PublishSection({ access, content, onChange }: Props) {
  const [passphrase, setPassphrase] = useState("");
  const [hint, setHint] = useState(access.passphraseHint);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  /** 公開まわりの操作が失敗した回数。増えたら、作ってあるカードは出したままにしない（URLがいまも使えるか分からないため）。 */
  const [doubts, setDoubts] = useState(0);

  const url = shareUrl(access.slug);
  const scenes = buildScenes(content);
  const flow = scenes.map((scene) => (scene.kind === "moments" ? `写真（${scene.moments.length}枚）` : SCENE_NAMES[scene.kind]));

  const perform = async (action: () => Promise<Access>, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      onChange(await action());
      setMessage({ tone: "ok", text: done });
    } catch {
      setMessage({ tone: "warn", text: FAILED });
      // 応答だけが届かなかった（サーバーでは済んでいる）のかもしれない。作ってあるカードは、作り直すまで出さない（作るときに確かめ直す）
      setDoubts((count) => count + 1);
      // 画面のURLやQRコードが古いまま残らないよう、実際の状態を取り直す
      try {
        const actual = accessOf(await getPage());
        onChange(actual);
        // 自分の操作が届いていたのか、ほかの端末の変更なのかは区別できないので、言い切らずに確かめてもらう
        if (!sameReach(actual, access)) setMessage({ tone: "warn", text: RESYNCED });
      } catch {
        // 取り直せなければ、画面のURLが古いかもしれないことを知らせる
        setMessage({ tone: "warn", text: UNVERIFIED });
      }
    } finally {
      setBusy(false);
    }
  };

  /**
   * 相手に渡すURLを、サーバーに確かめて返す（非公開なら null）。画面の状態も、確かめた結果に合わせる。
   * ほかの端末でURLを作り直した・非公開に戻したあとに、古いURLのカードを作ってしまわないため。
   * 確かめているあいだは、ほかの操作を止める（遅れて届いた古い状態で、作り直したあとの画面を巻き戻さないように）。
   */
  const confirmUrl = async (): Promise<string | null> => {
    setBusy(true);
    try {
      const actual = accessOf(await getPage());
      onChange(actual);
      if (!sameReach(actual, access)) {
        setMessage({ tone: "warn", text: actual.slug === access.slug ? CHANGED_ELSEWHERE : CHANGED_ELSEWHERE + OLD_CARD_VOID });
      }
      return actual.published ? shareUrl(actual.slug) : null;
    } finally {
      setBusy(false);
    }
  };

  const saveAccess = (event: FormEvent) => {
    event.preventDefault();
    const typed = passphrase.length > 0;
    if (typed && normalizePassphrase(passphrase) === "") {
      setMessage({ tone: "warn", text: "空白だけの合言葉は使えません。" });
      return;
    }
    if (!typed && !access.passphraseSet && hint === access.passphraseHint) {
      setMessage({ tone: "warn", text: "合言葉を入力してください。" });
      return;
    }
    void perform(
      async () => {
        // 合言葉の欄が空なら、合言葉は今のままにしてヒントだけ更新する
        const result = await updateAccess(typed ? { passphrase, hint } : { hint });
        setPassphrase("");
        return { ...access, ...result };
      },
      typed ? "合言葉を保存しました。これまでに開いた端末でも、もう一度入力が必要になります。" : "ヒントを保存しました。",
    );
  };

  const clearAccess = () =>
    void perform(async () => {
      const result = await updateAccess({ passphrase: null, hint: "" });
      setHint("");
      setPassphrase("");
      return { ...access, ...result };
    }, "合言葉をなくしました。");

  const togglePublished = (published: boolean) =>
    void perform(
      async () => ({ ...access, ...(await setPublished(published)) }),
      published ? "公開しました。下のURLを相手に渡せます。" : "非公開に戻しました。",
    );

  const renewSlug = () =>
    void perform(async () => ({ ...access, ...(await regenerateSlug()) }), "URLを作り直しました。前のURLとQRコード、前に保存・印刷したカードは使えません。");

  const copy = async () => {
    const copied = await copyText(url);
    setMessage(copied ? { tone: "ok", text: "URLをコピーしました。" } : { tone: "warn", text: "コピーできませんでした。URLを長押ししてコピーしてください。" });
  };

  return (
    <section className="card" aria-labelledby="section-publish">
      <h2 id="section-publish" className="card__title">
        <span className="card__step">7</span>公開
      </h2>

      <div className="status-row">
        <span className="chip" data-tone={access.published ? "ok" : "muted"} data-testid="publish-state">
          {access.published ? "公開中" : "非公開"}
        </span>
        <span className="chip" data-tone={access.passphraseSet ? "ok" : "warn"} data-testid="passphrase-state">
          {access.passphraseSet ? "合言葉あり" : "合言葉なし"}
        </span>
      </div>

      <p className="note" data-testid="flow">
        {flow.length > 0 ? `表示の流れ：${flow.join(" → ")}` : "まだ表示するものがありません。上の欄を入力してください。"}
      </p>

      <form className="subsection" onSubmit={saveAccess}>
        <h3 className="subsection__title">合言葉</h3>
        <p className="card__lead">
          URLを開いた人に、まず合言葉をたずねます。ふたりだけが知っている言葉にしてください。
          全角と半角、大文字と小文字、空白のちがいは区別しません。
        </p>
        <TextField
          label={access.passphraseSet ? "新しい合言葉（変えるときだけ入力）" : "合言葉"}
          value={passphrase}
          maxLength={PAGE_LIMITS.passphrase}
          onChange={setPassphrase}
          hint={access.passphraseSet ? "保存した合言葉は表示できません。忘れたら設定し直してください。" : undefined}
        />
        <TextField
          label="ヒント（合言葉の画面に表示）"
          value={hint}
          maxLength={PAGE_LIMITS.passphraseHint}
          placeholder="例：はじめて会った場所"
          onChange={setHint}
        />
        <div className="button-row">
          <button type="submit" className="button button--primary" disabled={busy}>
            合言葉を保存
          </button>
          {access.passphraseSet && <ConfirmButton label="合言葉をなくす" confirmLabel="なくす" disabled={busy} onConfirm={clearAccess} />}
        </div>
        {!access.passphraseSet && (
          <p className="note note--warn">合言葉がないと、URLを知っている人なら誰でも開けます。</p>
        )}
      </form>

      <div className="subsection">
        <h3 className="subsection__title">公開の切り替え</h3>
        <p className="card__lead">非公開の間は、URLを開いても「見つかりません」と表示されます。</p>
        {access.published ? (
          <ConfirmButton label="非公開に戻す" confirmLabel="非公開にする" disabled={busy} onConfirm={() => togglePublished(false)} />
        ) : (
          <button type="button" className="button button--primary" disabled={busy} onClick={() => togglePublished(true)}>
            公開する
          </button>
        )}
      </div>

      <div className="subsection">
        <h3 className="subsection__title">相手に渡すURL</h3>
        <p className="url" data-testid="share-url">
          {url}
        </p>
        <div className="button-row">
          <button type="button" className="button button--quiet" onClick={() => void copy()}>
            URLをコピー
          </button>
          <ConfirmButton label="URLを作り直す" confirmLabel="作り直す" disabled={busy} onConfirm={renewSlug} />
        </div>
        {access.published ? (
          <div className="qr-box">
            <QrCode value={url} label="相手に渡すURLのQRコード" />
            <p className="note">相手のスマホのカメラで読み取ると開けます。</p>
          </div>
        ) : (
          <p className="note">公開すると、ここにQRコードが表示され、相手に渡すカードも作れます。</p>
        )}
      </div>

      {access.published && (
        <ShareCard
          url={url}
          recipient={content.recipientName}
          sender={content.senderName}
          passphraseSet={access.passphraseSet}
          disabled={busy}
          doubts={doubts}
          confirmUrl={confirmUrl}
        />
      )}

      {message && (
        <p className={message.tone === "ok" ? "note note--ok" : "note note--warn"} role="status" data-testid="publish-message">
          {message.text}
        </p>
      )}
    </section>
  );
}
