export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

type ThemeMediaQuery = {
  matches?: boolean;
  addEventListener?: (
    type: "change",
    listener: (event: { matches: boolean }) => void,
  ) => void;
  removeEventListener?: (
    type: "change",
    listener: (event: { matches: boolean }) => void,
  ) => void;
  addListener?: (listener: (event: { matches: boolean }) => void) => void;
  removeListener?: (listener: (event: { matches: boolean }) => void) => void;
};
type ThemeRoot = {
  dataset: { theme?: string };
  style: { colorScheme?: string };
};

export function resolveTheme(
  theme: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (theme === "system") return systemPrefersDark ? "dark" : "light";
  return theme;
}

export function applyResolvedTheme(theme: ResolvedTheme, root: ThemeRoot) {
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
}

export function applyThemePreference(
  preference: ThemePreference,
  systemPrefersDark: boolean,
  root: ThemeRoot,
): ResolvedTheme {
  const resolved = resolveTheme(preference, systemPrefersDark);
  applyResolvedTheme(resolved, root);
  return resolved;
}

export function subscribeToSystemTheme(
  media: ThemeMediaQuery,
  onChange: (theme: ResolvedTheme) => void,
): () => void {
  const listener = (event: { matches: boolean }) =>
    onChange(resolveTheme("system", event.matches));
  if (media.addEventListener && media.removeEventListener) {
    media.addEventListener("change", listener);
    return () => media.removeEventListener!("change", listener);
  }
  if (media.addListener && media.removeListener) {
    media.addListener(listener);
    return () => media.removeListener!(listener);
  }
  return () => {};
}
