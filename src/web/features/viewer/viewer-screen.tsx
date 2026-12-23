import "./viewer.css";

import { useEffect, useState } from "react";
import type { ViewContent } from "../../../shared/viewing/viewing-api";
import { ApiError } from "../../lib/api/http";
import { BootIndicator } from "../../lib/boot-indicator";
import { AmbientCanvas } from "./ambient-canvas";
import { Gate } from "./gate";
import NotFoundScreen from "./not-found-screen";
import { Stage } from "./stage";
import { useNightChrome } from "./use-night-chrome";
import { getViewContent, openView } from "./viewer-api";

type State =
  | { phase: "loading" }
  | { phase: "notFound" }
  | { phase: "failed" }
  | { phase: "locked"; hint: string }
  | { phase: "ready"; view: ViewContent; preview: boolean };

/** URLに ?preview=1 が付いていたらプレビューを要求する。実際にプレビューになるかはサーバーが決める。 */
function wantsPreview(): boolean {
  return new URLSearchParams(location.search).get("preview") === "1";
}

/** 閲覧ページ。合言葉の確認 → 内容の取得 → 再生、の状態を持つ。 */
export default function ViewerScreen({ slug }: { slug: string }) {
  const [state, setState] = useState<State>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);
  useNightChrome();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const info = await openView(slug, wantsPreview());
      if (info.state === "locked") return { phase: "locked", hint: info.hint } satisfies State;
      return { phase: "ready", view: await getViewContent(), preview: info.preview } satisfies State;
    })().then(
      (next) => {
        if (!cancelled) setState(next);
      },
      (cause: unknown) => {
        if (cancelled) return;
        setState(cause instanceof ApiError && cause.status === 404 ? { phase: "notFound" } : { phase: "failed" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [slug, attempt]);

  const retry = () => {
    setState({ phase: "loading" });
    setAttempt((count) => count + 1);
  };

  if (state.phase === "loading") return <BootIndicator />;
  if (state.phase === "notFound") return <NotFoundScreen />;

  if (state.phase === "failed") {
    return (
      <main className="viewer viewer--center">
        <AmbientCanvas />
        <div className="notice">
          <h1 className="notice__title">読み込めませんでした</h1>
          <p className="notice__text">通信環境を確認して、もう一度お試しください。</p>
          <button type="button" className="pill-button" onClick={retry}>
            もう一度読み込む
          </button>
        </div>
      </main>
    );
  }

  if (state.phase === "locked") {
    return (
      <main className="viewer viewer--center">
        <AmbientCanvas />
        <Gate slug={slug} hint={state.hint} onUnlocked={retry} />
      </main>
    );
  }

  return (
    <main className="viewer">
      <AmbientCanvas />
      <Stage view={state.view} preview={state.preview} />
    </main>
  );
}
