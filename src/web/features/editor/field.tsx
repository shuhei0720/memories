import { type ReactNode, useId } from "react";

type FieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  placeholder?: string;
  hint?: ReactNode;
};

function Counter({ length, max }: { length: number; max: number }) {
  return (
    <span className="field__count" data-near={length >= max * 0.9} aria-hidden="true">
      {length}/{max}
    </span>
  );
}

/** 1行の入力欄。上限の文字数はブラウザ側でも止める（保存時にサーバーでも検証される）。 */
export function TextField({ label, value, onChange, maxLength, placeholder, hint }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <div className="field__head">
        <label htmlFor={id}>{label}</label>
        <Counter length={value.length} max={maxLength} />
      </div>
      <input
        id={id}
        type="text"
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
      />
      {hint && <p className="field__hint">{hint}</p>}
    </div>
  );
}

/** 複数行の入力欄。 */
export function TextArea({ label, value, onChange, maxLength, placeholder, hint, rows = 3 }: FieldProps & { rows?: number }) {
  const id = useId();
  return (
    <div className="field">
      <div className="field__head">
        <label htmlFor={id}>{label}</label>
        <Counter length={value.length} max={maxLength} />
      </div>
      <textarea
        id={id}
        value={value}
        rows={rows}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint && <p className="field__hint">{hint}</p>}
    </div>
  );
}
