export type TextScale = "100" | "125" | "150" | "200";
export type AccessibilityPreferences = {
  textScale: TextScale;
  highContrast: boolean;
  reduceMotion: boolean;
  strongFocus: boolean;
};
type AccessibilityDatabase = {
  prepare(query: string): {
    get(...parameters: string[]): { value?: unknown } | undefined;
    run(...parameters: string[]): unknown;
  };
};

export const DEFAULT_ACCESSIBILITY_PREFERENCES: AccessibilityPreferences = {
  textScale: "100",
  highContrast: false,
  reduceMotion: false,
  strongFocus: false,
};

function isTextScale(value: unknown): value is TextScale {
  return value === "100" || value === "125" || value === "150" || value === "200";
}

export function isAccessibilityPreference(
  key: string,
  value: unknown,
): key is keyof AccessibilityPreferences {
  if (key === "textScale") return isTextScale(value);
  return (
    (key === "highContrast" ||
      key === "reduceMotion" ||
      key === "strongFocus") &&
    typeof value === "boolean"
  );
}

function storedBoolean(value: unknown) {
  return value === "true";
}

export function readAccessibilityPreferences(
  db: AccessibilityDatabase,
): AccessibilityPreferences {
  const read = (key: string) =>
    db.prepare("SELECT value FROM preferences WHERE key=?").get(key)?.value;
  const textScale = read("textScale");
  return {
    textScale: isTextScale(textScale)
      ? textScale
      : DEFAULT_ACCESSIBILITY_PREFERENCES.textScale,
    highContrast: storedBoolean(read("highContrast")),
    reduceMotion: storedBoolean(read("reduceMotion")),
    strongFocus: storedBoolean(read("strongFocus")),
  };
}

export function saveAccessibilityPreferences(
  db: AccessibilityDatabase,
  input: Partial<AccessibilityPreferences>,
): AccessibilityPreferences {
  for (const [key, value] of Object.entries(input)) {
    if (!isAccessibilityPreference(key, value))
      throw new Error("Invalid accessibility preference");
    db.prepare(
      "INSERT INTO preferences(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ).run(key, String(value));
  }
  return readAccessibilityPreferences(db);
}

function setAttribute(tag: string, name: string, value: string) {
  const attribute = new RegExp(`\\s${name}=(?:"[^"]*"|'[^']*'|[^\\s>]+)`, "i");
  return attribute.test(tag)
    ? tag.replace(attribute, ` ${name}="${value}"`)
    : tag.replace(/>$/, ` ${name}="${value}">`);
}

export function injectAccessibilityPreferences(
  html: string,
  input: AccessibilityPreferences,
) {
  const preferences = {
    textScale: isTextScale(input.textScale)
      ? input.textScale
      : DEFAULT_ACCESSIBILITY_PREFERENCES.textScale,
    highContrast: input.highContrast === true,
    reduceMotion: input.reduceMotion === true,
    strongFocus: input.strongFocus === true,
  };
  const attributes = [
    ["data-text-scale", preferences.textScale],
    ["data-contrast", preferences.highContrast ? "high" : "standard"],
    ["data-reduced-motion", String(preferences.reduceMotion)],
    ["data-strong-focus", String(preferences.strongFocus)],
  ] as const;
  return html.replace(/<html\b[^>]*>/i, (tag) =>
    attributes.reduce(
      (updated, [name, value]) => setAttribute(updated, name, value),
      tag,
    ),
  );
}
