type ToastOptions = {
  kind?: "info" | "success" | "error";
  dismissLabel?: string;
  onDismiss?: () => void;
};

const hostId = "kotor-toast-stack";
const dismissalDelay = 5000;

function getToastStack() {
  const existing = document.getElementById(hostId);
  if (existing) return existing;

  const style = document.createElement("style");
  style.textContent = `
    #${hostId} {
      position: fixed;
      right: max(1rem, env(safe-area-inset-right));
      bottom: max(1rem, env(safe-area-inset-bottom));
      z-index: 2147483647;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      width: min(25rem, calc(100vw - 2rem));
      max-height: min(65vh, 30rem);
      overflow-y: auto;
      overscroll-behavior: contain;
      pointer-events: none;
    }
    #${hostId} .kotor-toast {
      display: grid;
      flex: 0 0 auto;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: start;
      gap: 0.75rem;
      padding: 0.7rem 0.8rem;
      color: #f0f2f8;
      background: #242833;
      border: 1px solid #485264;
      border-inline-start: 3px solid #8aaaf1;
      border-radius: 0.45rem;
      font: 0.875rem/1.45 system-ui, sans-serif;
      pointer-events: auto;
    }
    #${hostId} .kotor-toast[data-kind="error"] { border-inline-start-color: #ff8890; }
    #${hostId} .kotor-toast[data-kind="success"] { border-inline-start-color: #73d3a1; }
    #${hostId} .kotor-toast-message {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      max-height: min(35vh, 12rem);
      overflow-y: auto;
    }
    #${hostId} button {
      display: grid;
      place-items: center;
      min-width: 1.8rem;
      min-height: 1.8rem;
      padding: 0 0.3rem;
      border: 0;
      border-radius: 0.25rem;
      background: transparent;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    #${hostId} button:hover { background: #3c4353; }
    #${hostId} button:focus-visible { outline: 2px solid #a6bfff; outline-offset: -2px; }
  `;
  document.head.append(style);

  const stack = document.createElement("section");
  stack.id = hostId;
  stack.setAttribute("aria-label", "Notifications");
  stack.addEventListener("pointerdown", event => event.stopPropagation());
  stack.addEventListener("click", event => event.stopPropagation());
  document.body.append(stack);
  return stack;
}

/** Show a window-local notification that expires after five seconds. */
export function showToast(message: unknown, { kind = "info", dismissLabel, onDismiss }: ToastOptions = {}) {
  const stack = getToastStack();
  const toast = document.createElement("div");
  toast.className = "kotor-toast";
  toast.dataset.kind = kind;

  const content = document.createElement("div");
  content.className = "kotor-toast-message";
  content.setAttribute("role", kind === "error" ? "alert" : "status");

  const button = document.createElement("button");
  button.type = "button";
  button.textContent = dismissLabel ?? "×";
  button.setAttribute("aria-label", dismissLabel ?? "Dismiss notification");
  let timeout: number;
  const dismiss = () => {
    window.clearTimeout(timeout);
    const adjacent = toast.nextElementSibling ?? toast.previousElementSibling;
    const hadFocus = document.activeElement === button;
    toast.remove();
    if (hadFocus) adjacent?.querySelector("button")?.focus();
    onDismiss?.();
  };
  const pause = () => window.clearTimeout(timeout);
  const schedule = () => {
    pause();
    if (toast.isConnected && !toast.matches(":hover") && !toast.contains(document.activeElement)) {
      timeout = window.setTimeout(dismiss, dismissalDelay);
    }
  };
  button.addEventListener("click", dismiss);
  toast.addEventListener("pointerenter", pause);
  toast.addEventListener("pointerleave", schedule);
  toast.addEventListener("focusin", pause);
  toast.addEventListener("focusout", event => {
    if (!toast.contains(event.relatedTarget as Node)) queueMicrotask(schedule);
  });

  toast.append(content, button);
  stack.append(toast);
  content.textContent = message instanceof Error ? message.message : String(message);
  stack.scrollTop = stack.scrollHeight;
  schedule();
}
