import "./spaces.css";

import { type FormEvent, useCallback, useEffect, useId, useState } from "react";
import { inviteLink } from "../../lib/invite-link";
import { SPACE_LIMITS } from "../../../shared/spaces/space-rules";
import type { InviteResponse, SpaceList, SpaceSummary } from "../../../shared/spaces/spaces-api";
import { ApiError } from "../../lib/api/http";
import { copyText } from "../../lib/copy-text";
import { type Outcome, SIGNED_OUT_MESSAGE, SpaceItem } from "./space-item";
import { createSpace, listSpaces } from "./spaces-api";

type Loaded = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; list: SpaceList };

/** 作ったばかりの招待リンク。招待コードはサーバーに残らないので、この画面を閉じると二度と出せない。 */
type Issued = { id: string; label: string; url: string };

const toIssued = (response: InviteResponse): Issued => ({
  id: response.space.id,
  label: response.space.label,
  url: inviteLink(location.origin, response.space.id, response.invite),
});

/** 招待を作れなかったときの案内。 */
function createFailureMessage(cause: unknown): string {
  if (cause instanceof ApiError && cause.code === "spaces_full") {
    return `招待できるのは${SPACE_LIMITS.spaces}人までです。使っていない人を削除してから、もう一度お試しください。`;
  }
  if (cause instanceof ApiError && cause.code === "unauthorized") return SIGNED_OUT_MESSAGE;
  if (cause instanceof ApiError && cause.code === "invalid_input") {
    return "この名前は使えません。改行や見えない文字をのぞいて、もう一度お試しください。";
  }
  return "うまくいきませんでした。通信環境を確認して、一覧に増えていないか確かめてから、もう一度お試しください。";
}

/**
 * 招待（管理者の編集画面にだけ出す欄）。招待リンクを作る・招待した人の一覧・作り直し・削除。
 * 編集画面の中に置く欄なので、カードやボタンの見た目は編集画面のスタイルを使う。
 */
