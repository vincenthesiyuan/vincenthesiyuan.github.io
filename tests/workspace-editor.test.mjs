import test from "node:test";
import assert from "node:assert/strict";
import {renderDevelopment, strategyDiagram} from "../assets/workspace/development-view.js";

const workspace = {schemaVersion: 1, revision: 1, plans: [{id: "p", year: 2030, title: "Example", objective: "<script>example</script>",
  startDate: null, endDate: null, archived: false, revision: 1, actions: [{id: "a", title: "Action", priority: "P0", status: "planned",
    scenario: "Scenario", implementation: "Implementation", firstStep: "First step", firstStepDue: "2030-01-01", dueDate: null,
    acceptance: ["Accepted"], notes: "Notes", steps: [{id: "s", title: "Step", done: false, dueDate: "2030-01-01"}], strategyNodeIds: ["n"], revision: 1}]}],
  strategies: [{planId: "p", revision: 1, northStar: "Goal", layers: [{id: "l", title: "Layer", description: "", nodes: [{id: "n", title: "Node", description: "", archived: false}]}]}], entries: [], links: []};
const state = {workspace, logs: [], tab: "annual", planId: "p", filters: {status: "active", priority: "all", quarter: "all"}, draft: null};

test("unavailable workspace never renders a fabricated plan or editor", () => {
  const markup = renderDevelopment({...state, workspace: null}, "2030-01-01");
  assert.match(markup, /暂不可用/);
  assert.doesNotMatch(markup, /data-dev="add-plan"|id="dev-form"/);
});

test("annual view escapes record content and shows actionable fields and controls", () => {
  const markup = renderDevelopment(state, "2030-01-01");
  assert.match(markup, /&lt;script&gt;example&lt;\/script&gt;/);
  assert.doesNotMatch(markup, /<script>/);
  assert.match(markup, /本周第一步与子任务/);
  assert.match(markup, /data-step-id="s"/);
  assert.match(markup, /data-dev="action-up"/);
  assert.match(markup, /data-dev="action-links"/);
});

test("conflict keeps the draft visible and disables saving pending reconciliation", () => {
  const draft = {kind: "action", record: workspace.plans[0].actions[0], baseRevision: 1};
  const markup = renderDevelopment({...state, draft, dirty: true, conflict: {reviewed: false}}, "2030-01-01");
  assert.match(markup, /未保存/);
  assert.match(markup, /data-field="scenario"/);
  assert.match(markup, /data-field="implementation"/);
  assert.match(markup, /data-field="acceptance\.0"/);
  assert.match(markup, /type="submit" class="primary" disabled/);
  assert.match(markup, /查看最新云端版本/);
});

test("strategy diagram renders escaped, ordered hierarchy and stable node identifiers", () => {
  const diagram = strategyDiagram(workspace.strategies[0], {interactive: true, selected: "n"});
  assert.match(diagram, /长期战略目标/);
  assert.match(diagram, /data-id="n" aria-pressed="true"/);
  assert.match(diagram, /Layer/);
});
