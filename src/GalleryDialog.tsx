import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ImagePlus,
  LayoutGrid,
  Maximize,
  Pin,
  Trash2,
  X,
} from "./icons";
import { isImageFile } from "./galleryData";
import { t as tr } from "./i18n";
import { ModalBackdrop } from "./ModalBackdrop";
import type { Card, GalleryImage } from "./storage";
import "./styles/features/gallery.css";

function GalleryTileImage({ image }: { image: GalleryImage }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const objectUrl = URL.createObjectURL(image.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [image.blob]);
  if (!url) return null;
  return <img src={url} alt={image.title} draggable={false} />;
}

export function GalleryDialog({
  card,
  previewOpen,
  onUpdate,
  onAddFiles,
  onOpenPreview,
  onDownloadAll,
  onDownloadImage,
  onClose,
}: {
  card: Card;
  previewOpen: boolean;
  onUpdate: (patch: Partial<Card>) => void;
  onAddFiles: (files: File[]) => void | Promise<void>;
  onOpenPreview: (imageId: string) => void;
  onDownloadAll: () => void;
  onDownloadImage: (image: GalleryImage) => void;
  onClose: () => void;
}) {
  const images = card.gallery || [];
  const fileInput = useRef<HTMLInputElement>(null);
  const [titleDraft, setTitleDraft] = useState(card.title);
  const [dragging, setDragging] = useState(false);
  const draftRef = useRef(card.title);

  useEffect(() => {
    setTitleDraft(card.title);
    draftRef.current = card.title;
  }, [card.id, card.title]);

  const flushTitle = () => {
    if (draftRef.current !== card.title) {
      onUpdate({ title: draftRef.current });
    }
  };

  const closeDialog = () => {
    flushTitle();
    onClose();
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        previewOpen ||
        document.querySelector("dialog:modal")
      )
        return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeDialog();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const moveImage = (index: number, targetIndex: number) => {
    if (targetIndex < 0 || targetIndex >= images.length || index === targetIndex)
      return;
    const next = [...images];
    const [item] = next.splice(index, 1);
    next.splice(targetIndex, 0, item);
    onUpdate({ gallery: next });
  };

  const removeImage = (id: string) => {
    onUpdate({ gallery: images.filter((item) => item.id !== id) });
  };

  const handleFiles = (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((file) => isImageFile(file));
    if (files.length) void onAddFiles(files);
  };

  return (
    <ModalBackdrop
      onMouseDown={(event) => {
        if (!previewOpen && event.target === event.currentTarget) closeDialog();
      }}
    >
      <div
        className={`modal gallery-dialog${dragging ? " gallery-dialog--drag" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={tr("管理图库")}
        onKeyDown={(event) => {
          if (previewOpen || document.querySelector("dialog:modal")) return;
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            closeDialog();
          }
        }}
        onDragOver={(event) => {
          const hasFiles =
            event.dataTransfer.files.length > 0 ||
            Array.from(event.dataTransfer.items || []).some(
              (item) =>
                item.kind === "file" &&
                (!item.type || item.type.startsWith("image/")),
            );
          if (!hasFiles) return;
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = "copy";
          if (!dragging) setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node)) {
            setDragging(false);
          }
        }}
        onDrop={(event) => {
          setDragging(false);
          event.preventDefault();
          event.stopPropagation();
          handleFiles(event.dataTransfer.files);
        }}
      >
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          data-testid="gallery-upload"
          onChange={(event) => {
            if (event.target.files) handleFiles(event.target.files);
            event.target.value = "";
          }}
        />

        <div className="gallery-dialog-header">
          <div className="gallery-dialog-title-wrap">
            <LayoutGrid size={18} />
            <input
              className="gallery-dialog-title"
              aria-label={tr("图库名称")}
              placeholder={tr("图库")}
              value={titleDraft}
              onChange={(event) => {
                setTitleDraft(event.target.value);
                draftRef.current = event.target.value;
              }}
              onBlur={flushTitle}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  flushTitle();
                  event.currentTarget.blur();
                }
              }}
            />
          </div>
          <span className="gallery-count">{tr("{0} 张", images.length)}</span>
          <button
            type="button"
            className="gallery-icon-btn"
            aria-label={tr("关闭")}
            onClick={closeDialog}
          >
            <X size={18} />
          </button>
        </div>

        <div className="gallery-dialog-toolbar">
          <button
            type="button"
            className="gallery-dialog-btn gallery-dialog-btn--primary"
            onClick={() => fileInput.current?.click()}
          >
            <ImagePlus size={15} />
            {tr("添加图片")}
          </button>
          <button
            type="button"
            className="gallery-dialog-btn"
            disabled={images.length === 0}
            onClick={() => {
              if (images[0]) onOpenPreview(images[0].id);
            }}
          >
            <Maximize size={15} />
            {tr("放大查看")}
          </button>
          <button
            type="button"
            className="gallery-dialog-btn"
            disabled={images.length === 0}
            onClick={onDownloadAll}
          >
            <Download size={15} />
            {tr("全部下载")}
          </button>
          <span className="gallery-dialog-hint">
            {tr("支持拖拽上传多张图片，点击缩略图可全屏查看")}
          </span>
        </div>

        {images.length === 0 ? (
          <div className="gallery-dialog-empty">
            <ImagePlus size={28} />
            <span>{tr("图库暂无图片，可拖拽或点击选择多张图片上传")}</span>
            <button
              type="button"
              className="gallery-dialog-btn"
              onClick={() => fileInput.current?.click()}
            >
              {tr("选择多张图片")}
            </button>
          </div>
        ) : (
          <div className="gallery-grid" role="list" aria-label={tr("图库图片列表")}>
            {images.map((image, index) => (
              <div key={image.id} className="gallery-tile" role="listitem">
                <button
                  type="button"
                  className="gallery-tile-thumb"
                  aria-label={tr("放大查看 {0}", image.title)}
                  onClick={() => onOpenPreview(image.id)}
                >
                  <GalleryTileImage image={image} />
                  {index === 0 && (
                    <span className="gallery-cover-badge">{tr("封面")}</span>
                  )}
                </button>
                <div className="gallery-tile-meta">
                  <span className="gallery-tile-name" title={image.title}>
                    {image.title}
                  </span>
                  {image.width && image.height ? (
                    <span className="gallery-tile-size">
                      {image.width}×{image.height}
                    </span>
                  ) : null}
                </div>
                <div className="gallery-tile-actions">
                  <div className="gallery-tile-action-group">
                    <button
                      type="button"
                      className="gallery-tile-btn"
                      disabled={index === 0}
                      title={tr("设为封面")}
                      aria-label={tr("设为封面")}
                      onClick={() => moveImage(index, 0)}
                    >
                      <Pin size={14} />
                    </button>
                    <button
                      type="button"
                      className="gallery-tile-btn"
                      disabled={index === 0}
                      title={tr("前移")}
                      aria-label={tr("前移")}
                      onClick={() => moveImage(index, index - 1)}
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <button
                      type="button"
                      className="gallery-tile-btn"
                      disabled={index === images.length - 1}
                      title={tr("后移")}
                      aria-label={tr("后移")}
                      onClick={() => moveImage(index, index + 1)}
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                  <div className="gallery-tile-action-group">
                    <button
                      type="button"
                      className="gallery-tile-btn"
                      title={tr("下载图片")}
                      aria-label={tr("下载图片")}
                      onClick={() => onDownloadImage(image)}
                    >
                      <Download size={14} />
                    </button>
                    <button
                      type="button"
                      className="gallery-tile-btn gallery-tile-btn--danger"
                      title={tr("删除图片")}
                      aria-label={tr("删除图片")}
                      onClick={() => removeImage(image.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalBackdrop>
  );
}
