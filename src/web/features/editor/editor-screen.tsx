import "./editor.css";

import { useCallback, useEffect, useRef, useState } from "react";
import { Redirect } from "wouter";
import { referencedMediaIds, withoutMedia } from "../../../shared/page/media-refs";
import type { EditorPage } from "../../../shared/page/page-api";
import { ApiError } from "../../lib/api/http";
import { BootIndicator } from "../../lib/boot-indicator";
import { NotFoundScreen } from "../../lib/not-found-screen";
import { currentSpaceId, withSpace } from "../../lib/space";
import { logoutOwner } from "../auth/auth-api";
import { SpacesSection } from "../spaces/spaces-section";
import { AnswerSection } from "./answer-section";
import { BgmSection } from "./bgm-section";
import { findMissingMedia, getPage } from "./editor-api";
import { EditorAddress } from "./editor-address";
import { MomentsSection } from "./moments-section";
import { type Access, accessOf, PublishSection } from "./publish-section";
import { FinaleSection, LetterSection, OpeningSection, QuestionSection } from "./text-sections";
import { type SaveState, useAutosave } from "./use-autosave";

type Loaded =
  | { kind: "loading" }
  | { kind: "signedOut" }
  /** このスペースは無い（招待が削除された、URLが違う）。 */
  | { kind: "missing" }
  | { kind: "failed" }
  | { kind: "ready"; page: EditorPage };

const SAVE_LABELS: Record<SaveState, string> = {
  saved: "保存済み",
  pending: "未保存の変更あり",
  saving: "保存中…",
  retrying: "保存に失敗。再試行します",
  conflict: "保存が止まっています",
  signedOut: "ログインが切れました",
  rejected: "保存できませんでした",
  gone: "このページは見つかりません",
};

