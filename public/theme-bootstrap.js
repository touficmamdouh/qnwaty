(() => {
  const root = document.documentElement;
  try {
    if (localStorage.getItem("qanaaty-language") === "en") {
      root.lang = "en";
      root.dir = "ltr";
    }
  } catch {}
  if (typeof window !== "undefined") {
    window.setTimeout(() => {
      const splash = document.getElementById("startup-splash");
      if (!splash) return;
      splash.classList.add("is-hidden");
      window.setTimeout(() => splash.remove(), 200);
    }, 15000);
  }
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
