/**
 * App-wide toasts, as a window event so any module (including plain lib code
 * like the slip store) can raise one without a provider. <Toaster/> in the
 * root layout renders them.
 *
 * The point is undo: a destructive action happens at once and the toast
 * offers to reverse it, instead of a confirm step in front of every delete.
 */

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastInput {
  message: string;
  /** Usually Undo. Ctrl/Cmd+Z triggers the newest toast's action. */
  action?: ToastAction;
  /** Milliseconds on screen. Undo toasts default to 6s, others to 4s. */
  duration?: number;
}

export interface ToastItem extends ToastInput {
  id: number;
}

const EVENT = "bankerai:toast";
let nextId = 1;

export function toast(input: ToastInput): void {
  if (typeof window === "undefined") return;
  const item: ToastItem = { ...input, id: nextId++ };
  window.dispatchEvent(new CustomEvent<ToastItem>(EVENT, { detail: item }));
}

export function onToast(listener: (item: ToastItem) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<ToastItem>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
