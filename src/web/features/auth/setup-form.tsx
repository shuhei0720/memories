import { type FormEvent, useState } from "react";
import { isAcceptablePassword, PASSWORD_MIN_LENGTH } from "../../../shared/auth/password";
import { ApiError } from "../../lib/api/http";
import { setupOwner } from "./auth-api";

type Props = { onDone: () => void; onAlreadySetUp: () => void };

/** 初回だけ表示する、編集用パスワードの設定フォーム。 */
export function SetupForm({ onDone, onAlreadySetUp }: Props) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!isAcceptablePassword(password)) {
      setError(`パスワードは${PASSWORD_MIN_LENGTH}文字以上にしてください。`);
      return;
    }
    if (password !== confirm) {
      setError("確認用のパスワードが一致しません。");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await setupOwner(password);
      onDone();
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "already_set_up") {
        onAlreadySetUp();
        return;
      }
      setError("設定に失敗しました。通信環境を確認して、もう一度お試しください。");
      setBusy(false);
    }
  };

  return (
    <form className="auth__card" onSubmit={submit}>
      <p className="auth__eyebrow">はじめに</p>
      <h1 className="auth__title">編集用パスワードを決める</h1>
      <p className="auth__lead">このページを編集できるのは、ここで決めたパスワードを知っている人だけです。</p>
      <label className="auth__field">
        <span>パスワード（{PASSWORD_MIN_LENGTH}文字以上）</span>
        <input
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
      </label>
      <label className="auth__field">
        <span>パスワード（確認）</span>
        <input
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          required
        />
      </label>
      {error && (
        <p className="auth__error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="auth__submit" disabled={busy}>
        {busy ? "設定しています…" : "設定して編集をはじめる"}
      </button>
    </form>
  );
}
