/** Tailwind name (`ds-<name>`) to the CSS variable in app/tokens.css. */
export const DS_TOKENS = {
  bg: "bg",
  raised: "bg-raised",
  inset: "bg-inset",
  hover: "bg-hover",
  border: "border",
  "border-strong": "border-strong",
  fg: "fg",
  muted: "fg-muted",
  subtle: "fg-subtle",
  accent: "accent",
  "accent-fg": "accent-fg",
  win: "sem-win",
  loss: "sem-loss",
  push: "sem-neutral",
  warn: "sem-warn",
  info: "sem-info",
} as const;

type Colour = (options: { opacityValue?: string | number }) => string;

/**
 * The `ds-*` colours for Tailwind, with working opacity.
 *
 * A bare "var(--accent)" gives Tailwind nothing to apply an opacity to, so it
 * silently generated no CSS for any class like `bg-ds-accent/10`: about 170
 * tints, borders and focus rings never appeared. The channels come from a
 * matching `--<token>-rgb` variable rather than color-mix(), which phones on
 * Chrome before 111 cannot read. Solid uses keep the plain variable.
 */
export function dsColours(): Record<keyof typeof DS_TOKENS, Colour> {
  return Object.fromEntries(Object.entries(DS_TOKENS).map(([name, token]) => [
    name,
    (({ opacityValue }) => opacityValue === undefined || String(opacityValue).startsWith("var(")
      ? `var(--${token})`
      : `rgb(var(--${token}-rgb) / ${opacityValue})`) satisfies Colour,
  ])) as Record<keyof typeof DS_TOKENS, Colour>;
}
