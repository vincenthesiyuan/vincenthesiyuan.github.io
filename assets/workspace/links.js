import {evidenceRecords, refKey, relatedRefs, sameRef} from "./model.js";
import {button, esc} from "./ui.js";

const labels = {journal: "日志", asset: "技术资产", insight: "行业分析", blog: "技术文章", task: "路线任务", action: "行动", strategyNode: "战略节点", plan: "计划", opportunity: "商业机会"};

export function evidenceList(workspace, logs, source) {
  const records = new Map(evidenceRecords(workspace, logs).map(record => [refKey(record), record]));
  const refs = relatedRefs(workspace.links, source);
  return refs.length ? `<ul class="dev-evidence-list">${refs.map(ref => {
    const record = records.get(refKey(ref));
    return `<li><span class="tag">${esc(labels[ref.type] || ref.type)}</span>${record
      ? button(record.title, "open-evidence", refKey(ref), "dev-text-link")
      : `<span class="muted">${esc(ref.id)} · 原记录不可查看</span>`}</li>`;
  }).join("")}</ul>` : `<p class="muted">暂无关联证据。</p>`;
}

export function linkEditor(workspace, logs, draft) {
  const kinds = draft.source.type === "strategyNode" ? ["asset"] : ["journal", "asset", "insight", "blog"];
  const records = evidenceRecords(workspace, logs).filter(record => kinds.includes(record.type));
  const selected = new Set(draft.targets.map(refKey));
  const byKey = new Map(records.map(record => [refKey(record), record]));
  const incoming = workspace.links.filter(link => sameRef(link.target, draft.source));
  return `<p class="muted">选择现有记录并保存关联。每条记录以其原始 ID 关联。</p>
    <div class="dev-link-picker">${kinds.map(kind => {
      const matches = records.filter(record => record.type === kind);
      return `<fieldset><legend>${esc(labels[kind])}</legend>${matches.length ? matches.map(record =>
        `<label class="dev-check dev-evidence-option"><input type="checkbox" data-evidence="${esc(refKey(record))}" ${selected.has(refKey(record)) ? "checked" : ""}><span>${esc(record.title)}<small>${esc(record.detail)}</small></span></label>`
      ).join("") : `<p class="muted">暂无可关联记录。</p>`}</fieldset>`;
    }).join("")}</div>
    ${draft.targets.filter(ref => !byKey.has(refKey(ref))).map(ref => `<div class="dev-inline-row"><span>${esc(labels[ref.type] || ref.type)} · ${esc(ref.id)}</span>${button("移除", "remove-ref", refKey(ref))}</div>`).join("")}
    ${incoming.length ? `<p class="muted">另有 ${incoming.length} 条来自其他记录的关联。</p>` : ""}`;
}
