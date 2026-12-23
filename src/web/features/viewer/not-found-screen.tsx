import "./viewer.css";

/** URLが違う・非公開のときに出す画面。存在の有無を区別しない。 */
export default function NotFoundScreen() {
  return (
    <main className="viewer">
      <div className="scene">
        <div className="notice">
          <h1 className="notice__title">このページは見つかりませんでした</h1>
          <p className="notice__text">URLをもう一度ご確認ください。</p>
        </div>
      </div>
    </main>
  );
}
