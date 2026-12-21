import test from "node:test";
import assert from "node:assert/strict";
import {actionInput, filterActions, hasEvidence, moveItem, planProgress, readWorkspace, validateDraft, weekRange, weeklyItems} from "../assets/workspace/model.js";

const action = (id, status, extra = {}) => ({id, title: id, priority: "P1", status, scenario: "Example", implementation: "Example",
  firstStep: "Example", firstStepDue: null, dueDate: null, acceptance: ["Example"], notes: "", steps: [], strategyNodeIds: [], ...extra});

test("absence of workspace capability differs from an empty provisioned workspace", () => {
  assert.equal(readWorkspace({}), null);
  const empty = {schemaVersion: 1, revision: 0, plans: [], strategies: [], entries: [], links: []};
  assert.equal(readWorkspace({workspace: empty}), empty);
  assert.throws(() => readWorkspace({workspace: {...empty, schemaVersion: 2}}));
  assert.throws(() => readWorkspace({workspace: {...empty, plans: [{id: "bad"}]}}));
});

test("progress excludes archived actions and never infers completion from dates", () => {
  const actions = [action("a", "planned", {dueDate: "2000-01-01"}), action("b", "completed"), action("c", "archived")];
  assert.equal(planProgress(actions).percent, 50);
  assert.equal(planProgress(actions).counts.archived, 1);
  assert.equal(planProgress([actions[2]]).percent, null);
  assert.deepEqual(filterActions(actions, {status: "active", quarter: "1", priority: "P1"}).map(item => item.id), ["a"]);
  assert.deepEqual(filterActions(actions, {status: "archived"}).map(item => item.id), ["c"]);
});

test("the weekly checklist is derived from stored dates and step completion", () => {
  const actions = [action("a", "planned", {firstStepDue: "2030-01-01", steps: [{id: "s", title: "Example step", done: true, dueDate: "2030-01-03"}]}),
    action("b", "archived", {firstStepDue: "2030-01-01"}), action("c", "planned", {firstStepDue: "2030-01-08"})];
  assert.deepEqual(weekRange("2030-01-01"), {start: "2029-12-31", end: "2030-01-06"});
  assert.deepEqual(weeklyItems(actions, "2030-01-01").map(({kind, done, actionId}) => ({kind, done, actionId})), [
    {kind: "firstStep", done: false, actionId: "a"}, {kind: "step", done: true, actionId: "a"},
  ]);
});

test("editing preserves immutable IDs and sends only input fields", () => {
  const original = action("a", "in_progress", {revision: 2, createdAt: "2030-01-01", updatedAt: "2030-01-02", strategyNodeIds: ["n"]});
  const record = actionInput(original);
  assert.equal(record.id, "a");
  assert.equal(Object.hasOwn(record, "revision"), false);
  record.strategyNodeIds.push("n2");
  assert.deepEqual(original.strategyNodeIds, ["n"]);
  assert.equal(validateDraft("action", {...record, scenario: "  "}, []), "请填写行动标题、场景、实施方式和第一步。");
  assert.equal(validateDraft("action", record, []), "");
  const nodes = [{id: "n"}, {id: "n2"}, {id: "n3"}];
  assert.ok(moveItem(nodes, 0, 2));
  assert.deepEqual(nodes.map(node => node.id), ["n2", "n3", "n"]);
});

test("completion evidence references existing owner records in either direction", () => {
  const source = {type: "action", id: "a"};
  const journal = {type: "journal", id: "daily:2030-01-01"};
  const workspace = {entries: [], links: [{source: journal, target: source}]};
  assert.equal(hasEvidence(workspace, [], "a"), false);
  assert.equal(hasEvidence(workspace, [{kind: "daily", period: "2030-01-01", title: "Example"}], "a"), true);
});
