/** 画面の読み込み中に出す、控えめな表示。 */
export function BootIndicator() {
  return (
    <div className="boot" role="status" aria-label="読み込み中">
      <span className="boot__dot" />
    </div>
  );
}
