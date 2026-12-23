import { lazy, Suspense } from "react";
import { Route, Switch } from "wouter";
import { BootIndicator } from "./lib/boot-indicator";

// 閲覧ページを軽く保つため、画面ごとに分割して読み込む
const HomeScreen = lazy(() => import("./features/auth/home-screen"));
const EditorScreen = lazy(() => import("./features/editor/editor-screen"));
const ViewerScreen = lazy(() => import("./features/viewer/viewer-screen"));
const NotFoundScreen = lazy(() => import("./features/viewer/not-found-screen"));

export function App() {
  return (
    <Suspense fallback={<BootIndicator />}>
      <Switch>
        <Route path="/" component={HomeScreen} />
        <Route path="/edit" component={EditorScreen} />
        <Route path="/s/:slug">{(params) => <ViewerScreen slug={params.slug} />}</Route>
        <Route component={NotFoundScreen} />
      </Switch>
    </Suspense>
  );
}
