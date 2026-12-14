import { useEffect, useRef, useState } from "react";
import { ImagePlus } from "./icons";
import { galleryIconGridLayout, isImageFile } from "./galleryData";
import { t as tr } from "./i18n";
import type { Card, GalleryImage } from "./storage";
import "./styles/features/gallery.css";

export function GalleryBlobImage({
  image,
  draggable = false,
}: {
  image: GalleryImage;
  draggable?: boolean;
}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const objectUrl = URL.createObjectURL(image.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [image.blob]);
  if (!url) return null;
  return <img src={url} alt={image.title} draggable={draggable} />;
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
  onOpenPreview,
  onAddFiles,
}: {
  card: Card;
  readOnly?: boolean;
  onOpenPreview?: (imageId?: string) => void;
  onAddFiles?: (files: File[]) => void | Promise<void>;
}) {
  const images = card.gallery || [];
  const visibleLayers = images.slice(0, 4);
  const uploadInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const isSmall = card.displayMode === "small";
  const viewMode = card.galleryViewMode === "icon" ? "icon" : "stack";
  const isIconMode = viewMode === "icon" && images.length > 0;
  const iconCols = galleryIconGridLayout(images.length, card.displayMode).cols;

  const canDrop = !readOnly && !card.locked && Boolean(onAddFiles);

  return (
    <div
      className={`gallery-card${isSmall ? " gallery-card--small" : ""}${
        isIconMode ? " gallery-card--icon" : ""
      }${dragging ? " gallery-card--drag" : ""}`}
      data-gallery-view={viewMode}
      data-gallery-count={images.length}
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

      {images.length > 0 ? (
        isIconMode ? (
          <div
            className="gallery-icon-grid"
            style={{ "--gallery-icon-cols": iconCols } as React.CSSProperties}
            onWheel={(event) => {
              if (
                !event.ctrlKey &&
                !event.metaKey &&
                event.currentTarget.scrollHeight >
                  event.currentTarget.clientHeight + 1
              ) {
                event.stopPropagation();
              }
            }}
          >
            {images.map((image) => (
              <div
                key={image.id}
                className="gallery-icon-tile"
                data-gallery-image-id={image.id}
                title={image.title}
                onDoubleClick={(event) => {
                  if (!onOpenPreview) return;
                  event.stopPropagation();
                  onOpenPreview(image.id);
                }}
              >
                <GalleryBlobImage image={image} />
              </div>
            ))}
          </div>
        ) : (
          <div
            className="gallery-stack"
            onDoubleClick={(event) => {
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
                  <GalleryBlobImage image={image} />
                </div>
              );
            })}
          </div>
        )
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
    </div>
  );
}
