import {
  Download,
  PanelsTopLeft,
  Image,
  Code2,
  FileText,
  Workflow,
} from "../../shared/icons";
import { ContextSubmenu } from "../canvas/CanvasContextMenu";
import { MenuButton } from "../../shared/MenuShortcut";
import { t as tr } from "../../shared/i18n";
export type ExportFormat =
  | "canvas"
  | "png"
  | "pdf"
  | "html"
  | "file"
  | "drawio";
export function ExportMenu({
  onExport,
  disabled,
  singleComponent = false,
  flowchartDrawio = false,
}: {
  onExport: (format: ExportFormat) => void;
  disabled?: boolean;
  singleComponent?: boolean;
  flowchartDrawio?: boolean;
}) {
  return (
    <ContextSubmenu
      label={tr("导出")}
      menuLabel={tr("导出格式")}
      icon={<Download size={14} />}
      buttonRole="menuitem"
      disabled={disabled}
    >
      {singleComponent && (
        <MenuButton
          role="menuitem"
          disabled={disabled}
          onClick={() => onExport("file")}
        >
          <FileText size={14} />
          <span>{tr("文件")}</span>
        </MenuButton>
      )}
      {flowchartDrawio && (
        <MenuButton
          role="menuitem"
          disabled={disabled}
          onClick={() => onExport("drawio")}
        >
          <Workflow size={14} />
          <span>draw.io (.drawio)</span>
        </MenuButton>
      )}
      <MenuButton
        role="menuitem"
        disabled={disabled}
        onClick={() => onExport("canvas")}
      >
        <PanelsTopLeft size={14} />
        <span>{tr("画布")}</span>
      </MenuButton>
      <MenuButton
        role="menuitem"
        disabled={disabled}
        onClick={() => onExport("png")}
      >
        <Image size={14} />
        <span>{tr("PNG 图像")}</span>
      </MenuButton>
      <MenuButton
        role="menuitem"
        disabled={disabled}
        onClick={() => onExport("pdf")}
      >
        <FileText size={14} />
        <span>{tr("PDF 文档")}</span>
      </MenuButton>
      <MenuButton
        role="menuitem"
        disabled={disabled}
        onClick={() => onExport("html")}
      >
        <Code2 size={14} />
        <span>{tr("HTML 网页")}</span>
      </MenuButton>
    </ContextSubmenu>
  );
}
