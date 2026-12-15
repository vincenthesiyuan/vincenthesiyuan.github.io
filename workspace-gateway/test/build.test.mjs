import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("the hosted build allows same-origin authentication and data requests", async () => {
  execFileSync(process.execPath, [fileURLToPath(new URL("../build.mjs", import.meta.url))]);
  const hosted = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(hosted, /data-workspace-auth="google"/);
  const sources = hosted.match(/connect-src\s+([^;"]+)/)?.[1].split(/\s+/) ?? [];
  assert.ok(sources.includes("'self'"));
  assert.ok(!sources.includes("https://viho-workspace-api.chiccastle64.chatgpt.site"));
});
