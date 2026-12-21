import test from "node:test";
import assert from "node:assert/strict";
import {createHmac, randomUUID} from "node:crypto";
import {createServer} from "node:http";
import {readFile, readdir} from "node:fs/promises";
import {createRequire} from "node:module";
import {join, resolve, relative, isAbsolute, extname} from "node:path";
import {fileURLToPath} from "node:url";

const backend = process.env.WORKSPACE_TEST_BACKEND;
const playwright = process.env.WORKSPACE_TEST_PLAYWRIGHT;
const browserPath = process.env.WORKSPACE_TEST_BROWSER;
const d1Path = process.env.WORKSPACE_TEST_D1_DIR;
const webRoot = fileURLToPath(new URL("../workspace-gateway/public/", import.meta.url));
const enabled = Boolean(backend && playwright && browserPath && d1Path);

test("annual and strategic edits persist across two independent authenticated browser sessions", {skip: !enabled, timeout: 180000}, async () => {
  const {Miniflare} = createRequire(join(backend, "package.json"))("miniflare");
  const {chromium} = createRequire(join(playwright, "package.json"))("playwright-core");
  const workerRoot = resolve(backend, "dist/server");
  const entry = resolve(workerRoot, "index.js");
  const modules = (await readdir(workerRoot, {recursive: true, withFileTypes: true}))
    .filter(file => file.isFile() && /\.m?js$/.test(file.name))
    .map(file => resolve(file.parentPath, file.name)).filter(path => path !== entry);
  const owner = "synthetic-u2-owner";
  const signingKey = "u2-synthetic-test-key-".repeat(4);
  const mf = new Miniflare({modulesRoot: workerRoot, modules: [entry, ...modules].map(path => ({type: "ESModule", path})), cf: false,
    compatibilityDate: "2026-05-15", compatibilityFlags: ["nodejs_compat"],
    bindings: {WORKSPACE_DATA_OWNER: owner, WORKSPACE_SIGNING_KEY: signingKey}, d1Databases: {DB: "u2-test"},
    d1Persist: join(d1Path, randomUUID())});
  let browser, server;
  try {
    const db = await mf.getD1Database("DB");
    const migrations = (await readdir(join(backend, "drizzle"))).filter(name => name.endsWith(".sql")).sort();
    for (const name of migrations) {
      const sql = await readFile(join(backend, "drizzle", name), "utf8");
      for (const statement of sql.split("--> statement-breakpoint")) if (statement.trim()) await db.prepare(statement).run();
    }
    const tokenBody = Buffer.from(JSON.stringify({sub: owner, aud: "https://vincenthesiyuan.github.io", exp: Math.floor(Date.now() / 1000) + 3600, jti: randomUUID()})).toString("base64url");
    const session = tokenBody + "." + createHmac("sha256", signingKey).update(tokenBody).digest("base64url");
    const backendRequest = async (method, body) => mf.dispatchFetch("https://private.example/api/tracker", {
      method, headers: {"X-Workspace-Session": session, "Content-Type": "application/json"}, ...(body === undefined ? {} : {body}),
    });
    const tracker = async () => (await backendRequest("GET")).json();
    let requests = 0;
    let legacyOnly = false;
    const types = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json"};
    server = createServer(async (req, res) => {
      try {
        const path = new URL(req.url, "http://localhost").pathname;
        const authed = req.headers.cookie?.split(/;\s*/).includes("u2-test=owner");
        if (path === "/auth/session") { res.writeHead(authed ? 204 : 401); res.end(); return; }
        if (path === "/auth/logout") { res.writeHead(204, {"Set-Cookie": "u2-test=; Max-Age=0; Path=/"}); res.end(); return; }
        if (path === "/api/tracker") {
          requests++;
          if (!authed) { res.writeHead(401, {"Content-Type": "application/json"}); res.end('{"error":"Unauthorized"}'); return; }
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const upstream = await backendRequest(req.method, req.method === "POST" ? Buffer.concat(chunks) : undefined);
          const result = await upstream.json();
          if (req.method === "GET" && upstream.ok) {
            result.profile = {headline: "Synthetic test profile", description: "Test only", goal: "Test goal", focus: [], career: []};
            result.phases = [];
            if (legacyOnly) { delete result.workspace; delete result.capabilities; }
          }
          res.writeHead(upstream.status, {"Content-Type": "application/json", "Cache-Control": "no-store"}); res.end(JSON.stringify(result)); return;
        }
        const file = resolve(webRoot, "." + (path === "/" ? "/index.html" : path));
        const rel = relative(webRoot, file);
        if (rel.startsWith("..") || isAbsolute(rel)) { res.writeHead(403); res.end(); return; }
        const content = await readFile(file);
        res.writeHead(200, {"Content-Type": types[extname(file)] || "application/octet-stream"}); res.end(content);
      } catch { res.writeHead(500); res.end("Test server error"); }
    });
    await new Promise((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({executablePath: browserPath, headless: true});
    const signedOut = await browser.newContext();
    const publicPage = await signedOut.newPage();
    await publicPage.goto(origin + "/#development");
    await publicPage.getByRole("button", {name: "使用 Google 登录"}).waitFor();
    assert.equal(requests, 0);
    assert.equal(await publicPage.locator("#development-mount").count(), 0);
    await signedOut.close();

    const context = async viewport => {
      const ctx = await browser.newContext({viewport});
      await ctx.addCookies([{name: "u2-test", value: "owner", url: origin}]);
      return ctx;
    };
    const desktop = await context({width: 1440, height: 1000});
    const mobile = await context({width: 390, height: 844});
    const a = await desktop.newPage();
    const b = await mobile.newPage();
    const errors = [];
    a.on("pageerror", error => errors.push(error.message));
    b.on("pageerror", error => errors.push(error.message));
    const ready = page => page.locator("#development-mount .dev-toolbar").waitFor();
    const click = (page, action, id) => page.locator(`[data-dev="${action}"]${id === undefined ? "" : `[data-id="${id}"]`}`).first().click();
    const field = (page, path) => page.locator(`[data-field="${path}"]`);
    const save = async page => {
      await page.locator("#dev-form button[type=submit]").click();
      await page.locator("#dev-editor").waitFor({state: "detached"});
      await page.getByRole("status").filter({hasText: /已保存并读取云端|年度计划已同步到云端/}).waitFor();
    };
    const today = new Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit"}).format(new Date());
    legacyOnly = true;
    await a.goto(origin + "/#development");
    await a.getByText("年度计划与战略图暂不可用", {exact: true}).waitFor();
    assert.equal(await a.locator('[data-dev="add-plan"]').count(), 0);
    await click(a, "roadmap"); await a.getByRole("heading", {name: "个人发展路线"}).waitFor();
    legacyOnly = false;
    await a.goto(origin + "/#development"); await a.reload(); await ready(a);
    await click(a, "add-plan");
    await field(a, "title").fill("Synthetic Annual Plan");
    await field(a, "objective").fill("Synthetic objective");
    await field(a, "startDate").fill(today);
    await save(a);
    let snapshot = await tracker();
    const planId = snapshot.workspace.plans[0].id;
    await click(a, "strategy"); await click(a, "edit-strategy");
    await field(a, "northStar").fill("Synthetic north star");
    await field(a, "layers.0.title").fill("Foundation");
    await field(a, "layers.0.description").fill("Foundation detail");
    await click(a, "add-node", "0");
    await field(a, "layers.0.nodes.0.title").fill("Synthetic node");
    await field(a, "layers.0.nodes.0.description").fill("Node detail");
    await a.locator('[data-move-node="0:0"]').selectOption("1");
    await click(a, "add-node", "1");
    await field(a, "layers.1.nodes.1.title").fill("Second node");
    await click(a, "node-up", "1:1");
    await click(a, "layer-up", "1");
    await save(a);
    snapshot = await tracker();
    const firstNode = snapshot.workspace.strategies[0].layers[0].nodes[1];
    assert.equal(firstNode.title, "Synthetic node");
    assert.equal(firstNode.description, "Node detail");

    await click(a, "annual");
    const createAction = async (title, linked) => {
      await click(a, "add-action");
      await field(a, "title").fill(title);
      await field(a, "priority").selectOption("P0");
      await field(a, "scenario").fill("Synthetic scenario");
      await field(a, "implementation").fill("Synthetic implementation");
      await field(a, "firstStep").fill("Synthetic first step");
      await field(a, "firstStepDue").fill(today);
      await field(a, "dueDate").fill(today);
      await field(a, "acceptance.0").fill("Synthetic acceptance");
      await field(a, "notes").fill("Synthetic notes");
      if (linked) await a.locator(`[data-strategy-node="${firstNode.id}"]`).check();
      await click(a, "add-step");
      await field(a, "steps.0.title").fill("Synthetic checklist step");
      await field(a, "steps.0.dueDate").fill(today);
      await save(a);
    };
    await createAction("First action", true);
    await createAction("Second action", false);
    snapshot = await tracker();
    const first = snapshot.workspace.plans[0].actions[0];
    const second = snapshot.workspace.plans[0].actions[1];
    assert.equal(first.scenario, "Synthetic scenario");
    assert.equal(first.implementation, "Synthetic implementation");
    assert.deepEqual(first.strategyNodeIds, [firstNode.id]);
    await click(a, "edit-action", second.id); await field(a, "status").selectOption("completed");
    a.once("dialog", dialog => dialog.dismiss()); await a.locator("#dev-form button[type=submit]").click();
    assert.equal((await tracker()).workspace.plans[0].actions[1].status, "planned");
    a.once("dialog", dialog => dialog.accept()); await click(a, "cancel");
    await a.locator(`[data-drag-id="${second.id}"]`).dragTo(a.locator(`[data-drop-id="${first.id}"]`));
    await a.getByRole("status").filter({hasText: "已保存并读取云端"}).waitFor();
    assert.deepEqual((await tracker()).workspace.plans[0].actions.map(action => action.id), [second.id, first.id]);
    await click(a, "action-down", second.id);
    await a.getByRole("status").filter({hasText: "已保存并读取云端"}).waitFor();
    const moveUp = a.locator(`[data-dev="action-up"][data-id="${second.id}"]`);
    await moveUp.focus(); await moveUp.press("Enter");
    await a.locator("#dev-editor").waitFor({state: "detached"});
    await a.getByRole("status").filter({hasText: "已保存并读取云端"}).waitFor();
    assert.deepEqual((await tracker()).workspace.plans[0].actions.map(action => action.id), [second.id, first.id]);
    assert.equal(await a.evaluate(() => document.activeElement.dataset.id), second.id);
    await a.locator(`[data-step-action="${first.id}"]`).first().check();
    await a.locator("#dev-editor").waitFor({state: "detached"});
    await a.getByRole("status").filter({hasText: "已保存并读取云端"}).waitFor();
    assert.equal((await tracker()).workspace.plans[0].actions[1].steps[0].done, true);

    await b.goto(origin + "/#development"); await ready(b);
    assert.equal(await b.locator(`[data-step-action="${first.id}"]`).first().isChecked(), true);
    assert.equal(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    if (process.env.WORKSPACE_TEST_SCREENSHOTS) { await a.evaluate(() => window.scrollTo(0, 0)); await a.screenshot({path: join(process.env.WORKSPACE_TEST_SCREENSHOTS, "annual-desktop.png"), fullPage: true}); }
    await click(b, "strategy");
    assert.equal(await b.locator(`[data-dev="select-node"][data-id="${firstNode.id}"]`).count(), 1);
    await click(b, "select-node", firstNode.id);
    await b.getByText("First action", {exact: true}).waitFor();
    if (process.env.WORKSPACE_TEST_SCREENSHOTS) await b.screenshot({path: join(process.env.WORKSPACE_TEST_SCREENSHOTS, "strategy-mobile.png"), fullPage: true});
    await click(b, "annual");

    await click(a, "edit-action", first.id); await field(a, "notes").fill("Desktop draft after conflict");
    a.once("dialog", dialog => dialog.dismiss()); await click(a, "strategy");
    assert.equal(await field(a, "notes").inputValue(), "Desktop draft after conflict");
    await click(b, "edit-action", first.id); await field(b, "notes").fill("Mobile cloud update"); await save(b);
    await a.locator("#dev-form button[type=submit]").click();
    await a.getByText("云端版本已变化", {exact: true}).waitFor();
    assert.equal(await field(a, "notes").inputValue(), "Desktop draft after conflict");
    legacyOnly = true;
    await click(a, "review-latest");
    await a.getByText("年度计划与战略图暂不可用", {exact: true}).waitFor();
    legacyOnly = false;
    let discardPrompt = false;
    const dismissUnexpectedDialog = dialog => { discardPrompt = true; return dialog.dismiss(); };
    a.on("dialog", dismissUnexpectedDialog);
    try {
      await click(a, "refresh");
      assert.equal(discardPrompt, false, "Retrying a failed conflict read must not ask to discard the draft");
      await a.locator(".dev-conflict pre").filter({hasText: "Mobile cloud update"}).waitFor();
    } finally { a.off("dialog", dismissUnexpectedDialog); }
    assert.equal(await field(a, "notes").inputValue(), "Desktop draft after conflict");
    a.once("dialog", dialog => dialog.accept()); await click(a, "rebase"); await save(a);
    await b.reload(); await ready(b); await click(b, "edit-action", first.id);
    assert.equal(await field(b, "notes").inputValue(), "Desktop draft after conflict"); await click(b, "cancel");

    await click(a, "edit-action", first.id);
    await field(a, "notes").fill("Desktop notes after concurrent reorder");
    await click(b, "action-up", first.id);
    await b.locator("#dev-editor").waitFor({state: "detached"});
    await b.getByRole("status").filter({hasText: "已保存并读取云端"}).waitFor();
    assert.deepEqual((await tracker()).workspace.plans[0].actions.map(action => action.id), [first.id, second.id]);
    await a.locator("#dev-form button[type=submit]").click();
    await a.getByText("云端版本已变化", {exact: true}).waitFor();
    await click(a, "review-latest");
    await a.locator(".dev-conflict pre").waitFor();
    a.once("dialog", dialog => dialog.accept()); await click(a, "rebase"); await save(a);
    const reordered = (await tracker()).workspace.plans[0].actions;
    assert.deepEqual(reordered.map(action => action.id), [first.id, second.id]);
    assert.equal(reordered[0].notes, "Desktop notes after concurrent reorder");

    await a.locator('[data-action="nav"][data-value="daily"]').click();
    await a.locator('[name="title"]').fill("Synthetic evidence journal");
    await a.locator('[name="content"]').fill("Synthetic evidence");
    await a.locator('#journal-form button[type=submit]').click();
    await a.getByText("已同步到云端", {exact: false}).waitFor();
    await a.locator('[data-action="nav"][data-value="development"]').click(); await ready(a);
    await click(a, "action-links", first.id);
    await a.locator('[data-evidence^="journal:"]').check(); await save(a);
    await a.locator('[data-dev="open-evidence"]').first().click();
    await a.locator('#journal-form [name="title"]').waitFor();
    assert.equal(await a.locator('#journal-form [name="title"]').inputValue(), "Synthetic evidence journal");
    await a.locator('[data-action="nav"][data-value="development"]').click(); await ready(a);
    await click(a, "edit-action", first.id); await field(a, "status").selectOption("completed"); await save(a);
    assert.equal((await tracker()).workspace.plans[0].actions.find(action => action.id === first.id).status, "completed");
    assert.equal(await a.locator(".dev-completion strong").innerText(), "50%");
    await click(a, "archive-action", second.id);
    await a.locator("#dev-editor").waitFor({state: "detached"}); await a.getByRole("status").filter({hasText: "已保存并读取云端"}).waitFor();
    await a.locator('[data-filter="status"]').selectOption("archived");
    await click(a, "archive-action", second.id);
    await a.locator("#dev-editor").waitFor({state: "detached"}); await a.getByRole("status").filter({hasText: "已保存并读取云端"}).waitFor();
    assert.equal((await tracker()).workspace.plans[0].actions.find(action => action.id === second.id).status, "planned");

    const seed = {schemaVersion: 1, plan: {id: "synthetic-seed-plan", year: Number(today.slice(0, 4)) + 1, title: "Synthetic seed", objective: "Synthetic goal", actions: [{id: "synthetic-seed-action", title: "Imported action", priority: "P1", status: "planned", scenario: "Scenario", implementation: "Implementation", firstStep: "First step", firstStepDue: null, dueDate: null, acceptance: ["Acceptance"], notes: "", steps: [], strategyNodeIds: ["synthetic-seed-node"]}]}, strategy: {northStar: "Synthetic strategy", layers: [{id: "synthetic-seed-layer", title: "Layer", description: "", nodes: [{id: "synthetic-seed-node", title: "Node", description: ""}]}]}};
    const file = {name: "synthetic-seed.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(seed))};
    const before = (await tracker()).workspace.revision;
    await a.locator("#dev-seed-file").setInputFiles(file); await a.getByText("导入预览", {exact: true}).waitFor();
    assert.equal((await tracker()).workspace.revision, before);
    await save(a);
    const imported = (await tracker()).workspace;
    assert.equal(imported.plans.length, 2);
    await a.locator("#dev-seed-file").setInputFiles(file); await a.getByText("导入预览", {exact: true}).waitFor(); await save(a);
    assert.equal((await tracker()).workspace.revision, imported.revision);
    await a.locator("#dev-plan-select").selectOption(planId);
    await click(a, "edit-plan"); await field(a, "archived").check(); await save(a);
    assert.equal((await tracker()).workspace.plans.find(item => item.id === planId).archived, true);
    await click(a, "edit-plan"); await field(a, "archived").uncheck(); await save(a);
    assert.equal((await tracker()).workspace.plans.find(item => item.id === planId).archived, false);
    await click(a, "strategy"); await click(a, "edit-strategy");
    await click(a, "remove-node", "0:1"); await a.getByText(/节点仍被行动或记录引用/).waitFor();
    await click(a, "archive-node", "0:1"); await save(a);
    assert.equal((await tracker()).workspace.strategies.find(item => item.planId === planId).layers[0].nodes[1].archived, true);
    await a.locator('[data-action="logout"]').click(); await a.getByRole("button", {name: "使用 Google 登录"}).waitFor();
    assert.equal(await a.getByText("Synthetic Annual Plan", {exact: true}).count(), 0);
    assert.deepEqual(await a.evaluate(() => Object.keys(localStorage)), []);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    if (server) await new Promise(done => server.close(done));
    await mf.dispose();
  }
});
