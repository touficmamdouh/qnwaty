import assert from "node:assert/strict";
import { test } from "node:test";
import { toggleElementFullscreen } from "./fullscreen.ts";

test("fullscreen control enters and exits fullscreen on its player element", async () => {
  let requested = 0;
  let exited = 0;
  const player = {
    requestFullscreen: async () => {
      requested++;
    },
  } as unknown as HTMLElement;
  const documentRef = {
    fullscreenElement: null,
    exitFullscreen: async () => {
      exited++;
    },
  } as unknown as Document;

  assert.equal(await toggleElementFullscreen(player, documentRef), true);
  assert.equal(requested, 1);
  assert.equal(exited, 0);

  Object.defineProperty(documentRef, "fullscreenElement", { value: player });
  assert.equal(await toggleElementFullscreen(player, documentRef), true);
  assert.equal(requested, 1);
  assert.equal(exited, 1);
});

test("fullscreen control reports unsupported browser APIs without throwing", async () => {
  const player = {} as HTMLElement;
  const documentRef = { fullscreenElement: null } as Document;
  assert.equal(await toggleElementFullscreen(player, documentRef), false);
});
