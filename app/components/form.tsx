"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ComponentPropsWithoutRef, FormEvent, ReactNode } from "react";
import { hasErrors, passwordStrength } from "../lib/validation";
import { useT } from "./Preferences";
import type { FieldErrors } from "../lib/validation";

/**
 * Field-level validation for a form.
 * - Nothing is shown until the first submit, so people aren't scolded while typing.
 * - After a failed submit, errors update live as fields are corrected.
 * - The first invalid field receives focus.
 */
export function useFormValidation<V, K extends string>(
  values: V,
  validate: (values: V) => FieldErrors<K>,
) {
  const [errors, setErrors] = useState<FieldErrors<K>>({});
  const [submitted, setSubmitted] = useState(false);
  const validateRef = useRef(validate);
  validateRef.current = validate;
  const valuesRef = useRef(values);
  valuesRef.current = values;
  // Values are often built inline each render, so compare them by content.
  const valuesKey = JSON.stringify(values);

  useEffect(() => {
    if (submitted) setErrors(validateRef.current(valuesRef.current));
  }, [submitted, valuesKey]);

  const check = useCallback((event?: FormEvent<HTMLFormElement>) => {
    const next = validateRef.current(values);
    setErrors(next);
    setSubmitted(true);
    if (hasErrors(next)) {
      const form = event?.currentTarget;
      window.requestAnimationFrame(() => {
        const target = form?.querySelector<HTMLElement>('[aria-invalid="true"]');
        target?.focus();
        target?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
      return false;
    }
    return true;
  }, [values]);

  const reset = useCallback(() => {
    setErrors({});
    setSubmitted(false);
  }, []);

  const field = useCallback((name: K, idPrefix = "field") => {
    const message = errors[name];
    return {
      "aria-invalid": message ? true : undefined,
      "aria-describedby": message ? `${idPrefix}-${name}-error` : undefined,
    } as const;
  }, [errors]);

  return { errors, check, reset, field, submitted };
}

export function FieldError({ name, message, idPrefix = "field" }: { name: string; message?: string; idPrefix?: string }) {
  const t = useT();
  if (!message) return null;
  return (
    <span className="field-error" id={`${idPrefix}-${name}-error`} role="alert">
      {t(message)}
    </span>
  );
}

export function FieldHint({ children }: { children: ReactNode }) {
  return <span className="field-hint">{children}</span>;
}

export function CharacterCount({ value, max }: { value: string; max: number }) {
  const length = value.length;
  return (
    <span className={`character-count${length > max ? " over" : length > max * 0.9 ? " near" : ""}`} aria-live="polite">
      {length}/{max}
    </span>
  );
}

/** A password field with a button to show or hide what was typed. */
export function PasswordInput(props: Omit<ComponentPropsWithoutRef<"input">, "type">) {
  const t = useT();
  const [visible, setVisible] = useState(false);
  return (
    <span className="password-input">
      <input {...props} type={visible ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <button
        type="button"
        aria-label={visible ? t("Hide password") : t("Show password")}
        onClick={() => setVisible((value) => !value)}
      >
        {visible ? t("Hide") : t("Show")}
      </button>
    </span>
  );
}

export function PasswordStrengthMeter({ value }: { value: string }) {
  const t = useT();
  const strength = passwordStrength(value);
  if (!value) return null;
  return (
    <span className={`password-strength strength-${strength.score}`} aria-live="polite">
      <span className="password-strength-bars" aria-hidden="true">
        {[1, 2, 3, 4].map((step) => <i key={step} className={step <= strength.score ? "on" : ""} />)}
      </span>
      {t(strength.label)}
    </span>
  );
}

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

export function SubmitButton({
  busy, busyLabel, children, className = "button button-dark", disabled, arrow = "→",
}: {
  busy: boolean; busyLabel: string; children: ReactNode; className?: string; disabled?: boolean; arrow?: string;
}) {
  return (
    <button type="submit" className={className} disabled={busy || disabled} aria-busy={busy || undefined}>
      {busy ? <>{busyLabel} <Spinner /></> : <>{children} <span>{arrow}</span></>}
    </button>
  );
}

export async function readApiError(response: Response, fallback: string): Promise<string> {
  try {
    const payload: unknown = await response.json();
    if (typeof payload === "object" && payload !== null && "error" in payload && typeof payload.error === "string") {
      return payload.error;
    }
  } catch {
    // Non-JSON error body.
  }
  return fallback;
}
