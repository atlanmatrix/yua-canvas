import { useRef, useState } from "react";
export function GroupNameEditor({
  name,
  onSave,
  onCancel,
  label = "分组名称",
  placeholder,
  allowEmpty = false,
}: {
  name: string;
  label?: string;
  placeholder?: string;
  allowEmpty?: boolean;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(name),
    finished = useRef(false);
  const save = () => {
    if (finished.current) return;
    finished.current = true;
    const trimmed = value.trim();
    if (trimmed || allowEmpty) onSave(trimmed);
    else onCancel();
  };
  return (
    <input
      className="group-name-editor"
      aria-label={label}
      placeholder={placeholder}
      autoFocus
      maxLength={200}
      value={value}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setValue(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={save}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter") {
          e.preventDefault();
          save();
        } else if (e.key === "Escape") {
          e.preventDefault();
          finished.current = true;
          onCancel();
        }
      }}
    />
  );
}