export function SpacesSection() {
  const labelId = useId();
  const [state, setState] = useState<Loaded>({ kind: "loading" });
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  // まだ閉じていない招待リンク。別の人のリンクを作っても、前のリンクは消さない（閉じると二度と出せないため）
  const [issued, setIssued] = useState<Issued[]>([]);
  const [message, setMessage] = useState<Outcome | null>(null);

  /** 一覧を読み込み直す。読み込めなかったら、出ている一覧はそのままにする。 */
  const refresh = useCallback(async () => {
    try {
      const list = await listSpaces();
      setState({ kind: "ready", list });
    } catch {
      setState((current) => (current.kind === "ready" ? current : { kind: "failed" }));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    listSpaces().then(
      (list) => {
        if (!cancelled) setState({ kind: "ready", list });
      },
      () => {
        if (!cancelled) setState({ kind: "failed" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const name = label.trim();
    if (name === "") {
      setMessage({ tone: "warn", text: "名前を入力してください。" });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      addIssued(await createSpace(name));
      setLabel("");
      setMessage({ tone: "ok", text: "招待リンクを作りました。リンクをコピーして、相手に送ってください。" });
    } catch (cause) {
      setMessage({ tone: "warn", text: createFailureMessage(cause) });
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  /** 同じ人のリンクは、新しいものに置き換える（作り直すと、前のリンクは使えない）。 */
  const addIssued = (response: InviteResponse) => {
    setIssued((current) => [...current.filter((item) => item.id !== response.space.id), toIssued(response)]);
  };

  const dropIssued = (spaceId: string) => {
    setIssued((current) => current.filter((item) => item.id !== spaceId));
  };

  const renewed = (response: InviteResponse) => {
    addIssued(response);
    setMessage({ tone: "ok", text: "招待リンクを作り直しました。前のリンクとパスワードは使えません。新しいリンクを相手に送ってください。" });
    void refresh();
  };

  const removed = (space: SpaceSummary) => {
    // 削除した人のリンクは、もう使えない
    dropIssued(space.id);
    setMessage({ tone: "ok", text: `「${space.label}」を削除しました。` });
    void refresh();
  };

  const uncertain = (space: SpaceSummary, outcome: Outcome) => {
    // 作り直し・削除が済んでいたら、出していたリンクは使えない。使えないリンクを送らせないよう、消しておく
    const hadLink = issued.some((item) => item.id === space.id);
    dropIssued(space.id);
    setMessage(
      hadLink
        ? {
            tone: "warn",
            text: `${outcome.text}表示していた「${space.label}」への招待リンクは、使えなくなっているかもしれないので消しました。必要なら、招待リンクを作り直してください。`,
          }
        : outcome,
    );
    void refresh();
  };

  const copyIssued = async (item: Issued) => {
    const copied = await copyText(item.url);
    setMessage(
      copied
        ? { tone: "ok", text: `「${item.label}」への招待リンクをコピーしました。` }
        : { tone: "warn", text: "コピーできませんでした。リンクを長押ししてコピーしてください。" },
    );
  };

  // リンクを閉じたら、「コピーして送ってください」の案内も残さない
  const closeIssued = (item: Issued) => {
    dropIssued(item.id);
    setMessage(null);
  };

  const list = state.kind === "ready" ? state.list : null;

  return (
    <section className="card" aria-labelledby="section-spaces" data-testid="spaces-section">
      <h2 id="section-spaces" className="card__title">
        招待
      </h2>
      <p className="card__lead">
        ほかの人にも、その人だけの特設ページを作ってもらえます。編集画面も公開URLも、あなたのものとは別に用意されます。
        招待した人から、あなたのページの内容は見えません
        {list && `（${list.spaces.length}/${list.limit}人）`}。
      </p>

      <form className="subsection" onSubmit={(event) => void create(event)}>
        <h3 className="subsection__title">招待リンクを作る</h3>
        <div className="field">
          <div className="field__head">
            <label htmlFor={labelId}>名前（あなたにだけ見えるメモ）</label>
          </div>
          <input
            id={labelId}
            type="text"
            value={label}
            maxLength={SPACE_LIMITS.label}
            placeholder="例：〇〇さん"
            autoComplete="off"
            onChange={(event) => setLabel(event.target.value)}
          />
        </div>
        <div className="button-row">
          <button type="submit" className="button button--primary" disabled={busy}>
            招待リンクを作る
          </button>
        </div>
      </form>

      {issued.map((item) => (
        <div key={item.id} className="invite-issued" data-testid="invite-issued">
          <h3 className="invite-issued__title">「{item.label}」への招待リンク</h3>
          <p className="url" data-testid="invite-url">
            {item.url}
          </p>
          <p className="note note--warn">
            このリンクは、閉じると二度と表示できません。いまコピーして、相手にだけ送ってください。
            このリンクを最初に開いた人が、パスワードを決められます。
          </p>
          <div className="button-row">
            <button type="button" className="button button--primary" onClick={() => void copyIssued(item)}>
              リンクをコピー
            </button>
            <button type="button" className="button button--quiet" onClick={() => closeIssued(item)}>
              閉じる
            </button>
          </div>
        </div>
      ))}

      <div className="subsection">
        <h3 className="subsection__title">招待した人</h3>
        {state.kind === "loading" && <p className="note">確認しています…</p>}
        {state.kind === "failed" && (
          <>
            <p className="note note--warn" role="alert">
              一覧を確認できませんでした。
            </p>
            <div className="button-row">
              <button type="button" className="button button--quiet" onClick={() => void refresh()}>
                もう一度読み込む
              </button>
            </div>
          </>
        )}
        {list && list.spaces.length === 0 && (
          <p className="note" data-testid="spaces-empty">
            まだ誰も招待していません。
          </p>
        )}
        {list && list.spaces.length > 0 && (
          <ul className="space-list">
            {list.spaces.map((space) => (
              <SpaceItem
                key={space.id}
                space={space}
                onRenewed={renewed}
                onRemoved={removed}
                onUncertain={uncertain}
                onNotice={setMessage}
              />
            ))}
          </ul>
        )}
      </div>

      {message && (
        <p className={message.tone === "ok" ? "note note--ok" : "note note--warn"} role="status" data-testid="spaces-message">
          {message.text}
        </p>
      )}
    </section>
  );
}
