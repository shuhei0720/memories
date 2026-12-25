/** URLが違う・非公開・無いスペースのときに出す画面。理由は区別しない（どの画面のスタイルにも依存しない）。 */
export function NotFoundScreen() {
  return (
    <main className="missing">
      <div className="missing__body">
        <h1 className="missing__title">このページは見つかりませんでした</h1>
        <p className="missing__text">URLをもう一度ご確認ください。</p>
      </div>
    </main>
  );
}
