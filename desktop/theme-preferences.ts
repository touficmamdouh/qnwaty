import type { ThemePreference } from "./theme.ts";

type ThemePreferenceDatabase = {
  prepare(query: string): {
    get(...parameters: string[]): { value?: unknown } | undefined;
    run(...parameters: string[]): unknown;
  };
};

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

export function injectThemePreference(html: string, value: unknown): string {
  const preference = isThemePreference(value) ? value : "dark";
  return html.replace(/<html\b[^>]*>/i, (tag) => {
    const existing = /(\s)data-theme\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i;
    if (existing.test(tag))
      return tag.replace(existing, `$1data-theme="${preference}"`);
    return tag.replace(/<html\b/i, `<html data-theme="${preference}"`);
  });
}

export function readThemePreference(
  db: ThemePreferenceDatabase,
): ThemePreference {
  const saved = db
    .prepare("SELECT value FROM preferences WHERE key=?")
    .get("theme")?.value;
  return isThemePreference(saved) ? saved : "dark";
}

export function saveThemePreference(
  db: ThemePreferenceDatabase,
  value: unknown,
): ThemePreference {
  if (!isThemePreference(value)) throw new Error("Invalid theme");
  db.prepare(
    "INSERT INTO preferences(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
  ).run("theme", value);
  return value;
}
