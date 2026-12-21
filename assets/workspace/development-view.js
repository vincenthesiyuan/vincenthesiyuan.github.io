import {actionQuarter, filterActions, nodeReferences, planProgress, priorities, statuses, weeklyItems, weekRange} from "./model.js";
import {button, check, esc, options, textArea, textField, timestamp} from "./ui.js";
import {evidenceList, linkEditor} from "./links.js";

const select = (label, path, value, choices) => `<label class="field-label">${esc(label)}<select data-field="${path}">${options(choices, value)}</select></label>`;
const statusTag = status => `<span class="dev-status" data-status="${esc(status)}">${esc(statuses[status] || status)}</span>`;
const dateText = date => date || "未安排";
const updated = record => `<span class="muted">版本 ${esc(record.revision)} · ${esc(timestamp(record.updatedAt) || "尚未更新")}</span>`;
const textBlock = (label, value) => `<div class="dev-detail"><strong>${esc(label)}</strong><p>${esc(value || "—")}</p></div>`;
const fieldRow = content => `<div class="dev-field-row">${content}</div>`;

function planForm(record) {
  return fieldRow(`<label class="field-label">年度<input type="number" data-field="year" min="2000" max="2100" required value="${esc(record.year)}"></label>${textField("计划标题", "title", record.title, 200, {required: true})}`) +
    textArea("年度目标", "objective", record.objective, 10000, 4, true) +
    fieldRow(textField("开始日期", "startDate", record.startDate, 10, {type: "date"}) + textField("结束日期", "endDate", record.endDate, 10, {type: "date"})) +
    check("归档该年度计划", "archived", record.archived);
}

function actionForm(record, strategy) {
  const nodes = strategy?.layers.flatMap(layer => layer.nodes.map(node => ({...node, layer: layer.title}))) || [];
  return textField("行动标题", "title", record.title, 200, {required: true}) +
    fieldRow(select("优先级", "priority", record.priority, priorities.map(value => [value, value])) +
      select("状态", "status", record.status, Object.entries(statuses))) +
    textArea("适用场景", "scenario", record.scenario, 10000, 3, true) +
    textArea("实施方式", "implementation", record.implementation, 10000, 4, true) +
    textArea("第一步", "firstStep", record.firstStep, 10000, 2, true) +
    fieldRow(textField("第一步截止日期", "firstStepDue", record.firstStepDue, 10, {type: "date"}) +
      textField("行动截止日期", "dueDate", record.dueDate, 10, {type: "date"})) +
    `<fieldset class="dev-fieldset"><legend>可衡量的验收标准</legend>${record.acceptance.map((item, i) =>
      `<div class="dev-repeat-item">${textArea(`验收标准 ${i + 1}`, `acceptance.${i}`, item, 10000, 2, true)}${button("移除", "remove-acceptance", i, "danger-quiet", record.acceptance.length === 1)}</div>`).join("")}
      ${button("添加验收标准", "add-acceptance", "", "quiet", record.acceptance.length >= 20)}</fieldset>
    <fieldset class="dev-fieldset"><legend>子任务清单</legend>${record.steps.map((step, i) => `<div class="dev-step-editor">
      <div class="dev-inline-row">${check(`子任务 ${i + 1} 已完成`, `steps.${i}.done`, step.done)}<div class="dev-controls">${button("上移", "step-up", i, "quiet micro", i === 0)}${button("下移", "step-down", i, "quiet micro", i === record.steps.length - 1)}${button("移除", "remove-step", i, "danger-quiet micro")}</div></div>
      ${fieldRow(textField("标题", `steps.${i}.title`, step.title, 200, {required: true}) + textField("截止日期", `steps.${i}.dueDate`, step.dueDate, 10, {type: "date"}))}</div>`).join("")}
      ${button("添加子任务", "add-step", "", "quiet", record.steps.length >= 100)}</fieldset>
    <fieldset class="dev-fieldset"><legend>关联战略节点</legend>${nodes.length ? nodes.map(node => `<label class="dev-check"><input type="checkbox" data-strategy-node="${esc(node.id)}" ${record.strategyNodeIds.includes(node.id) ? "checked" : ""}><span>${esc(node.title)} <small>${esc(node.layer)}${node.archived ? " · 已归档" : ""}</small></span></label>`).join("") : `<p class="muted">该计划尚无战略节点。</p>`}</fieldset>` +
    textArea("备注", "notes", record.notes, 10000, 3);
}

