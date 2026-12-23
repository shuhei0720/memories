import "./viewer.css";

import { useNightChrome } from "./use-night-chrome";

/** URLが違う・非公開のときに出す画面。存在の有無を区別しない。 */
export default function NotFoundScreen() {
  useNightChrome();
  return (
    <main className="viewer viewer--center">
      <div className="notice">
        <p className="notice__latin">Not Found</p>
        <h1 className="notice__title">このページは見つかりませんでした</h1>
        <p className="notice__text">URLをもう一度ご確認ください。</p>
      </div>
    </main>
  );
}
