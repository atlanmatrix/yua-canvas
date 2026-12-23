import{ai as e,ii as t,qi as n,ui as r}from"./canvasHierarchy-iiMln_8s.js";import{O as i,b as a,k as o}from"./index-ZkaeQAma.js";import{toPng as s}from"./es-De3bU9FS.js";import{withExportScene as c}from"./exportPng-71xkR9ht.js";var l=`* {
  box-sizing: border-box;
}
html {
  overflow: hidden;
  overscroll-behavior: none;
}
body {
  position: fixed;
  inset: 0;
  overflow: clip;
  margin: 0;
  background: var(--canvas-bg);
  color: var(--ink);
  touch-action: none;
  font:
    13px/1.5 system-ui,
    sans-serif;
}
.export-group {
  position: absolute;
  border: 1px dashed var(--border);
  border-radius: var(--radius-card);
  pointer-events: none;
}
.export-group-title {
  position: absolute;
  top: 8px;
  left: 12px;
  max-width: calc(100% - 24px);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
}
main {
  position: absolute;
  top: 0;
  left: 0;
  overflow: hidden;
  transform-origin: 0 0;
}
body.is-grabbing,
body.is-grabbing * {
  cursor: grabbing;
  user-select: none;
}
article {
  position: absolute;
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  box-shadow: 0 3px 12px #0001;
  overflow: visible;
}
article > .card-paint-strokes {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
  z-index: 3;
}
article > img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: fill;
  border-radius: inherit;
}
.note,
.tasks {
  width: 100%;
  height: 100%;
  overflow: auto;
  padding: 12px;
}
.note {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  cursor: text;
}
.note.scroll {
  white-space: pre;
  overflow-wrap: normal;
}
.note:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
  border-radius: inherit;
}
.tasks {
  padding: 12px 15px;
}
header {
  font: 11px monospace;
  letter-spacing: 0.1em;
  color: var(--muted);
  margin-bottom: 12px;
}
label {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 6px;
  cursor: pointer;
}
input {
  margin: 0;
  accent-color: var(--accent);
}
label span,
aside {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
input:checked + span {
  color: var(--muted);
  text-decoration: line-through;
}
aside {
  position: absolute;
  left: calc(100% + 14px);
  top: 0;
  width: 200px;
  max-height: 260px;
  overflow: auto;
  padding: 10px 12px;
  background: var(--surface);
  border-left: 2px solid var(--border);
  font: 12px/1.7 system-ui;
}
.export-flowchart-title {
  position: absolute;
  left: 50%;
  top: calc(100% + 16px);
  transform: translateX(-50%);
  max-width: min(max(100%, 240px), 420px);
  font: 600 13px/1.35 system-ui;
  color: var(--ink);
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}
`,u=`// This script runs in the standalone file. Only text and checkbox state are stored.
(() => {
  const canvas = document.querySelector("main");
  const viewport = document.documentElement;
  const fitScale = () =>
    Math.min(
      1,
      viewport.clientWidth / canvas.offsetWidth,
      viewport.clientHeight / canvas.offsetHeight,
    );
  let x = 0,
    y = 0,
    zoom = 1;
  let fitting = true;
  let drag;
  const render = () => {
    canvas.style.transform = \`translate(\${x}px, \${y}px) scale(\${zoom})\`;
  };
  const fit = () => {
    fitting = true;
    zoom = fitScale();
    x = (viewport.clientWidth - canvas.offsetWidth * zoom) / 2;
    y = (viewport.clientHeight - canvas.offsetHeight * zoom) / 2;
    render();
  };
  const zoomAt = (scale, px, py) => {
    fitting = false;
    if (scale === zoom) return;
    const ratio = scale / zoom;
    x = px - (px - x) * ratio;
    y = py - (py - y) * ratio;
    zoom = scale;
    render();
  };
  fit();
  window.addEventListener("resize", () => {
    if (fitting) fit();
  });
  document.addEventListener("contextmenu", (event) => event.preventDefault());

  const stopDrag = () => {
    if (!drag) return;
    const { pointerId } = drag;
    drag = undefined;
    document.body.classList.remove("is-grabbing");
    try {
      if (document.body.hasPointerCapture(pointerId))
        document.body.releasePointerCapture(pointerId);
    } catch {}
  };
  const touches = new Map();
  let pinch;
  const resetTouch = () => {
    touches.clear();
    pinch = undefined;
  };
  document.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch") {
      if (event.target.closest?.(".note, input, a")) return;
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        pinch = {
          distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
          zoom,
          midX: (a.x + b.x) / 2,
          midY: (a.y + b.y) / 2,
        };
      }
      return;
    }
    if (event.button !== 2) return;
    event.preventDefault();
    drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    try {
      document.body.setPointerCapture(event.pointerId);
    } catch {}
    document.body.classList.add("is-grabbing");
  });
  document.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" && touches.has(event.pointerId)) {
      const prev = touches.get(event.pointerId);
      const dx = event.clientX - prev.x;
      const dy = event.clientY - prev.y;
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.size >= 2 && pinch) {
        const [a, b] = [...touches.values()];
        const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        x += midX - pinch.midX;
        y += midY - pinch.midY;
        pinch.midX = midX;
        pinch.midY = midY;
        const next = Math.max(
          Math.min(0.1, fitScale()),
          Math.min(4, (pinch.zoom * dist) / pinch.distance),
        );
        zoomAt(next, midX, midY);
      } else if (dx || dy) {
        fitting = false;
        x += dx;
        y += dy;
        render();
      }
      return;
    }
    if (event.pointerId !== drag?.pointerId) return;
    if (!(event.buttons & 2)) {
      stopDrag();
      return;
    }
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!dx && !dy) return;
    fitting = false;
    x += dx;
    y += dy;
    drag.x = event.clientX;
    drag.y = event.clientY;
    render();
  });
  const endDrag = (event) => {
    if (touches.has(event.pointerId)) {
      touches.delete(event.pointerId);
      if (touches.size < 2) pinch = undefined;
    }
    if (event.pointerId === drag?.pointerId) stopDrag();
  };
  document.addEventListener("pointerup", endDrag);
  document.addEventListener("pointercancel", endDrag);
  document.addEventListener("lostpointercapture", endDrag);
  window.addEventListener("blur", () => {
    stopDrag();
    resetTouch();
  });

  document.addEventListener(
    "wheel",
    (event) => {
      if (!drag && !event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? viewport.clientHeight
            : 1;
      const factor = drag ? 0.006 : 0.003;
      const scale = zoom * Math.exp(-event.deltaY * unit * factor);
      zoomAt(
        Math.max(Math.min(0.1, fitScale()), Math.min(4, scale)),
        event.clientX,
        event.clientY,
      );
    },
    { passive: false },
  );
  document.addEventListener("keydown", (event) => {
    if (event.altKey || event.isComposing || event.keyCode === 229) return;
    const editing =
      event.target instanceof HTMLElement &&
      (event.target.isContentEditable ||
        event.target.closest("input,textarea,select"));
    const mod = event.metaKey || event.ctrlKey;
    if (!mod && editing) return;
    const cx = viewport.clientWidth / 2;
    const cy = viewport.clientHeight / 2;
    if ((mod || !editing) && !event.shiftKey && event.key === "0") {
      event.preventDefault();
      fit();
    } else if ((mod || !editing) && !event.shiftKey && event.key === "1") {
      event.preventDefault();
      zoomAt(1, cx, cy);
    } else if (
      (mod || !editing) &&
      (event.key === "+" || event.key === "=")
    ) {
      event.preventDefault();
      zoomAt(Math.min(4, Math.round((zoom + 0.2) * 10) / 10), cx, cy);
    } else if ((mod || !editing) && event.key === "-") {
      event.preventDefault();
      zoomAt(
        Math.max(Math.min(0.1, fitScale()), Math.round((zoom - 0.2) * 10) / 10),
        cx,
        cy,
      );
    }
  });

  canvas
    .querySelectorAll(".note,input[type=checkbox]")
    .forEach((field, index) => {
      const key = "yua-html:" + canvas.dataset.export + ":" + index;
      const checkbox = field instanceof HTMLInputElement;
      const runs = [...field.querySelectorAll("span")].map((span) =>
        span.cloneNode(false),
      );
      // Preserve the original formatting spans and native editing line breaks.
      // Restore only elements from this list, including when storage was modified.
      const record = (node) => {
        if (node.nodeType === Node.TEXT_NODE) return node.textContent;
        if (node.nodeName === "BR") return ["br"];
        return [
          node.nodeName === "DIV" ? "div" : "span",
          node.dataset?.run,
          [...node.childNodes].map(record),
        ];
      };
      const restore = (value) => {
        if (typeof value === "string") return document.createTextNode(value);
        if (value[0] === "br") return document.createElement("br");
        const element =
          value[0] === "div"
            ? document.createElement("div")
            : (typeof value[1] === "string" &&
                runs[Number(value[1])]?.cloneNode(false)) ||
              document.createElement("span");
        element.append(...value[2].map(restore));
        return element;
      };
      try {
        const stored = JSON.parse(localStorage.getItem(key));
        if (checkbox && typeof stored === "boolean") field.checked = stored;
        else if (!checkbox && Array.isArray(stored))
          field.replaceChildren(...stored.map(restore));
      } catch {
        /* Some browsers disable storage for local files. */
      }
      field.addEventListener(checkbox ? "change" : "input", () => {
        try {
          localStorage.setItem(
            key,
            JSON.stringify(
              checkbox ? field.checked : [...field.childNodes].map(record),
            ),
          );
        } catch {
          /* The current document remains editable. */
        }
      });
    });
})();
`;function d(e,t,r){let i=r.createElement(`div`);return i.className=`note `+(e.textMode||`wrap`),i.setAttribute(`contenteditable`,`plaintext-only`),i.setAttribute(`role`,`textbox`),i.setAttribute(`aria-label`,e.title||n(`文件`)),i.setAttribute(`aria-multiline`,`true`),i.textContent=t,i}function f(e,t){let n=t.createElement(`div`);n.className=`tasks`;let r=t.createElement(`header`);r.textContent=e.title||`TODO`,n.append(r);for(let r of e.tasks||[]){let e=t.createElement(`label`),i=t.createElement(`input`),a=t.createElement(`span`);i.type=`checkbox`,i.defaultChecked=r.done,a.textContent=r.text,e.append(i,a),n.append(e)}return n}async function p(e){let t=e;if(e.querySelector(`.tool-component`)){t=e.cloneNode(!0);let n=`input,select,textarea`,r=e.querySelectorAll(n);t.querySelectorAll(n).forEach((e,t)=>{let n=r[t],i=document.createElement(`span`);i.textContent=n instanceof HTMLSelectElement?n.selectedOptions[0]?.textContent||``:n instanceof HTMLInputElement||n instanceof HTMLTextAreaElement?n.value||n.placeholder:n.textContent,i.className=n.className,e.replaceWith(i)}),t.querySelector(`.calculator-keys`)?.remove(),t.querySelector(`.calculator-conversion-dock`)?.remove(),t.querySelectorAll(`.calculator-conversion-bar`).forEach(e=>{e.querySelector(`.calculator-conversion-caret`)?.remove();let t=document.createElement(`div`);t.className=e.className,t.append(...Array.from(e.childNodes)),e.replaceWith(t)}),e.after(t)}let{left:n,top:r}=t.style;t.style.left=`0px`,t.style.top=`0px`;try{let n=e.offsetWidth,r=e.offsetHeight;return await s(t,{pixelRatio:Math.min(2,8192/n,8192/r,Math.sqrt(16e6/(n*r))),skipFonts:!0,style:{boxShadow:`none`,borderColor:`transparent`},filter:e=>!(e instanceof Element&&e.matches(`.component-remark,.flowchart-card-title,.card-paint-strokes,.pdf-navigation,.agent-readonly,button:not(.canvas-card-preview button),input,textarea,select`))})}finally{t.style.left=n,t.style.top=r,t!==e&&t.remove()}}function m(s){return c(s,async(s,c)=>{let m=document.implementation.createHTMLDocument(`Yua Canvas`);m.documentElement.lang=document.documentElement.lang;let h=crypto.randomUUID(),g=m.createElement(`meta`);g.setAttribute(`charset`,`utf-8`);let _=m.createElement(`meta`);_.httpEquiv=`Content-Security-Policy`,_.content=`default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-${h}'; base-uri 'none'; form-action 'none'`;let v=m.createElement(`meta`);v.name=`viewport`,v.content=`width=device-width, initial-scale=1`;let y=m.createElement(`style`);y.textContent=l,m.head.prepend(g,_,v),m.head.append(y);let b=getComputedStyle(s);for(let e of[`--canvas-bg`,`--ink`,`--accent`,`--border`,`--muted`,`--surface`,`--surface-muted`,`--radius-card`,`--connection-color`])m.documentElement.style.setProperty(e,b.getPropertyValue(e));m.documentElement.style.colorScheme=document.documentElement.dataset.theme===`dark`?`dark`:`light`;let x=m.createElement(`main`);x.dataset.export=h,x.style.width=s.style.width,x.style.height=s.style.height;let S=s.firstElementChild,C=m.createElement(`div`);C.style.cssText=S.style.cssText;for(let e of S.querySelectorAll(`:scope > .group-boundary`)){let t=m.createElement(`section`);t.className=`export-group`,t.style.left=e.style.left,t.style.top=e.style.top,t.style.width=e.style.width,t.style.height=e.style.height;let n=getComputedStyle(e);t.style.background=n.backgroundColor;let r=e.querySelector(`.group-title`)?.textContent?.trim();if(r){let e=m.createElement(`span`);e.className=`export-group-title`,e.textContent=r,t.append(e)}C.append(t)}let w=S.querySelector(`:scope > svg[data-export-layer="connections"]`);w&&C.append(w.cloneNode(!0));let T=S.querySelectorAll(`:scope > .card`);for(let[s,l]of c.entries()){let c=T[s],u=m.createElement(`article`);u.style.cssText=c.style.cssText;let h=getComputedStyle(c);if(u.style.background=h.backgroundColor,u.style.borderRadius=h.borderRadius,c.dataset.customColor===`true`)for(let e of[`--ink`,`--muted`,`--surface`,`--border`])u.style.setProperty(e,h.getPropertyValue(e));let g=!l.masked&&!l.locked&&l.displayMode!==`small`;if(g&&l.kind===`file`&&e(l)&&!t(l)&&!o(l)&&!i(l)&&r(l.title)===`plaintext`&&l.blob){let e=await a(l.blob,Math.max(1,l.blob.size));u.append(d(l,e,m))}else if(g&&l.kind===`todo`)u.append(f(l,m));else{let e=m.createElement(`img`);e.alt=l.masked?n(`已遮罩`):l.locked?n(`已锁定组件`):l.title||l.kind,e.src=await p(c),u.append(e)}let _=c.querySelector(`:scope > .card-paint-strokes`);if(_&&u.append(_.cloneNode(!0)),!l.masked&&l.kind===`flowchart`&&l.displayMode!==`small`&&l.title){let e=m.createElement(`div`);e.className=`export-flowchart-title`,e.textContent=l.title,u.append(e)}if(!l.masked&&!l.locked&&l.remark){let e=m.createElement(`aside`);e.textContent=l.remark,u.append(e)}C.append(u)}let E=S.querySelector(`:scope > svg[data-export-layer="anchor-connections"]`);E&&C.append(E.cloneNode(!0));let D=S.querySelector(`:scope > svg[data-export-layer="strokes"]`);D&&C.append(D.cloneNode(!0)),x.append(C);let O=m.createElement(`script`);return O.setAttribute(`nonce`,h),O.textContent=u,m.body.append(x,O),new Blob([`<!doctype html>
`,m.documentElement.outerHTML],{type:`text/html;charset=utf-8`})})}export{m as exportHtml};