function strategyForm(record, plan, links) {
  return textArea("长期战略目标", "northStar", record.northStar, 10000, 4, true) +
    record.layers.map((layer, i) => `<fieldset class="dev-layer-editor"><legend>层级 ${i + 1}</legend>
      <div class="dev-controls">${button("上移层级", "layer-up", i, "quiet", i === 0)}${button("下移层级", "layer-down", i, "quiet", i === record.layers.length - 1)}${button("删除层级", "remove-layer", i, "danger-quiet")}</div>
      ${textField("层级标题", `layers.${i}.title`, layer.title, 200, {required: true})}${textArea("层级说明", `layers.${i}.description`, layer.description, 10000, 2)}
      ${layer.nodes.map((node, j) => {
        const references = nodeReferences(plan, links, node.id);
        return `<div class="dev-node-editor"><div class="dev-inline-row"><strong>节点 ${j + 1}${node.archived ? " · 已归档" : ""}</strong><div class="dev-controls">
          ${button("上移", "node-up", `${i}:${j}`, "quiet micro", j === 0)}${button("下移", "node-down", `${i}:${j}`, "quiet micro", j === layer.nodes.length - 1)}
          ${button(node.archived ? "恢复" : "归档", "archive-node", `${i}:${j}`, "quiet micro")}${button("删除", "remove-node", `${i}:${j}`, "danger-quiet micro")}</div></div>
          ${textField("节点标题", `layers.${i}.nodes.${j}.title`, node.title, 200, {required: true})}${textArea("节点说明", `layers.${i}.nodes.${j}.description`, node.description, 10000, 2)}
          <label class="field-label">移动到层级<select data-move-node="${i}:${j}">${options(record.layers.map((target, index) => [index, target.title || `层级 ${index + 1}`]), i)}</select></label>
          ${references.actions.length || references.links.length ? `<p class="muted">关联 ${references.actions.length} 个行动、${references.links.length} 条记录。可归档或先解除关联。</p>` : ""}</div>`;
      }).join("")}${button("添加节点", "add-node", i, "quiet", layer.nodes.length >= 100)}</fieldset>`).join("") +
    button("添加层级", "add-layer", "", "quiet", record.layers.length >= 12);
}

function strategyDiagram(strategy, {interactive = false, selected = ""} = {}) {
  return `<div class="dev-map" aria-label="战略层级图"><div class="dev-north-star"><span>长期战略目标</span><h3>${esc(strategy.northStar || "尚未填写")}</h3></div>
    <ol class="dev-map-layers">${[...strategy.layers].reverse().map(layer => `<li class="dev-map-layer">
      <div class="dev-layer-heading"><h3>${esc(layer.title || "未命名层级")}</h3>${layer.description ? `<p>${esc(layer.description)}</p>` : ""}</div>
      <div class="dev-map-nodes">${layer.nodes.length ? layer.nodes.map(node => interactive
        ? `<button type="button" class="dev-map-node ${selected === node.id ? "selected" : ""} ${node.archived ? "archived" : ""}" data-dev="select-node" data-id="${esc(node.id)}" aria-pressed="${selected === node.id}"><strong>${esc(node.title || "未命名节点")}</strong>${node.description ? `<span>${esc(node.description)}</span>` : ""}${node.archived ? `<small>已归档</small>` : ""}</button>`
        : `<div class="dev-map-node ${node.archived ? "archived" : ""}"><strong>${esc(node.title || "未命名节点")}</strong>${node.description ? `<span>${esc(node.description)}</span>` : ""}${node.archived ? `<small>已归档</small>` : ""}</div>`).join("") : `<span class="muted">暂无节点</span>`}</div></li>`).join("")}</ol></div>`;
}

