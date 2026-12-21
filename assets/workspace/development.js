import {actionInput, evidenceRecords, filterActions, hasEvidence, moveItem, newAction, newLayer, newNode, newPlan, newStep,
  newStrategy, nodeReferences, planInput, refKey, requestLimit, sameRef, strategyInput, validateDraft} from "./model.js";
import {renderDevelopment, strategyDiagram} from "./development-view.js";

const initialFilters = () => ({status: "active", quarter: "all", priority: "all"});
const bytes = value => new TextEncoder().encode(JSON.stringify(value)).byteLength;

export function createDevelopment({request, refresh, dateLocal, openJournal, openRoadmap}) {
  const root = document.createElement("div");
  root.className = "dev-workspace";
  const state = {workspace: null, logs: [], planId: "", tab: "annual", nodeId: "", filters: initialFilters(),
    draft: null, dirty: false, busy: false, error: "", notice: "", conflict: null, needsRefresh: false, preview: null};
  let disposed = false;
  let draggedAction = "";
  let focusedControl = null;

  const plan = () => state.workspace?.plans.find(item => item.id === state.planId);
  const strategy = () => state.workspace?.strategies.find(item => item.planId === state.planId);
  const action = id => plan()?.actions.find(item => item.id === id);

  function render() {
    if (disposed) return;
    const focused = document.activeElement;
    if (root.contains(focused)) {
      focusedControl = focused.dataset.dev ? {dev: focused.dataset.dev, id: focused.dataset.id} :
        focused.dataset.field ? {field: focused.dataset.field} : focused.dataset.filter ? {filter: focused.dataset.filter} : null;
    }
    root.innerHTML = renderDevelopment(state, dateLocal());
    root.setAttribute("aria-busy", String(state.busy));
    if (state.busy) root.querySelectorAll("button, input, select, textarea").forEach(control => { control.disabled = true; });
    else if (focusedControl) {
      const controls = [...root.querySelectorAll("[data-dev],[data-field],[data-filter]")];
      const next = controls.find(control => !control.disabled && Object.entries(focusedControl).every(([key, value]) => control.dataset[key] === value));
      const fallback = focusedControl.dev?.startsWith("action-") ? controls.find(control => control.dataset.dev === "edit-action" && control.dataset.id === focusedControl.id) : undefined;
      (next || fallback)?.focus({preventScroll: true});
      focusedControl = null;
    }
  }

  function update({workspace, logs, error = ""}) {
    if (disposed) return;
    state.workspace = workspace;
    state.logs = logs;
    if (error) state.error = error;
    if (!plan() && workspace?.plans.length) {
      const year = Number(dateLocal().slice(0, 4));
      const ordered = [...workspace.plans].sort((a, b) => b.year - a.year);
      state.planId = (ordered.find(item => item.year === year && !item.archived) || ordered.find(item => !item.archived) || ordered[0]).id;
    }
    if (workspace && !workspace.plans.length) state.planId = "";
    render();
  }

  function discard() {
    state.draft = null;
    state.dirty = false;
    state.conflict = null;
    state.preview = null;
  }

  function canLeave() {
    if (state.busy) return false;
    if (state.dirty && !confirm("当前编辑尚未保存，确定放弃草稿吗？")) return false;
    discard();
    return true;
  }

  function focusEditor() { root.querySelector("#dev-editor")?.focus(); }

  function begin(draft, dirty = false, focus = true) {
    if (state.needsRefresh || !canLeave()) { render(); return false; }
    Object.assign(state, {draft, dirty, error: "", notice: "", conflict: null});
    render();
    if (focus) focusEditor();
    return true;
  }

  function markDirty(repaint = false) {
    state.dirty = true;
    state.notice = "";
    if (!state.conflict) {
      state.error = "";
      root.querySelector(".dev-error")?.remove();
    }
    root.querySelector(".dev-notice[role=status]")?.remove();
    if (repaint) { render(); return; }
    const badge = root.querySelector("#dev-draft-status");
    if (badge) { badge.textContent = "未保存"; badge.className = "state current"; }
    const preview = root.querySelector("#dev-strategy-preview");
    if (preview && state.draft?.kind === "strategy") preview.innerHTML = strategyDiagram(state.draft.record);
  }

  function editPlan(existing) {
    const used = new Set(state.workspace.plans.map(item => item.year));
    let year = Number(dateLocal().slice(0, 4));
    while (used.has(year) && year < 2100) year++;
    if (used.has(year)) { year = 2000; while (used.has(year) && year < 2100) year++; }
    begin({kind: "plan", record: existing ? planInput(existing) : newPlan(year), baseRevision: existing?.revision || 0}, !existing);
  }

  function actionDraft(existing, position) {
    const currentPlan = plan();
    const currentPosition = existing ? currentPlan.actions.indexOf(existing) : currentPlan.actions.length;
    const move = position === undefined ? null : {targetId: currentPlan.actions[position].id, after: position > currentPosition};
    return {kind: "action", planId: currentPlan.id, record: existing ? actionInput(existing) : newAction(),
      baseRevision: existing?.revision || 0, planRevision: currentPlan.revision, position: position ?? currentPosition, move};
  }

  function editAction(id) {
    const existing = action(id);
    const draft = actionDraft(existing);
    if (begin(draft, !existing)) { state.tab = "annual"; render(); focusEditor(); }
  }

  function editStrategy() {
    const current = strategy();
    begin({kind: "strategy", planId: plan().id, record: current ? strategyInput(current) : newStrategy(), baseRevision: current?.revision || 0}, !current);
  }

  function editLinks(source) {
    begin({kind: "links", source, targets: state.workspace.links.filter(link => sameRef(link.source, source)).map(link => structuredClone(link.target)),
      baseRevision: state.workspace.revision});
  }

  async function readCloud() {
    const data = await refresh();
    if (disposed) return null;
    update(data);
    if (data.error) throw new Error(data.error);
    return data.workspace;
  }

  async function refreshData({keepDraft = false} = {}) {
    if (state.busy || (!keepDraft && !canLeave())) return;
    state.busy = true;
    state.error = "";
    state.notice = "";
    render();
    try {
      const workspace = await readCloud();
      if (disposed) return;
      if (!workspace) throw new Error("当前云端工作区仍不可用。");
      state.needsRefresh = false;
      state.notice = "已读取云端最新记录。";
    } catch (error) { state.error = error.message; }
    finally { state.busy = false; render(); }
  }

  async function write(payload, selectedPlanId) {
    if (state.busy || state.needsRefresh || state.conflict) return;
    if (bytes(payload) > requestLimit) { state.error = "请求超过 180 KB，请减少内容后重试。"; render(); return; }
    state.busy = true;
    state.error = "";
    state.notice = "";
    render();
    let acknowledged = false;
    try {
      const result = await request(payload);
      if (disposed) return;
      if (!Number.isSafeInteger(result?.revision) || !Object.hasOwn(result, "record")) throw new Error("未收到有效的保存确认，请重新读取云端记录。");
      acknowledged = true;
      discard();
      if (selectedPlanId) state.planId = selectedPlanId;
      const workspace = await readCloud();
      if (disposed) return;
      if (!workspace || workspace.revision < result.revision) throw new Error("云端最新记录暂无法读取。");
      state.notice = payload.action === "workspace.importSeed" ? "年度计划已同步到云端。" : "已保存并读取云端最新记录。";
    } catch (error) {
      if (disposed) return;
      if (acknowledged) {
        state.needsRefresh = true;
        state.error = error.message;
      } else if (error.status === 409) {
        state.conflict = {reviewed: false};
        state.error = "云端记录已更新，当前草稿尚未写入。";
      } else state.error = error.message || "保存失败，请重试。";
    } finally { state.busy = false; render(); }
  }

  function saveDraft() {
    const draft = state.draft;
    if (!draft || state.busy || state.conflict || state.needsRefresh) return;
    const invalid = validateDraft(draft.kind, draft.record, state.workspace.plans);
    if (invalid) { state.error = invalid; render(); focusEditor(); return; }
    const expectedRevision = draft.baseRevision;
    switch (draft.kind) {
      case "plan": return write({action: "workspace.savePlan", expectedRevision, plan: draft.record}, draft.record.id);
      case "action": {
        const completing = draft.record.status === "completed" && action(draft.record.id)?.status !== "completed";
        const withoutEvidence = completing && !hasEvidence(state.workspace, state.logs, draft.record.id);
        if (withoutEvidence && !confirm("该行动没有可核实的关联证据，确认标记为已完成吗？")) return;
        return write({action: "workspace.saveAction", expectedRevision, expectedPlanRevision: draft.planRevision,
          planId: draft.planId, record: draft.record, position: draft.position, confirmWithoutEvidence: withoutEvidence});
      }
      case "strategy": return write({action: "workspace.saveStrategy", expectedRevision, planId: draft.planId, strategy: draft.record});
      case "links": return write({action: "workspace.saveLinks", expectedRevision, source: draft.source, targets: draft.targets});
      case "seed": return write({action: "workspace.importSeed", expectedRevision, mode: "commit", seed: draft.seed}, draft.preview.plan.id);
    }
  }

  function quickAction(id, modify, position) {
    const existing = action(id);
    if (!existing) return;
    const draft = actionDraft(existing, position);
    modify(draft.record);
    if (begin(draft, true, false)) void saveDraft();
  }

  function moveAction(id, to) {
    const index = plan().actions.findIndex(item => item.id === id);
    if (index === to || to < 0 || to >= plan().actions.length) return;
    quickAction(id, () => {}, to);
  }

  async function previewSeed(seed) {
    if (state.busy) return;
    const payload = {action: "workspace.importSeed", mode: "preview", expectedRevision: state.workspace.revision, seed};
    if (bytes(payload) > requestLimit) { state.error = "导入请求超过 180 KB，请减少内容。"; render(); return; }
    state.busy = true;
    state.error = "";
    render();
    try {
      const result = await request(payload);
      if (disposed) return;
      if (!result?.record?.plan || !result.record.strategy || !Number.isSafeInteger(result.revision)) throw new Error("未收到有效的种子预览。");
      state.draft = {kind: "seed", seed, preview: result.record, baseRevision: result.revision};
      state.dirty = true;
      state.conflict = null;
      state.notice = "已验证导入内容，等待确认。";
    } catch (error) { state.error = error.message; }
    finally { state.busy = false; render(); if (state.draft?.kind === "seed") focusEditor(); }
  }

  async function importFile(file) {
    if (!file || state.busy || state.needsRefresh || !canLeave()) { render(); return; }
    state.busy = true;
    render();
    try {
      if (file.size > requestLimit) throw new Error("JSON 文件超过 180 KB。");
      const input = JSON.parse(await file.text());
      if (disposed) return;
      if (input?.schemaVersion !== 1 || !input.plan || !input.strategy) throw new Error("请选择符合年度计划 Seed v1 的 JSON 文件。");
      state.busy = false;
      await previewSeed(input);
    } catch (error) { state.error = error instanceof SyntaxError ? "无法解析 JSON 文件。" : error.message; }
    finally { state.busy = false; render(); if (state.draft?.kind === "seed") focusEditor(); }
  }

  function latestFor(draft) {
    if (draft.kind === "plan") return state.workspace.plans.find(item => item.id === draft.record.id) || null;
    if (draft.kind === "action") return state.workspace.plans.find(item => item.id === draft.planId)?.actions.find(item => item.id === draft.record.id) || null;
    if (draft.kind === "strategy") return state.workspace.strategies.find(item => item.planId === draft.planId) || null;
    if (draft.kind === "links") return state.workspace.links.filter(link => sameRef(link.source, draft.source));
    if (draft.kind === "seed") return state.workspace.plans.find(item => item.id === draft.seed.plan.id || item.year === draft.seed.plan.year) || null;
    return null;
  }

  async function reviewLatest() {
    if (state.busy || !state.draft) return;
    await refreshData({keepDraft: true});
    if (disposed || !state.workspace || state.error) return;
    const draft = state.draft;
    const remote = latestFor(draft);
    const parent = !draft.planId || state.workspace.plans.some(item => item.id === draft.planId);
    state.conflict = {reviewed: true, remote, canRebase: parent && (remote !== null || draft.baseRevision === 0 || draft.kind === "seed")};
    render();
    focusEditor();
  }

  function rebase() {
    const draft = state.draft;
    if (!state.conflict?.canRebase || !confirm("确认保留当前草稿并采用最新云端版本号？保存前请核对差异。")) return;
    if (draft.kind === "seed") { void previewSeed(draft.seed); return; }
    const remote = latestFor(draft);
    draft.baseRevision = draft.kind === "links" ? state.workspace.revision : remote?.revision || 0;
    if (draft.kind === "action") {
      const parent = state.workspace.plans.find(item => item.id === draft.planId);
      draft.planRevision = parent.revision;
      draft.position = remote ? parent.actions.indexOf(remote) : parent.actions.length;
      if (draft.move) {
        const remaining = parent.actions.filter(item => item.id !== draft.record.id);
        const targetPosition = remaining.findIndex(item => item.id === draft.move.targetId);
        if (targetPosition !== -1) draft.position = targetPosition + Number(draft.move.after);
      }
    }
    state.conflict = null;
    state.error = "";
    state.notice = "已采用最新版本号，草稿仍需手动保存。";
    state.dirty = true;
    render();
    focusEditor();
  }

  function setTab(tab) {
    if (tab === state.tab) return;
    if (!canLeave()) return;
    state.tab = tab;
    state.error = "";
    render();
  }

  function setField(control) {
    const target = state.draft?.record;
    if (!target || !control.dataset.field || !root.contains(control) || state.busy) return;
    const path = control.dataset.field.split(".");
    const object = path.slice(0, -1).reduce((parent, key) => parent[key], target);
    const value = control.type === "checkbox" ? control.checked : control.type === "number" ? control.valueAsNumber : control.type === "date" ? control.value || null : control.value;
    object[path.at(-1)] = value;
    markDirty();
  }

  function changeDraft(actionName, id) {
    const record = state.draft?.record;
    if (!record) return;
    const index = Number(id);
    const [layerIndex, nodeIndex] = id.split(":").map(Number);
    if (actionName.startsWith("layer-") || actionName === "remove-layer") {
      const layer = record.layers[index];
      if (!layer) return;
      if (actionName === "remove-layer") {
        if (layer.nodes.some(node => referenced(node.id))) return removalError();
        if (layer.nodes.length && !confirm("删除此层级及其中的节点？")) return;
        record.layers.splice(index, 1);
      } else moveItem(record.layers, index, index + (actionName === "layer-up" ? -1 : 1));
    } else if (["node-up", "node-down", "archive-node", "remove-node"].includes(actionName)) {
      const nodes = record.layers[layerIndex].nodes;
      const node = nodes[nodeIndex];
      if (actionName === "remove-node") {
        if (referenced(node.id)) return removalError();
        nodes.splice(nodeIndex, 1);
      } else if (actionName === "archive-node") node.archived = !node.archived;
      else moveItem(nodes, nodeIndex, nodeIndex + (actionName === "node-up" ? -1 : 1));
    } else {
      switch (actionName) {
        case "add-acceptance": record.acceptance.push(""); break;
        case "remove-acceptance": record.acceptance.splice(index, 1); break;
        case "add-step": record.steps.push(newStep()); break;
        case "remove-step": record.steps.splice(index, 1); break;
        case "step-up": moveItem(record.steps, index, index - 1); break;
        case "step-down": moveItem(record.steps, index, index + 1); break;
        case "add-layer": record.layers.push(newLayer()); break;
        case "add-node": record.layers[index].nodes.push(newNode()); break;
        default: return;
      }
    }
    markDirty(true);
  }

  function referenced(id) {
    const refs = nodeReferences(plan(), state.workspace.links, id);
    return refs.actions.length || refs.links.length;
  }
  function removalError() { state.error = "节点仍被行动或记录引用，请先解除关联，或将节点归档。"; render(); }

  root.addEventListener("input", event => setField(event.target));
  root.addEventListener("change", event => {
    const control = event.target;
    if (state.busy || !root.contains(control)) return;
    if (control.id === "dev-seed-file") { void importFile(control.files[0]); return; }
    if (control.id === "dev-plan-select") {
      if (canLeave()) { state.planId = control.value; state.nodeId = ""; state.filters = initialFilters(); state.error = ""; }
      render(); return;
    }
    if (control.dataset.filter) { state.filters[control.dataset.filter] = control.value; render(); return; }
    if (control.dataset.strategyNode && state.draft?.kind === "action") {
      const ids = state.draft.record.strategyNodeIds.filter(id => id !== control.dataset.strategyNode);
      if (control.checked) ids.push(control.dataset.strategyNode);
      state.draft.record.strategyNodeIds = ids;
      markDirty(); return;
    }
    if (control.dataset.evidence && state.draft?.kind === "links") {
      const record = evidenceRecords(state.workspace, state.logs).find(record => refKey(record) === control.dataset.evidence);
      if (!record) return;
      state.draft.targets = state.draft.targets.filter(ref => refKey(ref) !== control.dataset.evidence);
      if (control.checked) state.draft.targets.push({type: record.type, id: record.id});
      markDirty(); return;
    }
    if (control.dataset.moveNode && state.draft?.kind === "strategy") {
      const [from, index] = control.dataset.moveNode.split(":").map(Number);
      const to = Number(control.value);
      const layers = state.draft.record.layers;
      if (from !== to && layers[to].nodes.length < 100) { layers[to].nodes.push(...layers[from].nodes.splice(index, 1)); markDirty(true); }
      else render();
      return;
    }
    if (control.dataset.stepAction) quickAction(control.dataset.stepAction, record => {
      const step = record.steps.find(step => step.id === control.dataset.stepId);
      if (step) step.done = control.checked;
    });
  });

  root.addEventListener("submit", event => {
    event.preventDefault();
    if (event.target.id === "dev-form") void saveDraft();
  });

  root.addEventListener("click", event => {
    const control = event.target.closest("[data-dev]");
    if (!control || state.busy) return;
    const {dev: command, id} = control.dataset;
    switch (command) {
      case "annual": case "strategy": setTab(command); break;
      case "roadmap": openRoadmap(); break;
      case "refresh":
        if (!state.workspace && state.conflict) void reviewLatest();
        else void refreshData();
        break;
      case "add-plan": editPlan(null); break;
      case "edit-plan": editPlan(plan()); break;
      case "add-action": editAction(""); break;
      case "edit-action": editAction(id); break;
      case "action-up": case "action-down": {
        const visible = filterActions(plan().actions, state.filters);
        const target = visible[visible.findIndex(item => item.id === id) + (command === "action-up" ? -1 : 1)];
        if (target) moveAction(id, plan().actions.indexOf(target));
        break;
      }
      case "archive-action": quickAction(id, record => { record.status = record.status === "archived" ? "planned" : "archived"; }); break;
      case "edit-strategy": editStrategy(); break;
      case "select-node": state.nodeId = id; render(); break;
      case "jump-node": if (canLeave()) { state.tab = "strategy"; state.nodeId = id; render(); root.querySelector("#dev-node-detail")?.scrollIntoView({block: "nearest"}); } break;
      case "action-links": editLinks({type: "action", id}); break;
      case "node-links": editLinks({type: "strategyNode", id}); break;
      case "remove-ref": state.draft.targets = state.draft.targets.filter(ref => refKey(ref) !== id); markDirty(true); break;
      case "open-evidence": {
        const evidence = evidenceRecords(state.workspace, state.logs).find(record => refKey(record) === id);
        if (evidence?.type === "journal") openJournal(evidence.record.kind, evidence.record.period);
        else if (evidence) { state.preview = evidence.record; render(); root.querySelector(".dev-record-preview")?.scrollIntoView({block: "nearest"}); }
        break;
      }
      case "close-preview": state.preview = null; render(); break;
      case "reset-filters": state.filters = initialFilters(); render(); break;
      case "cancel": if (canLeave()) { state.error = ""; render(); } break;
      case "discard-refresh": if (canLeave()) void refreshData(); break;
      case "review-latest": void reviewLatest(); break;
      case "rebase": rebase(); break;
      default: changeDraft(command, id);
    }
  });

  root.addEventListener("dragstart", event => {
    const handle = event.target.closest("[data-drag-id]");
    if (!handle || state.busy || state.needsRefresh) return;
    draggedAction = handle.dataset.dragId;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", draggedAction);
  });
  root.addEventListener("dragover", event => {
    const card = event.target.closest("[data-drop-id]");
    if (draggedAction && card) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; card.classList.add("dev-drop-target"); }
  });
  root.addEventListener("dragleave", event => {
    const card = event.target.closest("[data-drop-id]");
    if (card && !card.contains(event.relatedTarget)) card.classList.remove("dev-drop-target");
  });
  root.addEventListener("drop", event => {
    const card = event.target.closest("[data-drop-id]");
    if (draggedAction && card) {
      event.preventDefault();
      moveAction(draggedAction, plan().actions.findIndex(item => item.id === card.dataset.dropId));
    }
    draggedAction = "";
    root.querySelectorAll(".dev-drop-target").forEach(card => card.classList.remove("dev-drop-target"));
  });
  root.addEventListener("dragend", () => {
    draggedAction = "";
    root.querySelectorAll(".dev-drop-target").forEach(card => card.classList.remove("dev-drop-target"));
  });

  return {root, update, canLeave, isDirty: () => state.dirty, isBusy: () => state.busy,
    clear() { disposed = true; discard(); state.workspace = null; state.logs = []; root.replaceChildren(); }};
}
