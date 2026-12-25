import { lazy, Suspense } from "react";
import { Route, Router, Switch } from "wouter";
import { spaceBase, type SpaceOfPath } from "../shared/spaces/space-path";
import { BootIndicator } from "./lib/boot-indicator";
import { ErrorBoundary } from "./lib/error-boundary";
import { JOIN_PATH } from "./lib/invite-link";
import { NotFoundScreen } from "./lib/not-found-screen";
import { retryImport } from "./lib/retry-import";

// 閲覧ページを軽く保つため、画面ごとに分割して読み込む（読み込みの失敗はやり直す）
const HomeScreen = lazy(() => retryImport(() => import("./features/auth/home-screen")));
const EditorScreen = lazy(() => retryImport(() => import("./features/editor/editor-screen")));
const ViewerScreen = lazy(() => retryImport(() => import("./features/viewer/viewer-screen")));

/**
 * 画面の振り分け。どのスペースでも同じ画面を使い、メンバーのスペースでは /m/<ID> を前置きにする。
 * /m/… の形なのにIDの形式が違うときは、どのスペースのAPIも呼ばずに「見つかりません」を出す。
 */
export function App({ space }: { space: SpaceOfPath }) {
  return (
    <ErrorBoundary>
      <Suspense fallback={<BootIndicator />}>
        {space.kind === "invalid" ? <NotFoundScreen /> : <Screens memberId={space.kind === "member" ? space.id : null} />}
      </Suspense>
    </ErrorBoundary>
  );
}

function Screens({ memberId }: { memberId: string | null }) {
  return (
    <Router base={spaceBase(memberId)}>
      <Switch>
        <Route path="/" component={HomeScreen} />
        {/* 招待リンクの行き先。入口と同じ画面が、# より後ろの招待コードを読み取る */}
        {memberId !== null && <Route path={JOIN_PATH} component={HomeScreen} />}
        <Route path="/edit" component={EditorScreen} />
        <Route path="/s/:slug">{(params) => <ViewerScreen slug={params.slug} />}</Route>
        <Route component={NotFoundScreen} />
      </Switch>
    </Router>
  );
}