function actionDetails(action, includeFirstStep = true) {
  return `${textBlock("场景", action.scenario)}${textBlock("实施方式", action.implementation)}${includeFirstStep ? textBlock("第一步", action.firstStep) : ""}
    <div class="dev-detail"><strong>验收标准</strong><ul>${action.acceptance.map(item => `<li>${esc(item)}</li>`).join("")}</ul></div>${textBlock("备注", action.notes)}`;
}

function seedPreview(record) {
  const {plan, strategy} = record;
  const nodes = new Map(strategy.layers.flatMap(layer => layer.nodes).map(node => [node.id, node.title]));
  return `<p class="dev-notice">请检查年度、行动和战略层级。确认后才会写入私人数据库。</p>
    <h3>${esc(plan.year)} · ${esc(plan.title)}</h3>${textBlock("年度目标", plan.objective)}
    <div class="dev-preview-actions">${plan.actions.map(action => `<details><summary>${esc(action.title)} · ${esc(action.priority)} · ${esc(statuses[action.status])}</summary>
      <p class="muted">第一步 ${esc(dateText(action.firstStepDue))} · 截止 ${esc(dateText(action.dueDate))}</p>${actionDetails(action)}
      <ul>${action.steps.map(step => `<li>${step.done ? "已完成" : "待完成"} · ${esc(step.title)} · ${esc(dateText(step.dueDate))}</li>`).join("")}</ul>
      <p class="muted">战略节点 ${action.strategyNodeIds.map(id => esc(nodes.get(id) || id)).join("、") || "无"}</p></details>`).join("")}</div><h3>战略图预览</h3>${strategyDiagram(strategy)}`;
}

function editor(state, plan, strategy) {
  const draft = state.draft;
  if (!draft) return "";
  const title = {plan: "编辑年度计划", action: "编辑行动", strategy: "编辑战略图", links: "关联证据", seed: "导入预览"}[draft.kind];
  let body = "";
  if (draft.kind === "plan") body = planForm(draft.record);
  if (draft.kind === "action") body = actionForm(draft.record, strategy);
  if (draft.kind === "strategy") body = `<details open class="dev-draft-map"><summary>战略图草稿预览</summary><div id="dev-strategy-preview">${strategyDiagram(draft.record)}</div></details>${strategyForm(draft.record, plan, state.workspace.links)}`;
  if (draft.kind === "links") body = linkEditor(state.workspace, state.logs, draft);
  if (draft.kind === "seed") body = seedPreview(draft.preview);
  const conflict = state.conflict ? `<div class="dev-conflict" role="alert"><strong>云端版本已变化</strong><p>草稿仍保留。读取最新记录后，可以放弃草稿或确认使用当前草稿继续编辑。</p>
    ${state.conflict.reviewed ? `<details open><summary>最新云端记录</summary><pre>${esc(JSON.stringify(state.conflict.remote, null, 2))}</pre></details>${button("确认采用最新版本号", "rebase", "", "quiet", !state.conflict.canRebase)}` : button("查看最新云端版本", "review-latest")}
    ${button("放弃草稿并重新读取", "discard-refresh", "", "danger-quiet")}</div>` : "";
  return `<section class="dev-editor" id="dev-editor" tabindex="-1" aria-label="${title}"><div class="dev-editor-head"><div><h2>${title}</h2>${draft.kind !== "seed" && draft.baseRevision ? `<span class="muted">基于版本 ${esc(draft.baseRevision)}</span>` : ""}</div><span class="state ${state.dirty ? "current" : ""}" id="dev-draft-status">${state.dirty ? "未保存" : "已保存"}</span></div>
    ${conflict}<form id="dev-form"><fieldset class="dev-form-fields" ${state.busy || state.needsRefresh ? "disabled" : ""}>${body}
      <div class="dev-edit-actions"><button type="submit" class="primary" ${state.conflict ? "disabled" : ""}>${state.busy ? "处理中…" : draft.kind === "seed" ? "确认导入" : "保存到云端"}</button>${button("取消", "cancel")}</div></fieldset></form></section>`;
}

