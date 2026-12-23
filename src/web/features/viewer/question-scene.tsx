import { useState } from "react";

type Props = {
  lead: string;
  text: string;
  answers: string[];
  onAnswer: (choice: number, label: string) => void;
};

/** 問いかけ。間を置いて文が現れ、最後に答えのボタンが出る。 */
export function QuestionScene({ lead, text, answers, onAnswer }: Props) {
  const [chosen, setChosen] = useState<number | null>(null);

  const choose = (choice: number, label: string) => {
    if (chosen !== null) return;
    setChosen(choice);
    onAnswer(choice, label);
  };

  return (
    <div className="question">
      {lead && <p className="question__lead">{lead}</p>}
      <h1 className="question__text">{text}</h1>
      <div className="question__answers">
        {answers.map((label, choice) => (
          <button
            key={choice}
            type="button"
            className="pill-button question__answer"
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
