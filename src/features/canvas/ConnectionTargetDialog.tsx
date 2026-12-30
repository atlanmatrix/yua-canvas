import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cardPorts } from "./connectionPorts";
import {
  sameEndpoint,
  type Endpoint,
  type Connection,
  type Reconnect,
} from "./connections";
import { SelectField, type SelectOption } from "../../shared/SelectField";
import type { Card } from "../../data";
import { t as tr } from "../../shared/i18n";

export function ConnectionTargetDialog({
  cards,
  from,
  connections,
  reconnect,
  onConnect,
  onClose,
}: {
  cards: Card[];
  from: Endpoint;
  connections?: Connection[];
  reconnect?: Reconnect;
  onConnect: (to: Endpoint) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const fixedEnd = reconnect?.end === "from" ? "to" : "from";
  const movingEnd = fixedEnd === "to" ? "from" : "to";
  const occupied =
    connections
      ?.filter((link) => sameEndpoint(link[fixedEnd], from))
      .map((link) => link[movingEnd]) ?? [];
  const options = useMemo<SelectOption[]>(() => {
    const targets = cards
      .filter((card) => card.id !== from.card)
      .map((card) => ({
        card,
        ports: cardPorts(card).filter(
          ({ endpoint }) =>
            !occupied.some((other) => sameEndpoint(endpoint, other)),
        ),
      }))
      .filter(({ ports }) => ports.length);
    return targets.flatMap(({ card, ports }, index) => {
      const group = tr(
        "组件 {0} · {1}",
        index + 1,
        card.masked || card.locked || card.displayMode === "small"
          ? tr("组件")
          : card.title || card.text.slice(0, 30) || tr("组件"),
      );
      return ports.map(({ endpoint, label }) => ({
        value: JSON.stringify(endpoint),
        label,
        group,
      }));
    });
  }, [cards, from.card, occupied]);

  const [selected, setSelected] = useState(() => options[0]?.value ?? "");
  useEffect(() => {
    if (!options.some((o) => o.value === selected)) {
      setSelected(options[0]?.value ?? "");
    }
  }, [options, selected]);

  useLayoutEffect(() => {
    const opener = document.activeElement;
    const node = dialog.current!;
    node.showModal();
    return () => {
      node.close();
      if (
        opener instanceof HTMLElement &&
        opener.isConnected &&
        !opener.closest("[inert]")
      )
        opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="modal connection-target-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connection-target-title"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (selected) onConnect(JSON.parse(selected) as Endpoint);
        }}
      >
        <div className="modal-heading">
          <h2 id="connection-target-title">{tr("选择连线目标")}</h2>
        </div>
        {options.length ? (
          <SelectField
            ariaLabel={tr("目标端点")}
            hideLabel
            autoFocus
            placement="popover"
            value={selected}
            options={options}
            onChange={setSelected}
          />
        ) : (
          <p>{tr("当前画布没有可用的目标端点。")}</p>
        )}
        <footer className="modal-bottom">
          <button type="button" onClick={onClose}>
            {tr("取消")}
          </button>
          <button className="primary" disabled={!options.length}>
            {tr("连接")}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
