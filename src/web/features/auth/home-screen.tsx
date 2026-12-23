import "./auth.css";

import { useEffect, useState } from "react";
import { Redirect } from "wouter";
import type { AuthStatus } from "../../../shared/auth/auth-api";
import { BootIndicator } from "../../lib/boot-indicator";
import { getAuthStatus } from "./auth-api";
import { LoginForm } from "./login-form";
import { SetupForm } from "./setup-form";

type Loaded = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; status: AuthStatus } | { kind: "entered" };

/** 入口。初期設定がまだなら設定画面、済んでいればログイン画面、ログイン済みなら編集画面へ進む。 */
export default function HomeScreen() {
  const [state, setState] = useState<Loaded>({ kind: "loading" });
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getAuthStatus().then(
      (status) => {
        if (!cancelled) setState({ kind: "ready", status });
      },
      () => {
        if (!cancelled) setState({ kind: "failed" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [loads]);

  const load = () => {
    setState({ kind: "loading" });
    setLoads((count) => count + 1);
  };

  if (state.kind === "loading") return <BootIndicator />;
  if (state.kind === "entered") return <Redirect to="/edit" />;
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
  if (status.authenticated) return <Redirect to="/edit" />;
  const enter = () => setState({ kind: "entered" });
  return (
    <main className="auth">
      {status.setupDone && status.kdf ? <LoginForm kdf={status.kdf} onDone={enter} /> : <SetupForm onDone={enter} onAlreadySetUp={load} />}
    </main>
  );
}
