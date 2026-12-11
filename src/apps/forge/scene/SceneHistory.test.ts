import { SceneHistory } from "./SceneHistory";

test("undo, redo and history jumps replay edits in order", () => {
  const changed = jest.fn();
  const history = new SceneHistory(changed);
  const value: number[] = [];
  const record = (id: number) => {
    value.push(id);
    history.record({ label: String(id), undo: () => { value.pop(); }, redo: () => { value.push(id); } });
  };
  record(1);
  record(2);
  history.undo();
  expect(value).toEqual([1]);
  expect(history.getSnapshot()).toEqual({ labels: ["1", "2"], cursor: 1 });
  history.redo();
  expect(value).toEqual([1, 2]);
  history.goTo(0);
  expect(value).toEqual([]);
  history.goTo(2);
  expect(value).toEqual([1, 2]);
  expect(changed).toHaveBeenCalledTimes(6);
});

test("a new edit after undo drops the redo branch", () => {
  const history = new SceneHistory(() => {});
  const discarded = jest.fn();
  history.record({ label: "Old", undo() {}, redo: discarded });
  history.undo();
  history.record({ label: "New", undo() {}, redo() {} });
  history.redo();
  expect(discarded).not.toHaveBeenCalled();
  expect(history.getSnapshot()).toEqual({ labels: ["New"], cursor: 1 });
});
