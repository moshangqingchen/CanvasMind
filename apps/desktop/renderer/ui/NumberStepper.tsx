"use client";

import type { InputHTMLAttributes, KeyboardEvent } from "react";
import { Minus, Plus } from "lucide-react";
import styles from "./controls.module.css";

export interface NumberStepperProps extends Omit<InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "min" | "max" | "step" | "type" | "size" | "aria-label"> {
  value: number | string;
  min?: number;
  max?: number;
  step?: number;
  onChange: (raw: string) => void;
  ariaLabel: string;
  invalid?: boolean;
  describedBy?: string;
  inputClassName?: string;
}

/** Raw drafts, including old out-of-range values, remain owned by the form. */
export function NumberStepper({ value, min, max, step = 1, onChange, ariaLabel, invalid,
  describedBy, className = "", inputClassName = "", disabled, readOnly, onKeyDown, ...props }: NumberStepperProps) {
  const raw = String(value);
  const numeric = raw.trim() ? Number(raw) : Number.NaN;
  const canStep = Number.isFinite(numeric) && Number.isFinite(step) && step > 0 && !disabled && !readOnly;
  const canDecrease = canStep && (min === undefined || numeric - step >= min);
  const canIncrease = canStep && (max === undefined || numeric + step <= max);
  const changeBy = (direction: -1 | 1) => {
    if (direction < 0 ? !canDecrease : !canIncrease) return;
    // Count schemas normally use integers; this also avoids binary rounding
    // noise for a declared decimal step. Never round an incoming external value.
    const fraction = Math.max(raw.split(".")[1]?.length ?? 0, String(step).split(".")[1]?.length ?? 0);
    onChange(String(Number((numeric + direction * step).toFixed(Math.min(12, fraction)))));
  };
  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault(); event.stopPropagation();
    changeBy(event.key === "ArrowUp" ? 1 : -1);
  };
  return <div className={`${styles.stepper} ${className}`} data-invalid={invalid || undefined}>
    <button type="button" aria-label={`减少${ariaLabel}`} disabled={!canDecrease}
      onMouseDown={event => event.preventDefault()} onClick={() => changeBy(-1)}><Minus size={14} aria-hidden="true" /></button>
    <input {...props} type="text" inputMode={props.inputMode ?? "decimal"} role="spinbutton"
      className={`${styles.stepperInput} ${inputClassName}`} value={raw} disabled={disabled} readOnly={readOnly}
      aria-label={ariaLabel} aria-valuemin={min} aria-valuemax={max}
      aria-valuenow={Number.isFinite(numeric) ? numeric : undefined}
      aria-valuetext={Number.isFinite(numeric) ? undefined : raw || "未填写"}
      aria-invalid={invalid || props["aria-invalid"]} aria-describedby={describedBy ?? props["aria-describedby"]}
      onChange={event => onChange(event.currentTarget.value)} onKeyDown={keyDown} />
    <button type="button" aria-label={`增加${ariaLabel}`} disabled={!canIncrease}
      onMouseDown={event => event.preventDefault()} onClick={() => changeBy(1)}><Plus size={14} aria-hidden="true" /></button>
  </div>;
}
