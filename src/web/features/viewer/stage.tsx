import { type SyntheticEvent, useMemo, useState } from "react";
import { buildScenes, type Scene } from "../../../shared/page/scenes";
import type { ViewContent } from "../../../shared/viewing/viewing-api";
import { mediaSrc } from "../../lib/media-src";
import { withSpace } from "../../lib/space";
import { FinaleScene } from "./finale-scene";
import { LetterScene } from "./letter-scene";
import { MomentsScene } from "./moments-scene";
import { OpeningScene } from "./opening-scene";
import { QuestionScene } from "./question-scene";
import { nextStep, type Step } from "./stage-flow";
import { useAnswer } from "./use-answer";
import { useBgm } from "./use-bgm";
import { usePrefetchImages } from "./use-prefetch-images";
import { useWakeLock } from "./use-wake-lock";

type Props = { view: ViewContent; preview: boolean };

type OpeningData = Extract<Scene, { kind: "opening" }>;
type FinaleData = Extract<Scene, { kind: "finale" }>;
type MiddleScene = Exclude<Scene, OpeningData | FinaleData>;

/** はじまりの画面を見ている間に、先に取り寄せておく写真の枚数。 */
const OPENING_PREFETCH = 3;

function stepKey(step: Step): string {
  return step.at === "scene" ? `scene-${step.index}` : step.at;
}

/** 場面を順に見せる舞台。進行位置・BGM・回答の状態を持つ。 */
export function Stage({ view, preview }: Props) {
  const { content } = view;
  const scenes = useMemo(() => buildScenes(content), [content]);
  const opening = scenes.find((scene): scene is OpeningData => scene.kind === "opening") ?? null;
  const finale = scenes.find((scene): scene is FinaleData => scene.kind === "finale") ?? null;
  const middle = useMemo(
    () => scenes.filter((scene): scene is MiddleScene => scene.kind !== "opening" && scene.kind !== "finale"),
    [scenes],
  );

  const [step, setStep] = useState<Step>({ at: "opening" });
  const { answer, delivery, choose } = useAnswer(view, preview);
  const [celebrating, setCelebrating] = useState(false);
  const bgm = useBgm(content.bgmMediaId);
  const keepAwake = useWakeLock();

  // はじまりの画面の間に最初の数枚を取り寄せ、写真の出だしで待たせない
  const firstPhotos = useMemo(
    () => content.moments.slice(0, OPENING_PREFETCH).map((moment) => mediaSrc(moment.mediaId)),
    [content.moments],
  );
  usePrefetchImages(step.at === "opening" ? firstPhotos : []);

  const following = nextStep(step, middle.length, finale !== null);
  const advance = following ? () => setStep(following) : null;

  const start = () => {
    bgm.start();
    advance?.();
  };

  const answerWith = (choice: number, label: string) => {
    // 通信を待たずに先へ進む。記録は裏で送り、サーバーが返した記録（最初の一回）を表示に使う
    choose(choice, label);
    setCelebrating(true);
    setStep({ at: "finale" });
  };

  if (scenes.length === 0) {
    return (
      <div className="stage">
        <div className="scene">
          <div className="notice">
            <h1 className="notice__title">準備中です</h1>
            <p className="notice__text">もうすこしだけ、お待ちください。</p>
          </div>
        </div>
      </div>
    );
  }

  const current = step.at === "scene" ? middle[step.index] : undefined;

  // BGMが止まっていたら（読み込みの失敗・着信などの中断のあと）、次のタップで流し直す。音のボタンは自分で扱う。
  // 画面が自動で消えないようにする指定も、外れていればタップのたびに取り直す
  const resumeBgm = (event: SyntheticEvent) => {
    keepAwake();
    if (event.target instanceof Element && event.target.closest(".stage__mute")) return;
    bgm.resume();
  };

  return (
    <div
      className="stage"
      data-step={stepKey(step)}
      data-bgm={bgm.playing ? "playing" : "stopped"}
      data-preview={preview}
      onPointerUpCapture={resumeBgm}
      onClickCapture={resumeBgm}
    >
      <div className="scene" key={stepKey(step)}>
        {step.at === "opening" && (
          <OpeningScene opening={opening} hasBgm={bgm.available} onStart={advance ? start : null} />
        )}
        {current?.kind === "moments" && <MomentsScene moments={current.moments} onDone={advance} />}
        {current?.kind === "letter" && (
          <LetterScene body={current.body} signature={current.signature} onDone={advance} />
        )}
        {current?.kind === "question" && (
          <QuestionScene lead={current.lead} text={current.text} answers={current.answers} onAnswer={answerWith} />
        )}
        {step.at === "finale" && (
          <FinaleScene
            title={finale?.title ?? ""}
            message={finale?.message ?? ""}
            answer={answer}
            delivery={delivery}
            celebrating={celebrating}
          />
        )}
      </div>

      {preview && (
        <p className="stage__badge" role="status">
          プレビュー（回答は記録されません）
          <a href={withSpace("/edit")}>編集にもどる</a>
        </p>
      )}
      {bgm.available && step.at !== "opening" && (
        <button
          type="button"
          className="stage__mute"
          onClick={bgm.toggleMuted}
          aria-pressed={bgm.muted}
          aria-label={bgm.muted ? "音を出す" : "音を消す"}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" fill="currentColor" />
            {bgm.muted ? (
              <path d="M15.5 9.5l5 5m0-5l-5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" />
            ) : (
              <path
                d="M15 9a4 4 0 010 6m2.4-8.6a7.5 7.5 0 010 11.2"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                fill="none"
              />
            )}
          </svg>
        </button>
      )}
    </div>
  );
}
