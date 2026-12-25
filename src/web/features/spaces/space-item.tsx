import { type FormEvent, useId, useState } from "react";
import { spaceBase } from "../../../shared/spaces/space-path";
import type { InviteResponse, SpaceState, SpaceSummary } from "../../../shared/spaces/spaces-api";
import { ApiError } from "../../lib/api/http";
import { copyText } from "../../lib/copy-text";
import { formatDateTime } from "../../lib/format-date-time";
import { removeSpace, renewInvite } from "./spaces-api";

export type Outcome = { tone: "ok" | "warn"; text: string };

/** ログインが切れていたときの案内（通信の失敗とは分けて伝える）。 */
export const SIGNED_OUT_MESSAGE = "ログインが切れています。このページを読み込み直して、ログインし直してください。";

type Props = {
  space: SpaceSummary;
  /** 招待リンクを作り直した（新しい招待コードを受け取った）。 */
  onRenewed: (response: InviteResponse) => void;
  /** この人を削除した。 */
  onRemoved: (space: SpaceSummary) => void;
  /**
   * 操作の結果が分からない（応答が届かなかった・一覧が変わっていた）。一覧を読み込み直してほしい。
   * 作り直し・削除が済んでいるかもしれないので、この人に出していた招待リンクは、もう使えないかもしれない。
   */
  onUncertain: (space: SpaceSummary, outcome: Outcome) => void;
  /** 一覧は変わっていない。案内だけ出してほしい。 */
  onNotice: (outcome: Outcome) => void;
};

type Action = "renew" | "remove";

const STATE_LABELS: Record<SpaceState, string> = { invited: "招待中", active: "利用中", removing: "削除中" };
const STATE_TONES: Record<SpaceState, "ok" | "warn" | "muted"> = { invited: "muted", active: "ok", removing: "warn" };

/** この確認の欄のまま、やり直せる失敗（パスワードのまちがい・回数の上限）なら、その案内を返す。それ以外は null。 */
function credentialMessage(cause: unknown): string | null {
  if (!(cause instanceof ApiError)) return null;
  if (cause.code === "invalid_credentials") {
    const remaining = cause.detail.remainingAttempts;
    return remaining === undefined ? "パスワードがちがいます。" : `パスワードがちがいます（あと${remaining}回）。`;
  }
  if (cause.code === "too_many_attempts") {
    // 正しいパスワードでも、確認の回数として数える（短い時間に何人も続けて操作したときにも出る）
    const minutes = Math.max(1, Math.ceil((cause.detail.retryAfterSec ?? 60) / 60));
    return `短い時間に確認をくり返したため、しばらく操作できません（約${minutes}分後にお試しください）。`;
  }
  return null;
}

/** 確認の欄を閉じて、欄の外に出す案内。 */
function failureMessage(cause: unknown): string {
  if (cause instanceof ApiError && cause.code === "unauthorized") return SIGNED_OUT_MESSAGE;
  if (cause instanceof ApiError && cause.status === 404) return "一覧が変わっていました。いまの状態を表示しています。";
  return "うまくいきませんでした。通信環境を確認して、一覧の状態を確かめてください。";
}

/** 招待した人の1件。招待リンクの作り直しと削除は、確認と、管理者のパスワードの再入力を求める。 */
export function SpaceItem({ space, onRenewed, onRemoved, onUncertain, onNotice }: Props) {
  const passwordId = useId();
  const [action, setAction] = useState<Action | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = (next: Action) => {
    setAction(next);
    setPassword("");
    setError(null);
  };
  const cancel = () => {
    setAction(null);
    setPassword("");
    setError(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (action === null) return;
    setBusy(true);
    setError(null);
    try {
      if (action === "renew") {
        onRenewed(await renewInvite(space.id, password));
      } else {
        await removeSpace(space.id, password);
        onRemoved(space);
      }
      cancel();
    } catch (cause) {
      const retryable = credentialMessage(cause);
      if (retryable !== null) {
        setError(retryable);
      } else {
        cancel();
        const outcome: Outcome = { tone: "warn", text: failureMessage(cause) };
        // ログイン切れは、サーバーが何もしていないと分かっている。それ以外は、済んでいるかもしれない
        if (cause instanceof ApiError && cause.code === "unauthorized") onNotice(outcome);
        else onUncertain(space, outcome);
      }
    } finally {
      setBusy(false);
    }
  };

  const copyEditorUrl = async () => {
    const copied = await copyText(`${location.origin}${spaceBase(space.id)}`);
    onNotice(
      copied
        ? { tone: "ok", text: `「${space.label}」の編集画面のURLをコピーしました。` }
        : { tone: "warn", text: "コピーできませんでした。" },
    );
  };

  return (
    <li className="space-item" data-testid="space-item" data-state={space.state}>
      <div className="space-item__head">
        <span className="space-item__name">{space.label}</span>
        <span className="chip" data-tone={STATE_TONES[space.state]} data-testid="space-state">
          {STATE_LABELS[space.state]}
        </span>
        <time className="space-item__date" dateTime={space.createdAt}>
          {formatDateTime(space.createdAt)}
        </time>
      </div>

      {space.state === "removing" && (
        <p className="note note--warn">削除が途中で止まっています。もう一度「削除をやり直す」を押してください。</p>
      )}

      {action === null && (
        <div className="button-row">
          {space.state === "active" && (
            <button type="button" className="button button--quiet" onClick={() => void copyEditorUrl()}>
              編集画面のURLをコピー
            </button>
          )}
          {space.state !== "removing" && (
            <button type="button" className="button button--quiet" onClick={() => start("renew")}>
              招待リンクを作り直す
            </button>
          )}
          <button type="button" className="button button--quiet-danger" onClick={() => start("remove")}>
            {space.state === "removing" ? "削除をやり直す" : "削除"}
          </button>
        </div>
      )}

      {action !== null && (
        <form className="space-item__confirm" onSubmit={(event) => void submit(event)} data-testid="space-confirm">
          <p className="note note--warn">
            {action === "renew"
              ? "新しい招待リンクを作ります。前のリンクと、この人が決めたパスワードは使えなくなります。新しいリンクでパスワードを決め直すまで、この人の公開ページも開けません（ページの内容は残ります）。"
              : "この人のページ・写真・音楽・回答の記録を、すべて削除します。取り消せません。"}
          </p>
          <div className="field">
            <div className="field__head">
              <label htmlFor={passwordId}>確認のため、あなたの編集用パスワード</label>
            </div>
            <input
              id={passwordId}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </div>
          {error && (
            <p className="note note--warn" role="alert">
              {error}
            </p>
          )}
          <div className="button-row">
            <button type="submit" className="button button--danger" disabled={busy}>
              {busy ? "確認しています…" : action === "renew" ? "作り直す" : "削除する"}
            </button>
            <button type="button" className="button button--quiet" disabled={busy} onClick={cancel}>
              やめる
            </button>
          </div>
        </form>
      )}
    </li>
  );
}
