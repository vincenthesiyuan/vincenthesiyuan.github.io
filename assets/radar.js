import {readIndex, saveEntry, deleteEntry, mergeIndex} from "./radar-index.js";

const liveFeed = "https://raw.githubusercontent.com/vincenthesiyuan/vincenthesiyuan.github.io/radar-data/radar-feed.json";
const catalogFile = new URL("../radar/sources.json", import.meta.url);
const sourceEditor = "https://github.com/vincenthesiyuan/vincenthesiyuan.github.io/edit/master/radar/sources.json";
const topics = {vision:"3D 视觉", simulation:"物理仿真", robotics:"机器人", grasping:"机械臂抓取", "industrial-ai":"工业 AI"};
const kinds = {company:"企业", researcher:"研究员", organization:"机构与开源组织", news:"资讯号"};
const sourceTypes = {x:"X", rss:"官网与资讯", github:"GitHub"};
const statuses = {watching:"跟踪中", paused:"已暂停"};
const date = new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Shanghai", year:"numeric", month:"2-digit", day:"2-digit"});
const time = new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Shanghai", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit"});
const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
const options = choices => Object.entries(choices).map(([id, label]) => `<option value="${id}">${label}</option>`).join("");
const tags = ids => ids.map(id => `<span class="route-tag">${escape(topics[id])}</span>`).join("");
const handleOf = entity => entity.sources?.find(source => source.type === "x")?.handle ?? "";
const normalized = value => value.trim().toLowerCase();

function https(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {}
  return "";
}

function link(url, label) {
  const href = https(url);
  return href ? `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${escape(label)} ↗</a>` : "";
}

function indexEntry(value) {
  const {id, name, kind, website, handle, status, notes, reference, createdAt, updatedAt} = value;
  if (!/^[a-z0-9-]{1,80}$/.test(id) || typeof name !== "string" || !name.trim() || name.length > 100 ||
      !Object.hasOwn(kinds, kind) || !Object.hasOwn(statuses, status) ||
      !Array.isArray(value.topics) || !value.topics.length || !value.topics.every(id => Object.hasOwn(topics, id)) ||
      typeof website !== "string" || website.length > 500 || (website && !https(website)) ||
      typeof handle !== "string" || !/^[a-zA-Z0-9_]{0,15}$/.test(handle) ||
      typeof notes !== "string" || notes.length > 2000 ||
      typeof reference !== "string" || reference.length > 500 || (reference && !https(reference)) ||
      typeof createdAt !== "string" || !Number.isFinite(Date.parse(createdAt)) ||
      typeof updatedAt !== "string" || !Number.isFinite(Date.parse(updatedAt))) {
    throw new Error("请检查名称、领域、HTTPS 链接和 X 用户名。");
  }
  return {id, name:name.trim(), kind, topics:[...new Set(value.topics)], website, handle, status, notes, reference,
    createdAt:new Date(createdAt).toISOString(), updatedAt:new Date(updatedAt).toISOString()};
}

function matchesEntity(entry, entity) {
  return entry.id === entity.id || (entry.kind === entity.kind && normalized(entry.name) === normalized(entity.name)) ||
    (entry.handle && entity.sources?.some(source => source.type === "x" && normalized(entry.handle) === normalized(source.handle)));
}