function planSummary(plan) {
  const {counts, active, percent} = planProgress(plan.actions);
  return `<section class="dev-plan-heading"><div><div class="dev-inline-row"><span class="tag">${esc(plan.year)} 年度计划</span>${plan.archived ? `<span class="dev-status" data-status="archived">已归档</span>` : ""}</div>
    <h2>${esc(plan.title)}</h2><p>${esc(plan.objective)}</p><div class="dev-meta"><span>${esc(plan.startDate || "未设开始日期")} — ${esc(plan.endDate || "未设结束日期")}</span>${updated(plan)}</div></div>
    <div class="dev-completion"><strong>${percent === null ? "—" : `${percent}%`}</strong><span>${counts.completed} / ${active} 个有效行动完成</span>
    ${percent === null ? "" : `<progress value="${percent}" max="100" aria-label="年度计划完成率"></progress>`}</div></section>
    <div class="dev-counts">${Object.entries(statuses).map(([status, label]) => `<div><span>${label}</span><strong>${counts[status]}</strong></div>`).join("")}</div>`;
}

function weekView(plan, today) {
  const {start, end} = weekRange(today);
  const items = weeklyItems(plan.actions, today);
  return `<section class="dev-panel"><div class="dev-section-heading"><h2>本周第一步与子任务</h2><span class="muted">${start} 至 ${end}</span></div><div class="dev-week-list">${items.length ? items.map(item => `<div class="dev-week-item">${item.kind === "step" ? `<input type="checkbox" aria-label="完成 ${esc(item.title)}" data-step-action="${esc(item.actionId)}" data-step-id="${esc(item.stepId)}" ${item.done ? "checked" : ""}>` : `<span class="dev-week-marker ${item.done ? "done" : ""}" aria-hidden="true">${item.done ? "✓" : "·"}</span>`}
    <div><strong>${esc(item.title)}</strong><small>${esc(item.actionTitle)} · ${item.kind === "step" ? "子任务" : "第一步"} · ${esc(item.date)}</small></div>${button("查看行动", "edit-action", item.actionId, "quiet micro")}</div>`).join("") : `<p class="muted">本周没有已安排的第一步或子任务。</p>`}</div></section>`;
}

