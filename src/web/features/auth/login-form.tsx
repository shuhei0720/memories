import { type FormEvent, useState } from "react";
import type { AuthStatus } from "../../../shared/auth/auth-api";
import { ApiError } from "../../lib/api/http";
import { loginOwner } from "./auth-api";

type Props = {
  kdf: NonNullable<AuthStatus["kdf"]>;
  onDone: () => void;
  /** フォームの上に添える案内（招待リンクが使用済みだった、など）。 */
  note?: string;
};

function messageFor(cause: unknown): string {
  if (cause instanceof ApiError && cause.code === "invalid_credentials") {
    const remaining = cause.detail.remainingAttempts;
    return remaining === undefined ? "パスワードがちがいます。" : `パスワードがちがいます（あと${remaining}回）。`;
  }
  if (cause instanceof ApiError && cause.code === "too_many_attempts") {
    const minutes = Math.max(1, Math.ceil((cause.detail.retryAfterSec ?? 60) / 60));
    return `まちがいが続いたため、しばらく入力できません（約${minutes}分後にお試しください）。`;
  }
  return "ログインに失敗しました。通信環境を確認して、もう一度お試しください。";
}

export function LoginForm({ kdf, onDone, note }: Props) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await loginOwner(password, kdf);
      onDone();
    } catch (cause) {
      setError(messageFor(cause));
      setBusy(false);
    }
  };

  return (
    <form className="auth__card" onSubmit={submit}>
      <p className="auth__eyebrow">編集者の入口</p>
      <h1 className="auth__title">ログイン</h1>
      {note && (
        <p className="auth__lead" data-testid="login-note">
          {note}
        </p>
      )}
      <label className="auth__field">
        <span>パスワード</span>
        <input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
      </label>
      {error && (
        <p className="auth__error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="auth__submit" disabled={busy}>
        {busy ? "確認しています…" : "ログイン"}
      </button>
    </form>
  );
}
