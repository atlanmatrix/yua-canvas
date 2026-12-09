import { ModalBackdrop } from "./ModalBackdrop";
import { t as tr } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { CircleHelp, X } from "./icons";
const shortcuts = [
  ["单指 / 双指拖动", "平移画布；拖动节点移动"],
  ["双指捏合", "以双指中心缩放画布"],
  ["长按 / 双击", "打开菜单 / 编辑组件"],
  ["N / T", "新建文本 / 任务"],
  ["I / U", "上传图片 / 文件"],
  ["V", "选择工具"],
  ["H", "屏蔽 / 取消屏蔽选中内容；未选中时平移"],
  ["P", "进入绘画模式；Esc 退出"],
  ["空格 / 右键拖动 / ⌘/Ctrl + 拖动", "平移画布"],
  ["滚轮 / ⌘/Ctrl + 滚轮", "平移 / 缩放"],
  ["⌘/Ctrl + C / X / V", "复制 / 剪切 / 粘贴"],
  ["⌘/Ctrl + Z", "撤销"],
  ["⌘/Ctrl + Shift + Z / Ctrl + Y", "重做"],
  ["⌘/Ctrl + A", "全选"],
  ["⌘/Ctrl + D", "创建副本"],
  ["⌘/Ctrl + O", "导入画布"],
  ["⌘/Ctrl + ↑ / ↓", "进入父画布 / 进入唯一选中的子画布"],
  ["⌘/Ctrl + Shift + E", "导出画布"],
  [
    "Enter / Space / F2",
    "方向键切换同一组件的端点。端点上按 Enter 或空格选择目标，Esc 取消。连线上按 F2 编辑文字。",
  ],
  [
    "Shift + F10",
    "聚焦连线时打开样式菜单，设置折线和箭头。也可右键或长按连线。",
  ],
  ["方向键", "思维导图中左右切换父子节点，上下切换同级节点"],
  ["Tab / ⌘/Ctrl + Enter", "创建子节点 / 在非根节点后创建同级节点"],
  ["Delete / Backspace", "删除选中内容"],
  ["Enter / 双击", "打开或编辑组件"],
  ["⌘/Ctrl + Enter / Esc", "完成编辑 / 取消"],
  ["+ / − / 0 / 1", "放大 / 缩小 / 适应内容 / 原始比例"],
  ["?", "打开使用说明"],
];
export function HelpDialog() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
      if (trigger.current?.closest("[inert]")) return;
      const target = e.target as HTMLElement;
      if (
        e.key === "?" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !target?.closest("input,textarea,[contenteditable]") &&
        !document.querySelector('[role="dialog"]') &&
        !document.querySelector(".canvas3d-page, .schedule-page, main[data-flowchart-mode]")
      ) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <>
      <button
        ref={trigger}
        className="help-button floating-button"
        aria-label={tr("使用说明")}
        data-tooltip={tr("使用说明 (?)")}
        onClick={() => setOpen(true)}
      >
        <CircleHelp size={19} />
      </button>
      {open && (
        <ModalBackdrop
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <section
            className="modal help-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={tr("使用说明")}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
              }
            }}
          >
            <div className="modal-heading">
              <h2>{tr("使用说明")}</h2>
              <button
                autoFocus
                aria-label={tr("关闭使用说明")}
                onClick={() => setOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="help-dialog-content">
              <p className="help-build-version">
                <span>{tr("构建版本")} <code>{__BUILD_VERSION__}</code></span>
                <span>
                  {tr("构建时间")}{" "}
                  <time dateTime={__BUILD_TIME__}>
                    {__BUILD_TIME__.slice(0, 19).replace("T", " ")} (UTC+8)
                  </time>
                </span>
              </p>
              <h3>{tr("画布与组件")}</h3>
              <p>
                {tr(
                  "画布空白处右键「新建」，可在右击位置创建文本、图片、文件或 Miniature。「新建图表」可创建 Mermaid、流程图和思维导图。双击图表可全屏编辑，保存后返回画布。右键菜单的「画布层级」中可创建子画布。「新建工具」提供任务、事项、计算器和天气；计算器内置距离单位、摄氏度 / 华氏度和汇率转换。右上角设置左侧可查看今日日程摘要并打开独立日程页面，在月历中按住鼠标拖动起止日期可创建跨日期任务。粘贴时自动检测 Markdown、JSON、代码和配置等格式，生成可编辑文件并高亮；普通文字保持文本组件，Mermaid 直接显示图表。新建文件后点击组件编辑内容和文件名；工具栏可上传已有文件。Markdown 直接渲染内容，PDF 悬浮可翻页并记住页码。拖动边框调整尺寸，从边缘的 + 拖出连线。把组件拖到子画布上即可移入，画布也可以嵌套。右键点击组件可复制、剪切、导出、设置 Pin 和外观。右键点击画布空白处可导出当前画布及笔迹。",
                )}
              </p>
              <h3>{tr("显示、备注与画笔")}</h3>
              <p>
                {tr(
                  "组件默认使用中尺寸预览；右键「显示模式」可切换小、中、大尺寸。小尺寸显示类型图标和组件名称。拖动边框后，可用「自定义」恢复上次调整的尺寸，子画布除外。右键「遮罩」隐藏内容，「备注」将文字显示在组件右侧。画笔入口位于底部工具栏左侧，点击进入绘画模式，顶部可设置颜色和粗细、撤销、清空、隐藏或退出。笔迹自动平滑并显示在内容上方。双击编辑文本，选中文字后可调整字体、字号、粗细、倾斜、下划线、删除线、文字颜色和文字底色。右键菜单的背景色应用于整张卡片。",
                )}
              </p>
              <p>
                {tr(
                  "双击 TODO 事项可从点击处继续编辑，双击标题可重命名，双击空白处可新增事项。粘贴图片按原始像素尺寸展示；宽度超过 2560 或高度超过 1440 时默认按 50% 展示，保留原始文件。",
                )}
              </p>
              <h3>{tr("Miniature · 3D 场景")}</h3>
              <p>
                {tr(
                  "工具栏的 Miniature 可嵌入 3D 场景：输入场景 URL 或 iframe 代码，也可使用示例城市。背景透明、无标题栏，平时只显示模型；悬浮或选中后显示虚线框和框下方的名称、链接。 双击模型激活交互，点击模型区域外 结束交互并保存视角和静态预览。 双击名称或链接可直接在画布编辑，Enter 或失焦保存、Esc 取消；⌘/Ctrl + 点击链接在新标签页打开。",
                )}
              </p>
              <h3>{tr("本地应用关联")}</h3>
              <p>
                {tr(
                  "画布右键「新建应用关联」可添加 VS Code 或 iTerm2。VS Code 配置完整本地路径后，在组件悬浮工具栏点击打开按钮即可在 VS Code 新窗口打开；右键「配置关联」可修改路径。iTerm2 支持多行命令，每行前显示 > 标记，组件悬浮工具栏可复制或执行命令，双击容器修改命令。首次执行时按弹窗下载、解压并安装 macOS 本地打开器；安装后系统可能询问是否允许打开应用和控制 iTerm2。配对设置仅保存在当前浏览器，不随画布导出或分享。",
                )}
              </p>
              <h3>{tr("Pin 快速定位")}</h3>
              <p>
                {tr(
                  "在任意组件上右键选择 Pin。顶部纵向列表只显示当前画布的 Pin，点击定位，双击修改名称。右键列表项可通过圆形色板选择蓝色、浅橙、红色或默认颜色；右键原组件可取消 Pin。名称和颜色随本地保存、同步与导出保留。",
                )}
              </p>
              <h3>{tr("画布层级与缩略图")}</h3>
              <p>
                {tr(
                  "进入子画布后，可通过返回按钮或缩略图旁的层级短线切换。⌘/Ctrl + ↑ 返回父画布；选中一个子画布后，⌘/Ctrl + ↓ 进入该子画布。深灰短线表示当前画布，悬浮可预览对应画布。缩略图在闲置时淡出，悬浮、缩放或拖动时恢复。每个子画布只有一个直接父画布；已有父级或已创建父画布时不能重复创建父画布。",
                )}
              </p>
              <h3>{tr("分层视图")}</h3>
              <p>
                {tr(
                  "右键点击左下角缩略图，选择「分层视图」，或悬浮缩略图后点击右上角的分层图标，可在独立页面以 3D 方式按父子关系分层查看整个工作区。拖动旋转、滚轮缩放，按住 Shift 或右键拖动平移；触屏支持单指旋转、双指缩放和平移。父画布位于子画布上方，上下旋转限制在正负 90°。右上角可重置视角或退出预览。双击组件会进入其所属画布并立即执行原有的编辑或打开操作，Esc 也可返回画布。",
                )}
              </p>
              <h3>{tr("保存与分享")}</h3>
              <p>
                {tr(
                  "默认自动保存到当前浏览器的 IndexedDB，请定期导出备份。可选云同步需配置云服务并登录；剪切只有在剪贴板及本地缓存保存成功后才移除原内容。右键粘贴需要剪贴板读取权限，权限受限时可用键盘粘贴。",
                )}
              </p>
              <p>
                {tr(
                  "设置「导出 → 画布」会备份整个工作区，包括父级、兄弟和全部子画布、组件、原始附件、连线、Pin，以及各层缩放、平移和当前层级。导入完整备份会替换整个工作区并恢复原有标识和视图；旧版画布 JSON 仍导入当前层，选中元素的画布或 ZIP 导出用于局部迁移。Miniature 保存场景地址、最新视角和已生成的静态图片，不打包外部网站内容。",
                )}
              </p>
              <h3>{tr("快捷键")}</h3>
              <p>
                {tr(
                  "选中连线后，拖动任一端点可换接到其它组件或 TODO 事项。右键「导出」会包含所选组件之间的连线。导出的 HTML 可离线修改文字和勾选 TODO。设置中的画布和压缩包包含整个工作区，PNG 导出当前画布。",
                )}
              </p>
              <dl className="shortcut-list">
                {shortcuts.map(([key, text]) => (
                  <div key={key}>
                    <dt>
                      <kbd>{tr(key)}</kbd>
                    </dt>
                    <dd>{tr(text)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>
        </ModalBackdrop>
      )}
    </>
  );
}
