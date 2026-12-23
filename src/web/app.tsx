import { lazy, Suspense } from "react";
import { Route, Switch } from "wouter";
import { BootIndicator } from "./lib/boot-indicator";
import { ErrorBoundary } from "./lib/error-boundary";
import { retryImport } from "./lib/retry-import";

// 閲覧ページを軽く保つため、画面ごとに分割して読み込む（読み込みの失敗はやり直す）
const HomeScreen = lazy(() => retryImport(() => import("./features/auth/home-screen")));
const EditorScreen = lazy(() => retryImport(() => import("./features/editor/editor-screen")));
const ViewerScreen = lazy(() => retryImport(() => import("./features/viewer/viewer-screen")));
const NotFoundScreen = lazy(() => retryImport(() => import("./features/viewer/not-found-screen")));

export function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<BootIndicator />}>
        <Switch>
          <Route path="/" component={HomeScreen} />
          <Route path="/edit" component={EditorScreen} />
          <Route path="/s/:slug">{(params) => <ViewerScreen slug={params.slug} />}</Route>
          <Route component={NotFoundScreen} />
        </Switch>
      </Suspense>
    </ErrorBoundary>
  );
}
