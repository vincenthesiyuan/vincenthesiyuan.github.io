export const statuses = {
  planned: "待开始", in_progress: "进行中", blocked: "受阻", completed: "已完成", archived: "已归档",
};
export const priorities = ["P0", "P1", "P2", "P3"];
export const requestLimit = 180000;

const validRef = ref => typeof ref?.type === "string" && typeof ref.id === "string";
const validRecord = record => typeof record?.id === "string" && typeof record.title === "string" && Number.isSafeInteger(record.revision);

export function readWorkspace(data) {
  if (!Object.hasOwn(data, "workspace")) return null;
  const workspace = data.workspace;
  if (workspace?.schemaVersion !== 1 || !Number.isSafeInteger(workspace.revision) || workspace.revision < 0 ||
      !["plans", "strategies", "entries", "links"].every(key => Array.isArray(workspace[key])) ||
      !workspace.plans.every(plan => validRecord(plan) && Number.isInteger(plan.year) && Array.isArray(plan.actions) &&
        plan.actions.every(action => validRecord(action) && Object.hasOwn(statuses, action.status) && priorities.includes(action.priority) &&
          Array.isArray(action.steps) && action.steps.every(step => typeof step?.id === "string" && typeof step.title === "string") &&
          Array.isArray(action.acceptance) && Array.isArray(action.strategyNodeIds))) ||
      !workspace.strategies.every(strategy => typeof strategy?.planId === "string" && Array.isArray(strategy.layers) &&
        strategy.layers.every(layer => typeof layer?.id === "string" && Array.isArray(layer.nodes) &&
          layer.nodes.every(node => typeof node?.id === "string" && typeof node.title === "string"))) ||
      !workspace.entries.every(entry => typeof entry?.id === "string" && typeof entry.title === "string" && typeof entry.kind === "string") ||
      !workspace.links.every(link => validRef(link?.source) && validRef(link.target))) {
    throw new Error("工作区数据版本不受支持或返回不完整，请重新读取。");
  }
  return workspace;
}

export const planInput = ({id, year, title, objective, startDate, endDate, archived}) => (
  {id, year, title, objective, startDate, endDate, archived}
);
export function actionInput({id, title, priority, status, scenario, implementation, firstStep,
  firstStepDue, dueDate, acceptance, notes, steps, strategyNodeIds}) {
  return structuredClone({id, title, priority, status, scenario, implementation, firstStep,
    firstStepDue, dueDate, acceptance, notes, steps, strategyNodeIds});
}
export const strategyInput = ({northStar, layers}) => structuredClone({northStar, layers});
export const newId = () => crypto.randomUUID();
export const newPlan = year => ({id: newId(), year, title: "", objective: "", startDate: null, endDate: null, archived: false});
export const newStep = () => ({id: newId(), title: "", done: false, dueDate: null});
export const newAction = () => ({id: newId(), title: "", priority: "P1", status: "planned", scenario: "",
  implementation: "", firstStep: "", firstStepDue: null, dueDate: null, acceptance: [""], notes: "", steps: [], strategyNodeIds: []});
export const newLayer = (title = "") => ({id: newId(), title, description: "", nodes: []});
export const newNode = () => ({id: newId(), title: "", description: "", archived: false});
export const newStrategy = () => ({northStar: "", layers: ["基础设施", "专业能力", "技术资产", "价值与影响"].map(newLayer)});

export function planProgress(actions) {
  const counts = Object.fromEntries(Object.keys(statuses).map(status => [status, 0]));
  for (const action of actions) if (Object.hasOwn(counts, action.status)) counts[action.status]++;
  const active = actions.length - counts.archived;
  return {counts, active, percent: active ? Math.round(counts.completed / active * 100) : null};
}

export function actionQuarter(action) {
  const date = action.dueDate || action.firstStepDue;
  return date ? String(Math.ceil(Number(date.slice(5, 7)) / 3)) : "undated";
}

