import { useEffect, useState } from "react";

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
