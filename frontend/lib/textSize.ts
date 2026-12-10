export type TextSize = "standard" | "large" | "extra-large";

export const textSizeStorageKey = "labos.text-size";

export function parseTextSize(value: unknown): TextSize {
  return value === "large" || value === "extra-large" ? value : "standard";
}

// Restore the browser preference before the first paint.
export const textSizeInitializationScript = [
  "try {",
  "  const value = localStorage.getItem(" + JSON.stringify(textSizeStorageKey) + ");",
  "  if (value === 'large' || value === 'extra-large') document.documentElement.dataset.textSize = value;",
  "} catch {}",
].join("\n");
