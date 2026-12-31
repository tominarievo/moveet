import test from "node:test";
import assert from "node:assert/strict";
import { createHistory } from "../../web/js/history.js";

test("push / undo / redo follows stack order and clears redo on a new push", () => {
  const history = createHistory({ limit: 50 });
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), false);
  history.push({ n: 1 });
  history.push({ n: 2 });
  assert.deepEqual(history.size(), { undo: 2, redo: 0 });
  assert.deepEqual(history.undo({ n: 3 }), { n: 2 });
  assert.deepEqual(history.undo({ n: 2 }), { n: 1 });
  assert.deepEqual(history.size(), { undo: 0, redo: 2 });
  assert.deepEqual(history.redo({ n: 1 }), { n: 2 });
  assert.deepEqual(history.size(), { undo: 1, redo: 1 });
  history.push({ n: 9 });
  assert.deepEqual(history.size(), { undo: 2, redo: 0 });
  assert.equal(history.undo({ n: 10 }).n, 9);
  assert.equal(history.undo({ n: 9 }).n, 1);
});

test("history is bounded to the configured limit and drops oldest entries", () => {
  const history = createHistory({ limit: 50 });
  for (let i = 0; i < 60; i++) history.push({ n: i });
  assert.deepEqual(history.size(), { undo: 50, redo: 0 });
  let current = { n: 100 };
  for (let i = 0; i < 50; i++) current = history.undo(current);
  assert.deepEqual(current, { n: 10 });
  assert.equal(history.canUndo(), false);
});

test("clear removes both stacks and empty operations are safe", () => {
  const history = createHistory({ limit: 50 });
  assert.equal(history.undo({ n: 1 }), null);
  assert.equal(history.redo({ n: 1 }), null);
  history.push({ n: 1 });
  history.clear();
  assert.deepEqual(history.size(), { undo: 0, redo: 0 });
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), false);
});
