import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const css = await readFile(new URL("./style.css", import.meta.url), "utf8");

function block(selector: string) {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, `Missing ${selector} theme block`);
  const end = css.indexOf("}", start);
  assert.notEqual(end, -1, `Unclosed ${selector} theme block`);
  return css.slice(start, end + 1);
}

test("Dark is the root palette and Light overrides every semantic color token", () => {
  const dark = block(":root {");
  const light = block(':root[data-theme="light"] {');
  const tokens = [
    "page",
    "surface",
    "surface-raised",
    "text",
    "muted",
    "border",
    "control",
    "focus",
    "success-bg",
    "success-text",
    "success-border",
    "error-bg",
    "error-text",
    "error-border",
    "action",
    "action-hover",
    "action-soft",
    "action-text",
    "link",
    "hover",
  ];
  for (const token of tokens) {
    assert.match(dark, new RegExp(`--${token}:`), `Dark is missing --${token}`);
    assert.match(light, new RegExp(`--${token}:`), `Light is missing --${token}`);
  }
  assert.match(dark, /color-scheme:\s*dark/);
  assert.match(light, /color-scheme:\s*light/);
});

test("disabled form controls and placeholder text use readable theme colors", () => {
  assert.match(
    css,
    /button:disabled,\s*input:not\(\[type="checkbox"\]\):disabled,\s*select:disabled\s*\{[^}]*color:\s*var\(--muted\)[^}]*\}/,
  );
  assert.match(css, /::placeholder\s*\{[^}]*color:\s*var\(--muted\)[^}]*\}/);
});

test("primary action hover styling excludes disabled buttons", () => {
  assert.match(css, /\.primary:hover:not\(:disabled\)\s*\{/);
  assert.doesNotMatch(css, /\.primary:hover\s*\{/);
});
