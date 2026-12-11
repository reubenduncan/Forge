export interface SceneEdit {
  label: string;
  undo: () => void;
  redo: () => void;
}

export class SceneHistory {
  private edits: SceneEdit[] = [];
  private cursor = 0;
  private listeners = new Set<() => void>();
  private snapshot = { labels: [] as string[], cursor: 0 };

  constructor(private changed: () => void) {}

  getSnapshot = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  record(edit: SceneEdit) {
    this.edits.splice(this.cursor, this.edits.length - this.cursor, edit);
    if (this.edits.length > 100) this.edits.shift();
    this.cursor = this.edits.length;
    this.publish();
  }

  goTo(cursor: number) {
    if (cursor === this.cursor || cursor < 0 || cursor > this.edits.length) return;
    while (this.cursor > cursor) {
      this.edits[this.cursor - 1].undo();
      this.cursor--;
    }
    while (this.cursor < cursor) {
      this.edits[this.cursor].redo();
      this.cursor++;
    }
    this.publish();
  }

  undo = () => this.goTo(this.cursor - 1);
  redo = () => this.goTo(this.cursor + 1);

  private publish() {
    this.snapshot = { labels: this.edits.map(edit => edit.label), cursor: this.cursor };
    this.changed();
    this.listeners.forEach(listener => listener());
  }
}
