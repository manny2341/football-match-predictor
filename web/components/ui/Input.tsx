"use client";

import { forwardRef, type InputHTMLAttributes } from "react";
import { controlClass } from "./tokens";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className = "", invalid = false, ...props },
  ref,
) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={`${controlClass("md")} w-full ${invalid ? "border-danger focus-visible:ring-danger" : ""} ${className}`}
      {...props}
    />
  );
});