export function filterActions(actions, {status = "active", priority = "all", quarter = "all"} = {}) {
  return actions.filter(action =>
    (status === "all" || (status === "active" ? action.status !== "archived" : action.status === status)) &&
    (priority === "all" || action.priority === priority) && (quarter === "all" || actionQuarter(action) === quarter));
}

export function weekRange(today) {
  const date = new Date(today + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  const start = date.toISOString().slice(0, 10);
  date.setUTCDate(date.getUTCDate() + 6);
  return {start, end: date.toISOString().slice(0, 10)};
}

export function weeklyItems(actions, today) {
  const {start, end} = weekRange(today);
  const items = [];
  const inWeek = date => date && date >= start && date <= end;
  for (const action of actions) {
    if (action.status === "archived") continue;
    const base = {actionId: action.id, actionTitle: action.title};
    if (inWeek(action.firstStepDue)) items.push({...base, kind: "firstStep", title: action.firstStep,
      date: action.firstStepDue, done: action.status === "completed"});
    for (const step of action.steps) if (inWeek(step.dueDate)) items.push({...base, kind: "step", stepId: step.id,
      title: step.title, date: step.dueDate, done: step.done});
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

export const refKey = ({type, id}) => `${type}:${id}`;
export const sameRef = (a, b) => refKey(a) === refKey(b);
export function relatedRefs(links, source) {
  const refs = links.flatMap(link => sameRef(link.source, source) ? [link.target] : sameRef(link.target, source) ? [link.source] : []);
  return [...new Map(refs.map(ref => [refKey(ref), ref])).values()];
}

export function evidenceRecords(workspace, logs) {
  return [
    ...logs.map(log => ({type: "journal", id: `${log.kind}:${log.period}`, title: log.title, detail: log.period, record: log})),
    ...workspace.entries.filter(entry => ["asset", "insight", "blog"].includes(entry.kind)).map(entry => (
      {type: entry.kind, id: entry.id, title: entry.title, detail: entry.status === "archived" ? "已归档" : entry.date || "", record: entry}
    )),
  ];
}

export function hasEvidence(workspace, logs, actionId) {
  const available = new Set(evidenceRecords(workspace, logs).filter(record => record.type !== "blog").map(refKey));
  return relatedRefs(workspace.links, {type: "action", id: actionId}).some(ref => available.has(refKey(ref)));
}

export function nodeReferences(plan, links, nodeId) {
  return {actions: plan.actions.filter(action => action.strategyNodeIds.includes(nodeId)),
    links: relatedRefs(links, {type: "strategyNode", id: nodeId})};
}

export function moveItem(items, from, to) {
  if (from < 0 || from >= items.length || to < 0 || to >= items.length || from === to) return false;
  const [item] = items.splice(from, 1);
  items.splice(to, 0, item);
  return true;
}

const filled = value => typeof value === "string" && value.trim().length > 0;
export function validateDraft(kind, record, plans) {
  if (kind === "plan") {
    if (!Number.isInteger(record.year) || record.year < 2000 || record.year > 2100) return "请输入 2000 至 2100 之间的年份。";
    if (plans.some(plan => plan.year === record.year && plan.id !== record.id)) return "该年度已有计划。请选择其他年份。";
    if (!filled(record.title) || !filled(record.objective)) return "请填写计划标题和年度目标。";
    if (record.startDate && record.endDate && record.startDate > record.endDate) return "结束日期不能早于开始日期。";
  }
  if (kind === "action") {
    if (![record.title, record.scenario, record.implementation, record.firstStep].every(filled)) return "请填写行动标题、场景、实施方式和第一步。";
    if (!record.acceptance.length || !record.acceptance.every(filled)) return "请填写每项验收标准。";
    if (!record.steps.every(step => filled(step.title))) return "请填写每项子任务标题。";
  }
  if (kind === "strategy") {
    if (!filled(record.northStar)) return "请填写长期战略目标。";
    if (!record.layers.every(layer => filled(layer.title) && layer.nodes.every(node => filled(node.title)))) return "请填写每个层级和节点的标题。";
  }
  return "";
}
