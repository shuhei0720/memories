import { type CSSProperties, useState } from "react";
import { columnChars, verticalFit, type VerticalRule } from "./vertical-fit";

type Props = {
  lead: string;
  text: string;
  answers: string[];
  onAnswer: (choice: number, label: string) => void;
};

/** 問いかけを縦書きにする長さの決まり（1列の字数と列数）。これを超える問いかけは横書きにする。 */
const TEXT_RULE: VerticalRule = { large: 8, medium: 13, maxColumns: 3 };

/** 問いかけ。間を置いて文が現れ、最後に答えのボタンが出る。短い問いかけは、縦書きで大きく置く。 */
export function QuestionScene({ lead, text, answers, onAnswer }: Props) {
  const [chosen, setChosen] = useState<number | null>(null);
  const fit = verticalFit(text, TEXT_RULE);
  const column = { "--chars": columnChars(text, fit === "medium" ? TEXT_RULE.medium : TEXT_RULE.large) } as CSSProperties;

  const choose = (choice: number, label: string) => {
    if (chosen !== null) return;
    setChosen(choice);
    onAnswer(choice, label);
  };

  return (
    <div className="sheet question">
      <p className="question__lead">{lead}</p>
      <h1 className="question__text" data-fit={fit} style={column}>
        {text}
      </h1>
      <div className="question__answers">
        {answers.map((label, choice) => (
          <button
            key={choice}
            type="button"
            className="ink-button question__answer"
            disabled={chosen !== null}
            onClick={() => choose(choice, label)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
