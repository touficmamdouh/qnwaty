import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPortable } from "./portable.ts";
import { loadLibrary } from "../lib/library.ts";
import { openStore } from "./store.ts";

const schema = await readFile(
  new URL("../drizzle/0000_same_reaper.sql", import.meta.url),
  "utf8",
);

for (const version of [3, 4]) {
  test(`desktop imports shared QANAATY${version} Android archive fixture`, async () => {
    const root = await mkdtemp(join(tmpdir(), `qanaaty-android-v${version}-`));
    const store = openStore(root, schema);
    const source = new URL(`./fixtures/portable-v${version}.qanaaty`, import.meta.url);
    const archive = await readFile(source);
    const file = join(root, `fixture-v${version}.qanaaty`);
    try {
      await writeFile(file, archive);
      await importPortable(store, file);
      const library = await loadLibrary(store.db, "local");
      assert.equal(library.videos.length, 1);
      assert.equal(library.videos[0].id, "M7lc1UVf-VE");
      if (version === 4) {
        assert.equal(library.videos[0].watched, true);
        assert.equal(store.downloads().length, 1);
        assert.equal(
          await readFile(join(store.mediaDir, store.downloads()[0].filename!), "utf8"),
          "qanaaty-fixture-media-v4",
        );
      } else {
        assert.equal(store.downloads().length, 0);
      }
    } finally {
      store.close();
      await rm(root, { recursive: true, force: true });
    }
  });
}
