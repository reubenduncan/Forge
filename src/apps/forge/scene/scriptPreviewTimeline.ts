export type PreviewActionState = "queued" | "running" | "finished" | "failed" | "cancelled";

export interface PreviewActionEvent {
  id: number;
  label: string;
  actor: string;
  detail: string;
  state: PreviewActionState;
  time: number;
  error?: string;
}
