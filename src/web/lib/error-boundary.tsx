import { Component, type ReactNode } from "react";

type Props = { children: ReactNode };
type State = { failed: boolean };

/**
 * 画面の読み込みや描画で想定外の失敗が起きたとき、白い画面のままにせず、読み込み直すボタンを出す。
 * 分割ファイルやスタイルが届いていない場合にも表示できるよう、見た目は base.css だけで作る。
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="fallback" role="alert">
        <p className="fallback__text">読み込めませんでした。通信環境を確認して、もう一度お試しください。</p>
        <button type="button" className="fallback__button" onClick={() => location.reload()}>
          もう一度読み込む
        </button>
      </div>
    );
  }
}
