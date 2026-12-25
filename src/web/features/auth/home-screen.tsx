import "./auth.css";

import { useEffect, useState } from "react";
import { Redirect } from "wouter";
import type { AuthStatus } from "../../../shared/auth/auth-api";
import { ApiError } from "../../lib/api/http";
import { BootIndicator } from "../../lib/boot-indicator";
import { NotFoundScreen } from "../../lib/not-found-screen";
import { currentSpaceId } from "../../lib/space";
import { getAuthStatus } from "./auth-api";
import { LoginForm } from "./login-form";
import { SetupForm } from "./setup-form";
import { useInviteCode } from "./use-invite-code";

type Loaded =
  | { kind: "loading" }
  | { kind: "failed" }
  /** このスペースは無い（招待が削除された、URLが違う）。 */
  | { kind: "missing" }
  | { kind: "ready"; status: AuthStatus }
  | { kind: "entered" };

/**
 * 入口。初期設定がまだなら設定画面、済んでいればログイン画面、ログイン済みなら編集画面へ進む。
 * メンバーのスペースでは、初期設定に招待リンク（# より後ろの招待コード）が要る。
 */
export default function HomeScreen() {
  const isMember = currentSpaceId() !== null;
  const invite = useInviteCode(isMember);
  const [state, setState] = useState<Loaded>({ kind: "loading" });
  const [loads, setLoads] = useState(0);
  /** サーバーに「使えない」と言われた招待コード。別のリンクが開かれたら、また試せる。 */
  const [rejectedInvite, setRejectedInvite] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getAuthStatus().then(
      (status) => {
        if (!cancelled) setState({ kind: "ready", status });
      },
      (cause: unknown) => {
        if (cancelled) return;
        setState(cause instanceof ApiError && cause.status === 404 ? { kind: "missing" } : { kind: "failed" });
      },
    );
    return () => {
      cancelled = true;
    };
    // 別の招待リンクが開かれたとき（invite が変わったとき）も、状態を読み直す（その間に、設定済みになっているかもしれない）
  }, [loads, invite]);

  const load = () => {
    setState({ kind: "loading" });
    setLoads((count) => count + 1);
  };

  if (state.kind === "loading") return <BootIndicator />;
  if (state.kind === "missing") return <NotFoundScreen />;
  // 履歴を置き換える（「戻る」で、招待リンクの画面に戻らないように）
  if (state.kind === "entered") return <Redirect to="/edit" replace />;
  if (state.kind === "failed") {
    return (
      <main className="auth">
        <div className="auth__card">
          <p className="auth__error" role="alert">
            読み込みに失敗しました。通信環境を確認してください。
          </p>
          <button type="button" className="auth__submit" onClick={load}>
            もう一度読み込む
          </button>
        </div>
      </main>
    );
  }

  const { status } = state;
  if (status.authenticated) return <Redirect to="/edit" replace />;
  const enter = () => setState({ kind: "entered" });

  if (status.setupDone && status.kdf) {
    // 招待リンクから来たのに設定済み：もう使われたリンク（自分で設定したあとに開き直した、など）
    const note = invite === null ? undefined : "この招待リンクは使用済みです。決めたパスワードでログインしてください。";
    return (
      <main className="auth">
        <LoginForm kdf={status.kdf} onDone={enter} note={note} />
      </main>
    );
  }

  if (!isMember) {
    return (
      <main className="auth">
        <SetupForm onDone={enter} onAlreadySetUp={load} />
      </main>
    );
  }

  if (invite === null || invite === rejectedInvite) {
    return (
      <main className="auth">
        <div className="auth__card" data-testid="invite-needed">
          <p className="auth__eyebrow">はじめに</p>
          {invite === null ? (
            <>
              <h1 className="auth__title">招待リンクから開いてください</h1>
              <p className="auth__lead">
                このページは、まだ使いはじめる準備ができていません。招待した人から届いたリンクを開いて、パスワードを決めてください。
              </p>
            </>
          ) : (
            <>
              <h1 className="auth__title">この招待リンクは使えません</h1>
              <p className="auth__lead">
                すでに使われたか、新しいリンクに作り直されています。招待した人に、新しいリンクをもらってください。
              </p>
            </>
          )}
        </div>
      </main>
    );
  }

  // 使えないと言われたら、状態を読み直す。設定済みになっていれば（前の送信は届いていて、応答だけ届かなかった）ログインへ進む
  const reject = () => {
    setRejectedInvite(invite);
    load();
  };
  return (
    <main className="auth">
      <SetupForm key={invite} invite={invite} onDone={enter} onAlreadySetUp={load} onInvalidInvite={reject} />
    </main>
  );
}
