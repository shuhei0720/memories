import { type ReactNode, useEffect, useId, useState } from "react";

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

type ConfirmButtonProps = {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  disabled?: boolean;
  className?: string;
};

/** 取り消せない操作のためのボタン。一度押すと確認に変わり、もう一度押して初めて実行する。 */
export function ConfirmButton({ label, confirmLabel, onConfirm, disabled, className = "button button--quiet-danger" }: ConfirmButtonProps) {
  const [armed, setArmed] = useState(false);

  // 確認のまま放置されたら、数秒で元に戻す（後から誤って押さないように）
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 6000);
    return () => clearTimeout(timer);
  }, [armed]);

  if (!armed) {
    return (
      <button type="button" className={className} disabled={disabled} onClick={() => setArmed(true)}>
        {label}
      </button>
    );
  }
  return (
    <span className="confirm">
      <button
        type="button"
        className="button button--danger"
        disabled={disabled}
        onClick={() => {
          setArmed(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </button>
      <button type="button" className="button button--quiet" onClick={() => setArmed(false)}>
        やめる
      </button>
    </span>
  );
}