function actionCard(action, visible, workspace, logs, strategy) {
  const index = visible.findIndex(item => item.id === action.id);
  const nodes = strategy?.layers.flatMap(layer => layer.nodes).filter(node => action.strategyNodeIds.includes(node.id)) || [];
  const done = action.steps.filter(step => step.done).length;
  return `<article class="dev-action-card" data-drop-id="${esc(action.id)}"><div class="dev-action-head"><div class="dev-action-title"><span class="dev-grip" draggable="true" data-drag-id="${esc(action.id)}" aria-hidden="true">⠿</span><div><div class="dev-inline-row"><span class="dev-priority">${esc(action.priority)}</span>${statusTag(action.status)}</div><h3>${esc(action.title)}</h3></div></div><div class="dev-controls">${button("上移", "action-up", action.id, "quiet micro", index === 0)}${button("下移", "action-down", action.id, "quiet micro", index === visible.length - 1)}${button("编辑", "edit-action", action.id, "quiet")}</div></div>
    <div class="dev-card-dates"><span>第一步 ${esc(dateText(action.firstStepDue))}</span><span>截止 ${esc(dateText(action.dueDate))}</span><span>${actionQuarter(action) === "undated" ? "未排期" : `Q${actionQuarter(action)}`}</span></div>
    ${textBlock("第一步", action.firstStep)}
    <details class="dev-detail-toggle"><summary>场景、实施方式与验收标准</summary>${actionDetails(action, false)}</details>
    ${action.steps.length ? `<div class="dev-checklist"><div class="dev-inline-row"><strong>子任务</strong><span class="muted">${done}/${action.steps.length}</span></div>${action.steps.map(step => `<label class="dev-check"><input type="checkbox" data-step-action="${esc(action.id)}" data-step-id="${esc(step.id)}" ${step.done ? "checked" : ""}><span>${esc(step.title)}${step.dueDate ? `<small>${esc(step.dueDate)}</small>` : ""}</span></label>`).join("")}</div>` : ""}
    ${nodes.length ? `<div class="dev-chips">${nodes.map(node => button(node.title, "jump-node", node.id, "route-tag")).join("")}</div>` : ""}
    <div class="dev-card-evidence"><div class="dev-inline-row"><strong>关联证据</strong>${button("编辑关联", "action-links", action.id, "quiet micro")}</div>${evidenceList(workspace, logs, {type: "action", id: action.id})}</div>
    <div class="dev-card-foot">${updated(action)}${button(action.status === "archived" ? "恢复为待开始" : "归档行动", "archive-action", action.id, "danger-quiet micro")}</div></article>`;
}

function annualView(state, plan, strategy, today) {
  const visible = filterActions(plan.actions, state.filters);
  return planSummary(plan) + weekView(plan, today) + `<section class="dev-actions-section"><div class="dev-section-heading"><h2>年度行动</h2>${button("新增行动", "add-action", "", "primary", plan.actions.length >= 100)}</div>
    <div class="dev-filters"><label class="filter">状态<select data-filter="status">${options([["active", "未归档"], ["all", "所有状态"], ...Object.entries(statuses)], state.filters.status)}</select></label>
    <label class="filter">季度<select data-filter="quarter">${options([["all", "全部季度"], ...[1, 2, 3, 4].map(q => [q, `Q${q}`]), ["undated", "未排期"]], state.filters.quarter)}</select></label>
    <label class="filter">优先级<select data-filter="priority">${options([["all", "全部优先级"], ...priorities.map(p => [p, p])], state.filters.priority)}</select></label>
    ${button("重置筛选", "reset-filters")}</div>
    <div class="dev-action-list">${visible.map(action => actionCard(action, visible, state.workspace, state.logs, strategy)).join("") || `<div class="empty dev-panel"><h3>${plan.actions.length ? "没有匹配的行动" : "尚无行动"}</h3><p>${plan.actions.length ? "调整筛选条件查看其他行动。" : "新建行动并填写第一步和验收标准。"}</p></div>`}</div></section>`;
}

function strategyView(state, plan, strategy) {
  if (!strategy) return `<section class="dev-panel empty"><h3>尚未创建战略图</h3><p>设置长期目标，再按层级添加节点。</p>${button("创建战略图", "edit-strategy", "", "primary")}</section>`;
  const node = strategy.layers.flatMap(layer => layer.nodes).find(node => node.id === state.nodeId);
  const refs = node ? nodeReferences(plan, state.workspace.links, node.id) : null;
  return `<div class="dev-section-heading"><div><h2>战略图</h2>${updated(strategy)}</div>${button("编辑战略图", "edit-strategy", "", "primary")}</div>${strategyDiagram(strategy, {interactive: true, selected: state.nodeId})}
    ${node ? `<section class="dev-panel dev-node-detail" id="dev-node-detail"><div class="dev-section-heading"><h2>${esc(node.title)}</h2>${node.archived ? `<span class="tag">已归档</span>` : ""}</div>${textBlock("节点说明", node.description)}<h3>关联行动</h3>${refs.actions.length ? `<ul class="dev-evidence-list">${refs.actions.map(action => `<li>${statusTag(action.status)}${button(action.title, "edit-action", action.id, "dev-text-link")}</li>`).join("")}</ul>` : `<p class="muted">暂无关联行动。</p>`}<div class="dev-inline-row"><h3>关联记录</h3>${button("编辑关联", "node-links", node.id)}</div>${evidenceList(state.workspace, state.logs, {type: "strategyNode", id: node.id})}</section>` : ""}`;
}