/** 編集画面。ページの状態を読み込み、ログインしていなければ入口へ戻す。 */
export default function EditorScreen() {
  const [state, setState] = useState<Loaded>({ kind: "loading" });
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getPage().then(
      (page) => {
        if (!cancelled) setState({ kind: "ready", page });
      },
      (cause: unknown) => {
        if (cancelled) return;
        if (cause instanceof ApiError && cause.status === 401) setState({ kind: "signedOut" });
        else if (cause instanceof ApiError && cause.status === 404) setState({ kind: "missing" });
        else setState({ kind: "failed" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [loads]);

  const reload = () => {
    setState({ kind: "loading" });
    setLoads((count) => count + 1);
  };

  if (state.kind === "loading") return <BootIndicator />;
  if (state.kind === "signedOut") return <Redirect to="/" />;
  if (state.kind === "missing") return <NotFoundScreen />;
  if (state.kind === "failed") {
    return (
      <main className="editor editor--center">
        <div className="card">
          <p className="note note--warn" role="alert">
            読み込みに失敗しました。通信環境を確認してください。
          </p>
          <button type="button" className="button button--primary" onClick={reload}>
            もう一度読み込む
          </button>
        </div>
      </main>
    );
  }
  // 読み込み直したら、入力欄の状態ごと作り直す
  return <Editor key={loads} page={state.page} onReload={reload} />;
}

function Editor({ page, onReload }: { page: EditorPage; onReload: () => void }) {
  const autosave = useAutosave({ content: page.content, revision: page.revision });
  const [access, setAccess] = useState<Access>(() => accessOf(page));
  const [leaving, setLeaving] = useState(false);
  const [uploads, setUploads] = useState(0);
  const [resolving, setResolving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { content, state, update } = autosave;
  const uploading = uploads > 0;

  const trackUpload = useCallback((active: boolean) => setUploads((count) => count + (active ? 1 : -1)), []);

  // 「最新を読み込む」などで画面が作り直されたあとに、古い画面の処理が保存を送らないようにする
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // 写真や音楽を送っている途中で画面を離れると、残りが送られない。離れる前に確かめる
  useEffect(() => {
    if (!uploading) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [uploading]);

  // 上書きの前に、ほかの端末で削除された写真・音楽を外す（無いメディアを指したままの内容を保存しない）
  const overwrite = async () => {
    setResolving(true);
    try {
      const missing = await findMissingMedia(referencedMediaIds(content));
      if (!mountedRef.current) return;
      if (missing.length > 0) {
        update((current) => withoutMedia(current, missing));
        setNotice(`ほかの端末で削除された写真・音楽（${missing.length}件）は、このページから外しました。`);
      }
      autosave.overwrite();
    } finally {
      if (mountedRef.current) setResolving(false);
    }
  };

  // 保存を済ませてから移動する（プレビューが古い内容にならないように）
  const leaveTo = async (prepare: () => Promise<unknown>, destination: string) => {
    setLeaving(true);
    try {
      if (!(await autosave.flush())) {
        setNotice("まだ保存できていないため、移動できませんでした。保存できてから、もう一度押してください。");
        return;
      }
      await prepare();
      location.assign(destination);
    } catch {
      // 移動せず、画面に残る
    } finally {
      setLeaving(false);
    }
  };

  // ページを読み込み直す移動なので、スペースの前置きを自分で付ける
  const openPreview = () => void leaveTo(async () => undefined, withSpace(`/s/${access.slug}?preview=1`));
  const gone = state === "gone";
  const logout = () => {
    if (gone) {
      // ページごと無くなっている。保存もログアウトもできないので、待たずに入口へ移る（「見つかりません」の画面になる）
      location.assign(withSpace("/"));
      return;
    }
    void leaveTo(logoutOwner, withSpace("/"));
  };
  const isMember = currentSpaceId() !== null;

  return (
    <main className="editor">
      <header className="editor__bar">
        <div>
          <h1 className="editor__title">特設ページの編集</h1>
          <p className="editor__save" data-state={state} data-testid="save-state" role="status">
            {SAVE_LABELS[state]}
          </p>
          {uploading && (
            <p className="editor__save" data-testid="upload-state" role="status">
              写真や音楽を送っています…（終わるまでプレビューはできません）
            </p>
          )}
        </div>
        <button type="button" className="button button--primary" disabled={leaving || uploading || gone} onClick={openPreview}>
          プレビュー
        </button>
      </header>

      <div className="editor__body">
        {state === "conflict" && (
          <div className="banner" role="alert">
            <p>ほかの端末でこのページが更新されました。どちらを残すか選んでください。</p>
            <div className="button-row">
              <button type="button" className="button button--primary" disabled={resolving} onClick={onReload}>
                最新を読み込む
              </button>
              <button type="button" className="button button--quiet" disabled={resolving} onClick={() => void overwrite()}>
                {resolving ? "確認しています…" : "この端末の内容で上書きする"}
              </button>
            </div>
            <p className="note">「最新を読み込む」を選ぶと、この端末でまだ保存されていない変更は消えます。</p>
          </div>
        )}
        {notice && (
          <div className="banner" role="status" data-testid="editor-notice">
            <p>{notice}</p>
            <button type="button" className="button button--quiet" onClick={() => setNotice(null)}>
              閉じる
            </button>
          </div>
        )}
        {state === "signedOut" && (
          <div className="banner" role="alert">
            <p>ログインの期限が切れました。ログインし直してください（保存されていない変更は消えます）。</p>
            <a className="button button--primary" href={withSpace("/")}>
              ログイン画面へ
            </a>
          </div>
        )}
        {state === "gone" && (
          <div className="banner" role="alert">
            <p>このページは見つかりません。招待した人に確認してください（ここでの変更は保存されません）。</p>
          </div>
        )}
        {state === "rejected" && (
          <div className="banner" role="alert">
            <p>内容を保存できませんでした。文字数が上限を超えていないか確認してください。</p>
          </div>
        )}

        <OpeningSection content={content} update={update} />
        <MomentsSection content={content} update={update} onUploading={trackUpload} />
        <BgmSection content={content} update={update} onUploading={trackUpload} />
        <LetterSection content={content} update={update} />
        <QuestionSection content={content} update={update} />
        <FinaleSection content={content} update={update} />
        <PublishSection access={access} content={content} onChange={setAccess} />
        <AnswerSection />
        {/* 招待の管理は管理者だけ。メンバーには、次に開くためのURLを案内する */}
        {isMember ? <EditorAddress /> : <SpacesSection />}

        <footer className="editor__footer">
          <button type="button" className="button button--quiet" disabled={leaving || uploading} onClick={logout}>
            ログアウト
          </button>
        </footer>
      </div>
    </main>
  );
}
