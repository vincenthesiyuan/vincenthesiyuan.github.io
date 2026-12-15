import { cp, mkdir, readFile, writeFile } from "node:fs/promises";

const repository = new URL("../", import.meta.url);
const output = new URL("./public/", import.meta.url);
const document = await readFile(new URL("index.html", repository), "utf8");
const legacyApi = "https://viho-workspace-api.chiccastle64.chatgpt.site";
const hostedDocument = document
  .replace('<html lang="zh-CN">', '<html lang="zh-CN" data-workspace-auth="google">')
  .replace(/connect-src\s+([^;"\r\n]+)/, (_, sources) => {
    const allowed = sources.trim().split(/\s+/).filter((source) => source !== legacyApi && source !== "'none'");
    return `connect-src ${[...new Set(["'self'", ...allowed])].join(" ")}`;
  });

await mkdir(output, { recursive: true });
await Promise.all([
  writeFile(new URL("index.html", output), hostedDocument),
  cp(new URL("assets/", repository), new URL("assets/", output), { recursive: true }),
]);
try {
  await cp(new URL("radar/", repository), new URL("radar/", output), { recursive: true });
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