function evidencePreview(record) {
  if (!record) return "";
  return `<section class="dev-panel dev-record-preview"><div class="dev-section-heading"><h2>${esc(record.title)}</h2>${button("关闭", "close-preview")}</div><p class="muted">${esc(record.kind)} · ${esc(record.date || "")} · ${esc(record.status)}</p>${textBlock("内容", record.contentMd)}${record.metadata ? `<details><summary>记录详情</summary><pre>${esc(JSON.stringify(record.metadata, null, 2))}</pre></details>` : ""}</section>`;
}

export function renderDevelopment(state, today) {
  const plans = state.workspace?.plans || [];
  const plan = plans.find(plan => plan.id === state.planId);
  const strategy = state.workspace?.strategies.find(strategy => strategy.planId === plan?.id);
  const tabs = [["annual", "年度计划"], ["strategy", "战略图"]].map(([tab, label]) => `<button type="button" data-dev="${tab}" data-id="" class="dev-tab ${state.tab === tab ? "selected" : ""}" aria-pressed="${state.tab === tab}">${label}</button>`).join("");
  const heading = `<div class="page-heading dev-page-heading"><div><div class="eyebrow">PERSONAL DEVELOPMENT</div><h1>个人发展</h1></div><div class="dev-tabs" role="group" aria-label="个人发展模块">${tabs}${button("职业发展路线", "roadmap", "", "dev-tab")}</div></div>`;
  const message = state.error ? `<div class="dev-error" role="alert">${esc(state.error)}</div>` : state.notice ? `<div class="dev-notice" role="status">${esc(state.notice)}</div>` : "";
  if (!state.workspace) return heading + message + `<section class="dev-panel empty"><h3>年度计划与战略图暂不可用</h3><p>当前云端服务尚未提供工作区数据。已有职业发展路线和日志仍可使用。</p>${state.dirty ? `<p>未保存的草稿仍保留在此会话中。重新读取云端后可继续核对。</p>` : ""}${button("重新读取云端", "refresh", "", "primary", state.busy)}</section>`;
  const toolbar = `<div class="dev-toolbar"><label>选择年度<select id="dev-plan-select" aria-label="选择年度" ${state.busy ? "disabled" : ""}>${options(plans.length ? [...plans].sort((a, b) => b.year - a.year).map(plan => [plan.id, `${plan.year} 年${plan.archived ? "（已归档）" : ""}`]) : [["", "暂无计划"]], state.planId)}</select></label><div class="dev-controls">${button("新建年度计划", "add-plan", "", "primary", state.busy)}${plan ? button("编辑计划信息", "edit-plan", "", "quiet", state.busy) : ""}<label class="dev-file-button quiet">导入计划 JSON<input type="file" id="dev-seed-file" accept="application/json,.json" ${state.busy ? "disabled" : ""}></label>${button("刷新", "refresh", "", "quiet", state.busy)}</div></div>`;
  const body = plan ? state.tab === "annual" ? annualView(state, plan, strategy, today) : strategyView(state, plan, strategy) : `<section class="dev-panel empty"><h3>创建你的第一个年度计划</h3><p>新建空计划，或导入已准备的私人 JSON 文件。</p>${button("新建计划", "add-plan", "", "primary", state.busy)}</section>`;
  return heading + toolbar + message + (state.needsRefresh ? `<div class="dev-conflict" role="alert">云端写入已确认，请重新读取最新记录后继续编辑。${button("重新读取", "refresh", "", "primary")}</div>` : "") + editor(state, plan, strategy) + evidencePreview(state.preview) + body;
}

export {strategyDiagram};
