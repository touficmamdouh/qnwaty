(() => {
  const root = document.documentElement;
  const saved = root.dataset.theme;
  const preference =
    saved === "dark" || saved === "light" || saved === "system" ? saved : "dark";

  let prefersDark = true;
  if (preference === "light") prefersDark = false;
  else if (preference === "system") {
    try {
      prefersDark = matchMedia("(prefers-color-scheme: dark)").matches;
    } catch {}
  }

  const resolved = prefersDark ? "dark" : "light";
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
})();
