import { useRef } from "react";
import { CanvasContextMenu, MenuSection } from "./CanvasContextMenu";
import { GalleryBlobImage } from "./GalleryCard";
import { isImageFile } from "./galleryData";
import { t as tr } from "./i18n";
import {
  Download,
  Hand,
  ImagePlus,
  LayoutGrid,
  Maximize,
  MousePointer2,
  Pin,
  RotateCcw,
  Trash2,
  X,
} from "./icons";
import type { GalleryModeController } from "./useGalleryMode";
import "./styles/features/gallery.css";

const STACK_IDLE_ANGLES = [0, -3.5, 4, -2];

export function GalleryWorldStage({
  gallery,
}: {
  gallery: GalleryModeController;
}) {
  const session = gallery.session;
  if (!session) return null;

  const isCollapsed =
    session.phase === "preparing" || session.phase === "exiting";
  const imageMap = new Map(gallery.images.map((img, i) => [img.id, { img, i }]));

  const safeZ = Math.max(0.05, gallery.view.z);
  const anchorLocalX =
    (session.sourceScreenRect.x +
      session.sourceScreenRect.width / 2 -
      gallery.view.x) /
    safeZ;
  const anchorLocalY =
    (session.sourceScreenRect.y +
      session.sourceScreenRect.height / 2 -
      gallery.view.y) /
    safeZ;

  return (
    <div
      className="gallery-inline-stage"
      data-gallery-phase={session.phase}
      aria-label={tr("图库画布")}
      style={{
        transform: `translate(${gallery.view.x}px, ${gallery.view.y}px) scale(${gallery.view.z})`,
      }}
    >
      {gallery.items.map((item) => {
        const entry = imageMap.get(item.id);
        if (!entry) return null;
        const { img, i } = entry;
        const selected = gallery.selectedId === item.id;
        const dragging = gallery.draggingId === item.id;
        const stackAngle = STACK_IDLE_ANGLES[Math.min(i, 3)];
        const collapsedScale = Math.min(
          0.92,
          Math.max(
            0.18,
            Math.min(
              session.sourceScreenRect.width / Math.max(1, item.width * safeZ),
              session.sourceScreenRect.height / Math.max(1, item.height * safeZ),
            ) * 0.88,
          ),
        );
        const transform = isCollapsed
          ? `translate3d(${anchorLocalX - item.width / 2}px, ${anchorLocalY - item.height / 2}px, 0) rotate(${stackAngle}deg) scale(${collapsedScale})`
          : `translate3d(${item.x}px, ${item.y}px, 0) rotate(${item.angle}deg) scale(1)`;

        return (
          <div
            key={item.id}
            className="gallery-spread-item"
            data-gallery-spread-item={item.id}
            data-context-card-id={item.id}
            data-selected={selected || undefined}
            data-dragging={dragging || undefined}
            data-angle={item.angle}
            style={{
              width: item.width,
              height: item.height,
              zIndex: dragging ? 9999 : selected ? item.zIndex + 500 : item.zIndex,
              transform,
              opacity: isCollapsed ? 0 : 1,
              transitionDelay:
                session.phase === "entering"
                  ? `${Math.min(i, 10) * 20}ms`
                  : "0ms",
            }}
            onPointerDown={(e) => gallery.itemPointerDown(e, item.id)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              gallery.openPreview(item.id);
            }}
          >
            <div className="gallery-spread-photo">
              <GalleryBlobImage image={img} />
              {i === 0 && (
                <span className="gallery-cover-badge">{tr("封面")}</span>
              )}
              {img.title && (
                <div className="gallery-spread-caption" title={img.title}>
                  {img.title}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function GalleryTopActions({
  gallery,
}: {
  gallery: GalleryModeController;
}) {
  const uploadInput = useRef<HTMLInputElement>(null);
  if (!gallery.session) return null;

  return (
    <div
      className="gallery-header-actions"
      role="toolbar"
      aria-label={tr("图库操作")}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="gallery-mode-pill">
        <span>{gallery.title}</span>
        <span className="gallery-mode-pill-count">
          {tr("{0} 张", gallery.images.length)}
        </span>
      </div>

      <input
        ref={uploadInput}
        data-testid="gallery-mode-upload"
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files || []).filter((file) =>
            isImageFile(file),
          );
          e.target.value = "";
          if (files.length) gallery.addFiles(files);
        }}
      />

      <button
        type="button"
        className="button"
        aria-label={tr("添加图片")}
        onClick={() => uploadInput.current?.click()}
      >
        <ImagePlus size={15} />
        <span>{tr("添加图片")}</span>
      </button>

      <button
        type="button"
        className="button"
        aria-label={tr("管理图库")}
        onClick={gallery.openManage}
      >
        <LayoutGrid size={15} />
        <span>{tr("管理图库")}</span>
      </button>

      <button
        type="button"
        className="button gallery-exit-button"
        aria-label={tr("退出")}
        data-tooltip={tr("退出图库模式 (Esc)")}
        onClick={gallery.exit}
      >
        <X size={15} />
        <span>{tr("退出")}</span>
      </button>
    </div>
  );
}

export function GalleryBottomDock({
  gallery,
}: {
  gallery: GalleryModeController;
}) {
  if (!gallery.session) return null;

  return (
    <div
      className="gallery-dock-slot"
      inert={!gallery.isActive}
      aria-hidden={!gallery.isActive}
    >
      <div
        className="toolbar gallery-bottom-toolbar"
        role="toolbar"
        aria-label={tr("图库工具")}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className={!gallery.isHandTool && gallery.tool === "select" ? "active" : ""}
          aria-label={tr("选择")}
          data-tooltip={tr("选择 (V)")}
          aria-pressed={!gallery.isHandTool && gallery.tool === "select"}
          onClick={() => gallery.setTool("select")}
        >
          <MousePointer2 size={17} />
        </button>
        <button
          type="button"
          className={gallery.isHandTool ? "active" : ""}
          aria-label={tr("平移")}
          data-tooltip={tr("平移 (H / 空格)")}
          aria-pressed={gallery.isHandTool}
          onClick={() => gallery.setTool("hand")}
        >
          <Hand size={17} />
        </button>
        <i />
        <button
          type="button"
          aria-label={tr("重置排列")}
          data-tooltip={tr("重置排列")}
          disabled={gallery.images.length === 0}
          onClick={gallery.resetLayout}
        >
          <RotateCcw size={17} />
        </button>
        <button
          type="button"
          aria-label={tr("放大查看")}
          data-tooltip={tr("放大查看")}
          disabled={gallery.images.length === 0}
          onClick={() => gallery.openPreview()}
        >
          <Maximize size={17} />
        </button>
        <button
          type="button"
          aria-label={tr("全部下载")}
          data-tooltip={tr("全部下载")}
          disabled={gallery.images.length === 0}
          onClick={gallery.downloadAll}
        >
          <Download size={17} />
        </button>
      </div>
    </div>
  );
}

export function GalleryModeOverlays({
  gallery,
}: {
  gallery: GalleryModeController;
}) {
  const emptyUploadRef = useRef<HTMLInputElement>(null);
  if (!gallery.session) return null;

  const menuImageIndex =
    gallery.menu?.kind === "image" && gallery.menu.imageId
      ? gallery.images.findIndex((img) => img.id === gallery.menu?.imageId)
      : -1;
  const menuImage =
    menuImageIndex >= 0 ? gallery.images[menuImageIndex] : undefined;

  return (
    <>
      {gallery.images.length === 0 && gallery.isInteractive && (
        <div
          className="gallery-mode-empty"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <input
            ref={emptyUploadRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              const files = Array.from(e.target.files || []).filter((file) =>
                isImageFile(file),
              );
              e.target.value = "";
              if (files.length) gallery.addFiles(files);
            }}
          />
          <ImagePlus size={28} />
          <span>{tr("图库暂无图片，可拖拽或点击选择多张图片上传")}</span>
          <button
            type="button"
            className="gallery-dialog-btn gallery-dialog-btn--primary"
            onClick={() => emptyUploadRef.current?.click()}
          >
            <ImagePlus size={15} />
            {tr("选择多张图片")}
          </button>
        </div>
      )}

      {gallery.menu && (
        <CanvasContextMenu x={gallery.menu.x} y={gallery.menu.y}>
          {gallery.menu.kind === "image" && menuImage ? (
            <MenuSection label={tr("图片操作")}>
              <button
                type="button"
                role="menuitem"
                onClick={() => gallery.openPreview(menuImage.id)}
              >
                <Maximize size={14} />
                {tr("放大查看")}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={menuImageIndex === 0}
                onClick={() => gallery.setCover(menuImage.id)}
              >
                <Pin size={14} />
                {tr("设为封面")}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => gallery.downloadImage(menuImage.id)}
              >
                <Download size={14} />
                {tr("下载图片")}
              </button>
              <button
                type="button"
                role="menuitem"
                className="danger"
                onClick={() => gallery.deleteImage(menuImage.id)}
              >
                <Trash2 size={14} />
                {tr("删除图片")}
              </button>
            </MenuSection>
          ) : (
            <MenuSection label={tr("图库操作")}>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  gallery.setMenu(null);
                  gallery.fitGallery();
                }}
              >
                <Maximize size={14} />
                {tr("适应图片")}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={gallery.images.length === 0}
                onClick={() => {
                  gallery.setMenu(null);
                  gallery.resetLayout();
                }}
              >
                <RotateCcw size={14} />
                {tr("重置排列")}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={gallery.openManage}
              >
                <LayoutGrid size={14} />
                {tr("管理图库")}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={gallery.exit}
              >
                <X size={14} />
                {tr("退出图库模式")}
              </button>
            </MenuSection>
          )}
        </CanvasContextMenu>
      )}
    </>
  );
}
