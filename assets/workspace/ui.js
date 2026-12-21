export const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[char]);

export const button = (label, action, id = "", className = "quiet", disabled = false) =>
  `<button type="button" class="${className}" data-dev="${action}" data-id="${esc(id)}" ${disabled ? "disabled" : ""}>${esc(label)}</button>`;

export const options = (items, selected) => items.map(([value, label]) =>
  `<option value="${esc(value)}" ${String(value) === String(selected) ? "selected" : ""}>${esc(label)}</option>`).join("");

export function textField(label, path, value, max, {type = "text", required = false} = {}) {
  return `<label class="field-label">${esc(label)}<input type="${type}" data-field="${path}" value="${esc(value)}" maxlength="${max}" ${required ? "required" : ""}></label>`;
}

export function textArea(label, path, value, max = 10000, rows = 3, required = false) {
  return `<label class="field-label">${esc(label)}<textarea data-field="${path}" maxlength="${max}" rows="${rows}" ${required ? "required" : ""}>${esc(value)}</textarea></label>`;
}

export const check = (label, path, checked) => `<label class="dev-check"><input type="checkbox" data-field="${path}" ${checked ? "checked" : ""}>${esc(label)}</label>`;

export function timestamp(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  return new Intl.DateTimeFormat("zh-CN", {timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short"}).format(new Date(value));
}
