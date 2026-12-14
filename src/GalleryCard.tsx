import { useEffect, useRef, useState } from "react";
import { ImagePlus, LayoutGrid, Maximize } from "./icons";
import { isImageFile } from "./galleryData";
import { t as tr } from "./i18n";
import type { Card, GalleryImage } from "./storage";
import "./styles/features/gallery.css";

function StackLayerImage({ image }: { image: GalleryImage }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const objectUrl = URL.createObjectURL(image.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [image.blob]);
  if (!url) return null;
  return <img src={url} alt={image.title} draggable={false} />;
}

function hasTransferFiles(dataTransfer: DataTransfer | null): boolean {
  if (!dataTransfer) return false;
  if (dataTransfer.files.length > 0) {
    return Array.from(dataTransfer.files).some((file) => isImageFile(file));
  }
  return Array.from(dataTransfer.items || []).some(
    (item) =>
      item.kind === "file" && (!item.type || item.type.startsWith("image/")),
  );
}

export function GalleryCard({
  card,
  readOnly = false,
  onOpenManage,
  onOpenPreview,
  onAddFiles,
}: {
  card: Card;
  readOnly?: boolean;
  onOpenManage?: () => void;
  onOpenPreview?: (imageId?: string) => void;
  onAddFiles?: (files: File[]) => void | Promise<void>;
}) {
  const images = card.gallery || [];
  const visibleLayers = images.slice(0, 4);
  const uploadInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const title = card.title || tr("图库");
  const isSmall = card.displayMode === "small";

  const canDrop = !readOnly && !card.locked && Boolean(onAddFiles);

  return (
    <div
      className={`gallery-card${isSmall ? " gallery-card--small" : ""}${
        dragging ? " gallery-card--drag" : ""
      }`}
      onDragOver={(event) => {
        if (!canDrop || !hasTransferFiles(event.dataTransfer)) return;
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
        if (!canDrop) return;
        setDragging(false);
        const files = Array.from(event.dataTransfer.files).filter((file) =>
          isImageFile(file),
        );
        if (!files.length) return;
        event.preventDefault();
        event.stopPropagation();
        void onAddFiles?.(files);
      }}
    >
      {canDrop && (
        <input
          ref={uploadInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          data-testid="gallery-card-upload"
          onChange={(event) => {
            const files = Array.from(event.target.files || []).filter((file) =>
              isImageFile(file),
            );
            event.target.value = "";
            if (files.length) void onAddFiles?.(files);
          }}
        />
      )}

      {visibleLayers.length > 0 ? (
        <div
          className="gallery-stack"
          onDoubleClick={(event) => {
            if (!readOnly && onOpenManage) return;
            if (images[0] && onOpenPreview) {
              event.stopPropagation();
              onOpenPreview(images[0].id);
            }
          }}
        >
          {[...visibleLayers].reverse().map((image, reversedIndex) => {
            const depth = visibleLayers.length - 1 - reversedIndex;
            return (
              <div
                key={image.id}
                className="gallery-stack-layer"
                data-depth={depth}
              >
                <StackLayerImage image={image} />
              </div>
            );
          })}
        </div>
      ) : (
        <div className="gallery-empty">
          <ImagePlus size={isSmall ? 18 : 26} />
          {!isSmall && (
            <>
              <p>{tr("拖入多张图片或点击上传")}</p>
              {canDrop && (
                <button
                  type="button"
                  className="gallery-empty-upload"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    uploadInput.current?.click();
                  }}
                >
                  <ImagePlus size={14} />
                  {tr("上传图片")}
                </button>
              )}
            </>
          )}
        </div>
      )}

      {!isSmall ? (
        <div className="gallery-footer">
          <span className="gallery-title">{title}</span>
          <span className="gallery-count">{tr("{0} 张", images.length)}</span>
          <div className="gallery-quick-actions">
            {images.length > 0 && onOpenPreview && (
              <button
                type="button"
                className="gallery-icon-btn"
                title={tr("放大查看")}
                aria-label={tr("放大查看")}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenPreview(images[0].id);
                }}
              >
                <Maximize size={14} />
              </button>
            )}
            {!readOnly && onOpenManage && (
              <button
                type="button"
                className="gallery-icon-btn"
                title={tr("管理图库")}
                aria-label={tr("管理图库")}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenManage();
                }}
              >
                <LayoutGrid size={14} />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="gallery-footer">
          <span className="gallery-title">{title}</span>
          <span className="gallery-count">{images.length}</span>
        </div>
      )}
    </div>
  );
}
