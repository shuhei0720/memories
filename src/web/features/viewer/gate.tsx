import { type FormEvent, useState } from "react";
import { PAGE_LIMITS } from "../../../shared/page/page-content";
import { normalizePassphrase } from "../../../shared/page/passphrase";
import { ApiError } from "../../lib/api/http";
import { unlockView } from "./viewer-api";

type Props = { slug: string; hint: string; onUnlocked: () => void };

function messageFor(cause: unknown): string {
  if (cause instanceof ApiError && cause.code === "wrong_passphrase") {
    const remaining = cause.detail.remainingAttempts;
    return remaining === undefined ? "合言葉がちがうようです。" : `合言葉がちがうようです（あと${remaining}回）。`;
  }
  if (cause instanceof ApiError && cause.code === "too_many_attempts") {
    const seconds = cause.detail.retryAfterSec ?? 60;
    const wait = seconds < 60 ? `${Math.max(1, Math.ceil(seconds))}秒後` : `約${Math.ceil(seconds / 60)}分後`;
    return `少し時間をおいて、もう一度ためしてください（${wait}）。`;
  }
  if (cause instanceof ApiError && cause.status === 404) return "このページは見つかりませんでした。";
  return "うまく確認できませんでした。通信環境を確認して、もう一度お試しください。";
}

/** 合言葉の入力画面。通るまで、ページの内容に関するものは何も表示しない。 */
export function Gate({ slug, hint, onUnlocked }: Props) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (normalizePassphrase(value) === "") {
      setError("合言葉を入力してください。");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await unlockView(slug, value);
      onUnlocked();
    } catch (cause) {
      setError(messageFor(cause));
      setBusy(false);
    }
  };

  return (
    <form className="sheet gate" onSubmit={submit}>
      {/* 封をした封筒の裏。ふたの折り目と、封じ目の「〆」 */}
      <div className="gate__flap" aria-hidden="true">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <polyline points="0,0 50,100 100,0" />
        </svg>
        <span className="gate__seal">〆</span>
      </div>
      <div className="gate__form">
        <label className="gate__label" htmlFor="gate-passphrase">
          ふたりの合言葉
        </label>
        {hint && <p className="gate__hint">ヒント：{hint}</p>}
        <input
          id="gate-passphrase"
          className="gate__input"
          type="text"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          maxLength={PAGE_LIMITS.passphrase * 2}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
        />
        {error && (
          <p className="gate__error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="ink-button" disabled={busy}>
          {busy ? "確認しています…" : "ひらく"}
        </button>
      </div>
    </form>
  );
}
