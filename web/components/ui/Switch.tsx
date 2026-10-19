"use client";

import type { ButtonHTMLAttributes } from "react";

export interface SwitchProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "role"> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

/** Keyboard-operable shared boolean control with a 44px touch target. */
export function Switch({ checked, onCheckedChange, className = "", disabled, ...rest }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-ds-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60 disabled:cursor-not-allowed disabled:opacity-45 ${className}`}
      {...rest}
    >
      <span
        aria-hidden="true"
        className={`relative h-6 w-11 rounded-ds-full border transition-colors ${
          checked ? "border-ds-accent bg-ds-accent" : "border-ds-border-strong bg-ds-inset"
        }`}
      >
        <span
          className={`absolute top-0.5 h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform ${
            checked ? "translate-x-5" : "translate-x-0.5"
          }`}
        />
      </span>
    </button>
  );
}
