import { useState } from "react";
import { copyText } from "../../lib/copy-text";
import { withSpace } from "../../lib/space";

/** メンバーの編集画面に出す、この編集画面のURL（次に開くときの入口）。 */
export function EditorAddress() {
  const [message, setMessage] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const url = `${location.origin}${withSpace("/")}`;

  const copy = async () => {
    const copied = await copyText(url);
    setMessage(copied ? { tone: "ok", text: "URLをコピーしました。" } : { tone: "warn", text: "コピーできませんでした。URLを長押ししてコピーしてください。" });
  };

  return (
    <section className="card" aria-labelledby="section-address">
      <h2 id="section-address" className="card__title">
        この編集画面のURL
      </h2>
      <p className="card__lead">
        次に編集するときは、このURLを開いて、決めたパスワードでログインします。ブックマークするか、ホーム画面に追加しておいてください。
      </p>
      <p className="url" data-testid="editor-url">
        {url}
      </p>
      <div className="button-row">
        <button type="button" className="button button--quiet" onClick={() => void copy()}>
          URLをコピー
        </button>
      </div>
      {message && (
        <p className={message.tone === "ok" ? "note note--ok" : "note note--warn"} role="status">
          {message.text}
        </p>
      )}
    </section>
  );
}
