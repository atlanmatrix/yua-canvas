import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, CircleAlert, X } from "./icons";
import { t as tr, usePreferences } from "./i18n";

export type CanvasToastTone = "default" | "error";

const ERROR_MESSAGE_RE =
  /失败|无法|无效|不可用|缺少|错误|failed|invalid|cannot|unavailable|missing|error/i;

export function inferToastTone(message: string): CanvasToastTone {
  return ERROR_MESSAGE_RE.test(message) ? "error" : "default";
}

export function CanvasToast({
  message,
  tone,
  action,
  onClose,
}: {
  message: string;
  tone?: CanvasToastTone;
  action?: ReactNode;
  onClose: () => void;
}) {
  usePreferences();
  const resolvedTone = tone ?? inferToastTone(message);
  const isError = resolvedTone === "error";
  const node = (
    <div
      className={"toast" + (isError ? " toast-error" : "")}
      data-testid="canvas-toast"
      data-tone={resolvedTone}
      role="status"
      aria-live="polite"
    >
      {isError ? <CircleAlert size={16} /> : <Check size={16} />}
      <span>{tr(message)}</span>
      {action}
      <button type="button" aria-label={tr("关闭提示")} onClick={onClose}>
        <X size={14} />
      </button>
    </div>
  );
  return typeof document !== "undefined"
    ? createPortal(node, document.body)
    : node;
}