async function json(url) {
  const response = await fetch(url, {credentials:"omit", cache:"no-cache", signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export function createRadar() {
  const root = document.createElement("section");
  root.className = "radar";
  root.innerHTML = `
    <header class="page-heading">
      <h1>行业雷达</h1>
      <p>按北京时间查看研究员、企业、机构和资讯号的最新动态。</p>
    </header>
    <div class="radar-controls">
      <div class="radar-tabs" role="group" aria-label="雷达视图">
        <button type="button" data-tab="feed" aria-pressed="true">每日动态</button>
        <button type="button" data-tab="catalog" aria-pressed="false">来源目录</button>
        <button type="button" data-tab="index" aria-pressed="false">跟踪索引</button>
      </div>
      <button class="primary" type="button" data-radar="new" disabled>新增索引</button>
    </div>
    <div class="radar-filters">
      <label>搜索<input type="search" name="radar-query" placeholder="公司、研究员、动态标题"></label>
      <label>领域<select name="radar-topic"><option value="">全部领域</option>${options(topics)}</select></label>
      <label>对象类型<select name="radar-kind"><option value="">全部类型</option>${options(kinds)}</select></label>
      <label data-feed-only>来源<select name="radar-source"><option value="">全部来源</option>${options(sourceTypes)}</select></label>
      <label data-feed-only>日期（北京时间）<input type="date" name="radar-date"></label>
      <label class="radar-check" data-feed-only><input type="checkbox" name="radar-only">只看跟踪中</label>
    </div>
    <p class="radar-message" role="status" aria-live="polite"></p>
    <div class="radar-results"></div>
    <dialog class="radar-dialog" aria-labelledby="radar-dialog-title">
      <form id="radar-entry-form">
        <div class="radar-controls"><h2 id="radar-dialog-title">索引记录</h2><button class="quiet" type="button" data-radar="close">取消</button></div>
        <label class="field-label">名称<input required maxlength="100" name="entry-name"></label>
        <div class="radar-fields">
          <label class="field-label">对象类型<select name="entry-kind">${options(kinds)}</select></label>
          <label class="field-label">跟踪状态<select name="entry-status">${options(statuses)}</select></label>
        </div>
        <fieldset class="radar-topics"><legend>领域（至少选一项）</legend>
          ${Object.entries(topics).map(([id, label]) => `<label><input type="checkbox" name="entry-topics" value="${id}">${label}</label>`).join("")}
        </fieldset>
        <div class="radar-fields">
          <label class="field-label">官网<input type="url" maxlength="500" placeholder="https://" name="entry-website"></label>
          <label class="field-label">X 用户名<input maxlength="16" placeholder="@username" name="entry-handle"></label>
        </div>
        <label class="field-label">来源链接<input type="url" maxlength="500" placeholder="https://" name="entry-reference"></label>
        <label class="field-label">备注<textarea maxlength="2000" name="entry-notes"></textarea></label>
        <p class="radar-form-message" role="alert"></p>
        <button class="primary" type="submit">保存索引</button>
      </form>
    </dialog>`;

  const find = selector => root.querySelector(selector);
  const results = find(".radar-results");
  const message = find(".radar-message");
  const dialog = find("dialog");
  const form = find("form");
  const field = name => form.elements.namedItem("entry-" + name);
  const input = name => find(`[name="radar-${name}"]`);
  const state = {view:"feed", catalog:[], items:[], index:[], snapshot:null, loading:true, storage:false,
    pending:false, limit:30, entityId:"", editing:null};

  function filtered(entity, extra = "") {
    const query = normalized(input("query").value);
    return (!input("topic").value || entity.topics.includes(input("topic").value)) &&
      (!input("kind").value || entity.kind === input("kind").value) &&
      normalized([entity.name, entity.focus, entity.handle, entity.notes, handleOf(entity), extra].join(" ")).includes(query);
  }

  function followButton(entity, item) {
    const entry = state.index.find(entry => matchesEntity(entry, entity));
    if (entry) return `<button class="quiet" type="button" data-radar="edit" data-id="${escape(entry.id)}">编辑索引</button>`;
    return `<button class="quiet radar-follow" type="button" data-radar="follow" data-id="${escape(entity.id)}"${item ? ` data-source="${escape(item.url)}"` : ""}${state.storage ? "" : " disabled"}>＋ 加入跟踪</button>`;
  }

  function feed() {
    const {snapshot, items, loading, catalog, entityId} = state;
    const byId = new Map(catalog.map(entity => [entity.id, entity]));
    const following = catalog.filter(entity => state.index.some(entry => entry.status === "watching" && matchesEntity(entry, entity)));
    const followingIds = new Set(following.map(entity => entity.id));
    const onlyFollowing = input("only").checked;
    const sourceFilter = input("source").value;
    const visible = items.filter(item => {
      const entity = byId.get(item.entityId);
      return entity && (!entityId || entity.id === entityId) &&
        filtered(entity, [item.title, item.handle].join(" ")) &&
        (!sourceFilter || item.type === sourceFilter) &&
        (!input("date").value || date.format(new Date(item.publishedAt)) === input("date").value) &&
        (!onlyFollowing || followingIds.has(entity.id));
    });
    const sourceStates = Object.entries(snapshot?.sources ?? {});
    const failed = sourceStates.filter(([, status]) => status === "error");
    const xUnavailable = sourceStates.some(([key, status]) => key.startsWith("x:") && status === "unconfigured");
    const stale = snapshot && Date.now() - Date.parse(snapshot.checkedAt) > 36 * 3600_000;
    const health = snapshot
      ? `最近检查 ${time.format(new Date(snapshot.checkedAt))}（北京时间）${stale ? " · 快照超过 36 小时，以下是已有动态" : ""}${xUnavailable ? " · X 自动采集待配置" : ""}`
      : loading ? "正在读取动态…" : "每日采集快照暂不可用，仍可浏览来源目录。";
    const failures = failed.length ? `<details class="radar-health">
      <summary>${failed.length} 个来源本次读取失败</summary><ul>${failed.map(([key]) => `<li>${escape(key)}
      ${snapshot.lastSuccess?.[key] ? ` · 上次成功 ${time.format(new Date(snapshot.lastSuccess[key]))}` : ""}</li>`).join("")}</ul>
      </details>` : "";
    const selection = entityId ? `<button type="button" class="quiet" data-radar="clear-entity">清除对象筛选 · ${escape(byId.get(entityId)?.name)}</button>` : "";
    let previousDay = "";
    const cards = visible.slice(0, state.limit).map(item => {
      const entity = byId.get(item.entityId);
      const day = date.format(new Date(item.publishedAt));
      const heading = day === previousDay ? "" : `<h2 class="radar-day">${day}</h2>`;
      previousDay = day;
      return heading + `<article class="radar-card">
        <div class="radar-meta"><span>${escape(entity.name)} · ${escape(kinds[entity.kind])}${followingIds.has(entity.id) ? " · 跟踪中" : ""}</span><span>${escape(sourceTypes[item.type])} · ${time.format(new Date(item.publishedAt)).slice(11)}</span></div>
        <h3>${link(item.url, item.title)}</h3>
        <div class="radar-card-footer"><div class="route-tags">${tags(entity.topics)}</div>${followButton(entity, item)}</div>
      </article>`;
    }).join("");
    let empty = "当前筛选下没有动态。";
    if (!snapshot) empty = "";
    else if (sourceFilter === "x" && xUnavailable) empty = "X 原帖采集尚未配置，配置完成后会在这里显示。";
    else if (onlyFollowing && !followingIds.size) empty = "暂无已跟踪的自动采集来源。可以从来源目录加入跟踪。";
    else if (!items.length) empty = "本次快照没有采集到动态。可以查看上方的来源状态。";
    const retry = !snapshot && !loading ? '<button type="button" class="quiet" data-radar="refresh">重试读取</button>' : "";
    return `<p class="muted">${health}</p>${failures}${retry}${selection}${cards ||
      (loading || !empty ? "" : `<p class="radar-empty">${empty}</p>`)}${visible.length > state.limit
      ? '<button class="quiet radar-more" type="button" data-radar="more">加载更多动态</button>' : ""}`;
  }

  function catalog() {
    const cards = state.catalog.filter(entity => filtered(entity)).map(entity =>
      `<article class="radar-card"><div class="radar-meta"><span>${kinds[entity.kind]}</span></div>
      <h3>${link(entity.website, entity.name) || escape(entity.name)}</h3><p>${escape(entity.focus)}</p>
      <div class="radar-source-links">${entity.sources.map(source => ({
        x: () => link("https://x.com/" + source.handle, "@" + source.handle),
        github: () => link("https://github.com/" + source.repo, source.repo),
        rss: () => link(source.url, "RSS"),
      })[source.type]?.()).join("")}</div>
      <div class="radar-card-footer"><div class="route-tags">${tags(entity.topics)}</div>${followButton(entity)}</div>
      </article>`).join("");
    return `<p class="muted">自动采集的 X、RSS 和 GitHub 来源由 ${link(sourceEditor, "GitHub 来源清单")} 管理。</p>
      <div class="radar-catalog">${cards}</div>${cards ? "" : `<p class="radar-empty">${state.loading ? "正在读取来源…" : "没有匹配的来源。"}</p>`}`;
  }

  function index() {
    const rows = [...state.index].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).filter(entry => filtered(entry)).map(entry => {
      const entity = state.catalog.find(entity => matchesEntity(entry, entity));
      const latest = state.items.find(item => item.entityId === entity?.id);
      return `<tr>
        <td><strong>${escape(entry.name)}</strong><small>${kinds[entry.kind]} · ${statuses[entry.status]}</small></td>
        <td><div class="route-tags">${tags(entry.topics)}</div></td>
        <td class="radar-source-links">${link(entry.website, "官网")}${link(entry.handle && "https://x.com/" + entry.handle, "@" + entry.handle)}${link(entry.reference, "收录来源")}</td>
        <td>${latest ? link(latest.url, date.format(new Date(latest.publishedAt))) : entity ? "暂无动态" : entry.handle ? link(sourceEditor, "加入采集目录") : "手动跟踪"}</td>
        <td class="radar-notes">${escape(entry.notes) || "—"}</td>
        <td><div class="radar-row-actions">
          ${latest ? `<button class="quiet" type="button" data-radar="entity" data-id="${escape(entity.id)}">看动态</button>` : ""}
          <button class="quiet" type="button" data-radar="edit" data-id="${escape(entry.id)}">编辑</button>
          <button class="quiet danger-quiet" type="button" data-radar="delete" data-id="${escape(entry.id)}">移除</button>
        </div></td>
      </tr>`;
    }).join("");
    return `<div class="radar-index-tools">
      <p class="muted">索引与备注保存在当前浏览器。目录中的对象可自动关联新动态，自建对象可通过保存的链接手动跟踪。</p>
      <div class="radar-row-actions"><button class="quiet" type="button" data-radar="export"${state.index.length ? "" : " disabled"}>导出 JSON</button>
      <button class="quiet" type="button" data-radar="import"${state.storage ? "" : " disabled"}>导入 JSON</button>
      <input type="file" id="radar-import" accept=".json,application/json" hidden></div></div>
      ${rows ? `<div class="radar-table"><table><thead><tr><th>对象</th><th>领域</th><th>链接</th><th>最新动态</th><th>备注</th><th>操作</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : '<p class="radar-empty">暂无符合条件的索引。可从每日动态、来源目录收录，或新增一条记录。</p>'}`;
  }

  function render() {
    for (const button of root.querySelectorAll("[data-tab]")) button.setAttribute("aria-pressed", button.dataset.tab === state.view);
    for (const field of root.querySelectorAll("[data-feed-only]")) field.hidden = state.view !== "feed";
    find('[data-radar="new"]').disabled = !state.storage;
    results.innerHTML = {feed, catalog, index}[state.view]();
  }

  function openEntry(entry) {
    if (!state.storage) return;
    state.editing = entry;
    form.reset();
    for (const key of ["name", "kind", "status", "website", "handle", "reference", "notes"]) {
      if (entry) field(key).value = entry[key] ?? "";
    }
    for (const checkbox of form.querySelectorAll('[name="entry-topics"]')) checkbox.checked = !!entry?.topics.includes(checkbox.value);
    find(".radar-form-message").textContent = "";
    dialog.showModal();
    field("name").focus();
  }

  async function write(work, onSuccess, errorTarget = message) {
    if (!state.storage || state.pending) return;
    state.pending = true;
    try {
      await work();
      state.index = await readIndex();
      onSuccess();
      render();
    } catch (error) {
      errorTarget.textContent = error?.name === "Error" ? error.message : "索引无法保存，请检查浏览器存储权限。";
    } finally {
      state.pending = false;
    }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    event.stopPropagation();
    const value = name => field(name).value.trim();
    write(() => {
      const now = new Date().toISOString();
      const editing = state.editing;
      const entry = indexEntry({
        id:editing?.id ?? crypto.randomUUID(), name:value("name"), kind:value("kind"), status:value("status"),
        website:value("website"), handle:value("handle").replace(/^@/, ""), reference:value("reference"), notes:value("notes"),
        topics:new FormData(form).getAll("entry-topics"), createdAt:editing?.createdAt ?? now, updatedAt:now,
      });
      if (state.index.some(record => record.id !== entry.id && (
        (record.kind === entry.kind && normalized(record.name) === normalized(entry.name)) ||
        (entry.handle && normalized(record.handle) === normalized(entry.handle))
      ))) throw new Error("该对象已在跟踪索引中，可直接编辑原记录。");
      return saveEntry(entry);
    }, () => {
      dialog.close();
      message.textContent = "已保存索引。";
      state.view = "index";
      for (const name of ["query", "kind", "topic"]) input(name).value = "";
    }, find(".radar-form-message"));
  });

  root.addEventListener("click", event => {
    const button = event.target.closest("button[data-radar], button[data-tab]");
    if (!button) return;
    const {tab, radar, id, source} = button.dataset;
    if (tab) {
      state.view = tab;
      state.entityId = "";
      message.textContent = "";
      render();
      return;
    }
    const entry = state.index.find(entry => entry.id === id);
    switch (radar) {
      case "new": openEntry(); break;
      case "close": dialog.close(); break;
      case "edit": if (entry) openEntry(entry); break;
      case "follow": {
        const entity = state.catalog.find(entity => entity.id === id);
        if (!entity || state.index.some(entry => matchesEntity(entry, entity))) return;
        const now = new Date().toISOString();
        write(() => saveEntry(indexEntry({...entity, handle:handleOf(entity), status:"watching", notes:"",
          reference:source || "", createdAt:now, updatedAt:now})),
        () => { message.textContent = `已跟踪 ${entity.name}。`; });
        break;
      }
      case "delete":
        if (entry && confirm(`移除 ${entry.name} 的索引和备注？`)) {
          write(() => deleteEntry(entry.id), () => { message.textContent = "已移除索引。"; });
        }
        break;
      case "entity":
        state.view = "feed";
        state.entityId = id;
        for (const key of ["query", "kind", "topic", "date", "source"]) input(key).value = "";
        input("only").checked = false;
        render();
        break;
      case "clear-entity": state.entityId = ""; render(); break;
      case "refresh": void loadFeed(); break;
      case "more": state.limit += 30; render(); break;
      case "import": find("#radar-import").click(); break;
      case "export": {
        const url = URL.createObjectURL(new Blob([JSON.stringify({version:1, entries:state.index}, null, 2)], {type:"application/json"}));
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `viho-radar-${date.format(new Date())}.json`;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        break;
      }
    }
  });

  function applyFilters() {
    state.limit = 30;
    render();
  }
  input("query").addEventListener("input", applyFilters);
  root.addEventListener("change", event => {
    if (event.target.name?.startsWith("radar-")) applyFilters();
    const file = event.target.id === "radar-import" && event.target.files[0];
    if (!file) return;
    write(async () => {
      if (file.size > 5_000_000) throw new Error("索引文件超过 5 MB。");
      const backup = JSON.parse(await file.text());
      if (backup.version !== 1 || !Array.isArray(backup.entries)) throw new Error("无法识别索引文件版本。");
      await mergeIndex(backup.entries.map(indexEntry));
    }, () => { message.textContent = "已导入索引，保留每条记录的较新版本。"; });
    event.target.value = "";
  });

  readIndex().then(entries => {
    state.index = entries;
    state.storage = true;
    render();
  }).catch(() => { message.textContent = "浏览器存储不可用，仍可浏览动态和来源。"; });

  async function loadFeed() {
    state.loading = true;
    render();
    try {
      const snapshot = await json(liveFeed);
      if (snapshot.version !== 1 || !Number.isFinite(Date.parse(snapshot.checkedAt)) ||
          !Array.isArray(snapshot.entities) || !Array.isArray(snapshot.items)) throw new Error("Invalid feed");
      state.snapshot = snapshot;
      state.catalog = snapshot.entities;
      state.items = snapshot.items.filter(item => Object.hasOwn(sourceTypes, item.type) &&
        https(item.url) && Number.isFinite(Date.parse(item.publishedAt)));
    } catch {
      try { state.catalog = (await json(catalogFile)).entities; }
      catch { message.textContent = "来源目录暂时无法读取，请刷新页面重试。"; }
    } finally {
      state.loading = false;
      render();
    }
  }

  void loadFeed();
  return root;
}
