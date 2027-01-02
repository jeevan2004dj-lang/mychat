/* MyChat media module (shared by chat.html and group.html)
   - Pre-send preview (caption, many items, remove)
   - Image tools: crop, rotate, draw, text, undo
   - Video trim (start and end, applied by Cloudinary)
   - In-app video player and file viewer (View / Download)
   Setup in each page:
     MyChatMedia.setup({ app: document.getElementById("app"), emit: function (extra) { return Promise<boolean>; } });
   Then: MyChatMedia.preview(files) and MyChatMedia.bubble(b, m, selCountFn)
*/
(function () {
"use strict";

var CLOUD = "t2npjdqf";
var PRESET = "mychat_upload";
var MAX_IMG = 5 * 1024 * 1024;
var MAX_OTHER = 25 * 1024 * 1024;
var MAX_BIG = 2 * 1024 * 1024 * 1024; // over 25 MB goes to Backblaze B2
var MAX_ITEMS = 20;
var MAX_SIDE = 1600;
var CROPPER_JS = "https://cdnjs.cloudflare.com/ajax/libs/cropperjs/1.6.2/cropper.min.js";
var CROPPER_CSS = "https://cdnjs.cloudflare.com/ajax/libs/cropperjs/1.6.2/cropper.min.css";
var VIEWABLE = { pdf: 1, doc: 1, docx: 1, xls: 1, xlsx: 1, ppt: 1, pptx: 1 };
var COLORS = ["#ffffff", "#ff3b30", "#ffcc00", "#34c759", "#0a84ff", "#000000"];

var cfg = { app: null, emit: null, queue: null, onSave: null };
var S = null;
var cssDone = false;

/* ---------- small helpers ---------- */
function el(tag, cls, html) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}
function ic(p, n, fill) {
  n = n || 22;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + n + '" height="' + n + '" viewBox="0 0 24 24" fill="' + (fill ? "currentColor" : "none") + '" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + p + "</svg>";
}
var I = {
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  crop: '<path d="M6.13 1L6 16a2 2 0 0 0 2 2h15"/><path d="M1 6.13L16 6a2 2 0 0 1 2 2v15"/>',
  rot: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
  pen: '<path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/>',
  txt: '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>',
  undo: '<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
  del: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  down: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  back: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>'
};
function fmtSize(b) {
  if (b < 1024) return b + " B";
  if (b < 1048576) return Math.round(b / 1024) + " KB";
  return (b / 1048576).toFixed(1) + " MB";
}
function fmtTime(s) {
  s = Math.max(0, Math.round(s));
  var m = Math.floor(s / 60);
  var r = s % 60;
  return m + ":" + (r < 10 ? "0" + r : r);
}
function ext(name, url) {
  var m = /\.([a-z0-9]{1,5})$/i.exec(String(name || ""));
  if (!m) m = /\.([a-z0-9]{1,5})(?:\?|$)/i.exec(String(url || ""));
  return m ? m[1].toLowerCase() : "";
}
function kindOf(f) {
  var t = String(f.type || "");
  if (/^image\//.test(t)) return "image";
  if (/^video\//.test(t)) return "video";
  if (/^audio\//.test(t)) return "audio";
  var n = String(f.name || "").toLowerCase();
  if (/\.(m4a|mp3|wav|ogg|oga|aac|amr|opus|flac)$/.test(n)) return "audio";
  if (/\.(mp4|mov|webm|3gp|mkv)$/.test(n)) return "video";
  if (/\.(jpe?g|png|webp|gif)$/.test(n)) return "image";
  return "file";
}

var toastEl = null, toastT = null;
function say(t) {
  if (!cfg.app) return;
  if (!toastEl) { toastEl = el("div", "mm-toast"); cfg.app.appendChild(toastEl); }
  toastEl.textContent = t;
  toastEl.style.display = "block";
  clearTimeout(toastT);
  toastT = setTimeout(function () { toastEl.style.display = "none"; }, 2400);
}

/* ---------- CSS ---------- */
function addCss() {
  if (cssDone) return;
  cssDone = true;
  var css = [
    ".mm-pv,.mm-pl,.mm-fv{position:absolute;inset:0;display:none;flex-direction:column;background:#111;color:#fff;z-index:65}",
    ".mm-bar{flex:none;display:flex;align-items:center;gap:2px;padding:6px;min-height:52px;box-sizing:border-box}",
    ".mm-t{flex:1;min-width:0;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 6px}",
    ".mm-ib{border:0;background:none;color:#fff;padding:9px;cursor:pointer;display:flex;border-radius:50%;flex:none}",
    ".mm-ib.on{background:rgba(255,255,255,0.28)}",
    ".mm-ib:disabled{opacity:.35;cursor:default}",
    ".mm-stage{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;position:relative;overflow:hidden;padding:0 8px}",
    ".mm-stage canvas{max-width:100%;max-height:100%;display:block}",
    ".mm-stage.draw canvas{touch-action:none}",
    ".mm-stage video{max-width:100%;max-height:100%;display:block}",
    ".mm-crop{position:absolute;inset:0}",
    ".mm-crop img{display:block;max-width:100%}",
    ".mm-row{flex:none;display:flex;align-items:center;justify-content:center;gap:12px;padding:8px}",
    ".mm-dot{width:26px;height:26px;border-radius:50%;border:2px solid rgba(255,255,255,0.45);padding:0;cursor:pointer}",
    ".mm-dot.on{border-color:#fff;transform:scale(1.2)}",
    ".mm-btn{border:0;border-radius:20px;padding:10px 22px;font-size:14px;font-weight:600;cursor:pointer;background:rgba(255,255,255,0.2);color:#fff}",
    ".mm-btn.main{background:var(--accent,#4caf7a);color:#fff}",
    ".mm-strip{flex:none;display:none;gap:6px;padding:6px 10px;overflow-x:auto}",
    ".mm-th{flex:none;width:46px;height:46px;border-radius:6px;background:#333 center/cover no-repeat;border:2px solid transparent;display:flex;align-items:center;justify-content:center;color:#fff;cursor:pointer;box-sizing:border-box}",
    ".mm-th.on{border-color:#fff}",
    ".mm-send{flex:none;display:flex;align-items:center;gap:8px;padding:8px 10px;padding-bottom:calc(8px + env(safe-area-inset-bottom,0px))}",
    ".mm-cap{flex:1;min-width:0;border:0;outline:0;border-radius:20px;background:#2a2a2a;color:#fff;font-size:16px;padding:10px 14px;font-family:inherit;resize:none;field-sizing:content;line-height:1.35;max-height:120px;overflow-y:auto}",
    ".mm-go{flex:none;width:44px;height:44px;border-radius:50%;border:0;background:var(--accent,#4caf7a);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0}",
  ".mm-once{flex:none;width:36px;height:36px;border-radius:50%;border:2px solid #fff;background:none;color:#fff;font-size:15px;font-weight:700;cursor:pointer;padding:0}",
    ".mm-once.on{background:var(--accent,#4caf7a);border-color:var(--accent,#4caf7a)}",
    ".mm-oc{display:flex;align-items:center;gap:10px;min-width:190px;padding:8px 10px;margin-bottom:3px;border-radius:8px;background:rgba(128,128,128,0.15);cursor:pointer;line-height:1.3}",
    ".mm-oc.done{opacity:.6;cursor:default}",
    ".mm-oi{flex:none;width:34px;height:34px;border-radius:50%;border:2px dashed var(--accent,#4caf7a);color:var(--accent,#4caf7a);font-weight:700;display:flex;align-items:center;justify-content:center}",
    ".mm-trim{flex:none;display:none;padding:8px 18px 4px}",
    ".mm-tl{display:flex;justify-content:space-between;font-size:12px;color:#ccc;margin-bottom:8px}",
    ".mm-track{position:relative;height:40px;background:#333;border-radius:6px;touch-action:none}",
    ".mm-sel{position:absolute;top:0;bottom:0;border:2px solid #fff;border-radius:6px;background:rgba(255,255,255,0.15);pointer-events:none;box-sizing:border-box}",
    ".mm-h{position:absolute;top:-4px;bottom:-4px;width:20px;margin-left:-10px;background:#fff;border-radius:6px;cursor:ew-resize;touch-action:none}",
    ".mm-card{display:flex;flex-direction:column;align-items:center;gap:10px;color:#fff;padding:20px;text-align:center}",
    ".mm-card b{font-size:15px;font-weight:600;word-break:break-all}",
    ".mm-card span{font-size:12px;color:#bbb}",
    ".mm-pl video{flex:1;min-height:0;width:100%;background:#000}",
    ".mm-fv iframe{flex:1;min-height:0;width:100%;border:0;background:#fff}",
    ".mm-note{flex:none;font-size:12px;color:#bbb;text-align:center;padding:6px}",
    ".mm-ov{position:absolute;inset:0;background:rgba(0,0,0,0.5);display:none;align-items:center;justify-content:center;z-index:66;padding:16px}",
    ".mm-box{background:var(--inb,#fff);color:var(--txt,#111);border-radius:14px;width:100%;max-width:340px;padding:18px 14px 12px;display:flex;flex-direction:column;align-items:center;gap:10px;box-sizing:border-box}",
    ".mm-big{width:64px;height:72px;border-radius:12px;background:var(--accent,#4caf7a);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:16px}",
    ".mm-fn{font-size:15px;font-weight:600;word-break:break-all;text-align:center}",
    ".mm-sub{font-size:12px;color:var(--sub,#667)}",
    ".mm-box .mm-btn{width:100%;background:var(--bar,#e8efe9);color:var(--txt,#111)}",
    ".mm-box .mm-btn.main{background:var(--accent,#4caf7a);color:#fff}",
    ".mm-toast{position:absolute;left:50%;bottom:90px;transform:translateX(-50%);background:rgba(30,40,35,0.94);color:#fff;font-size:13px;padding:8px 14px;border-radius:16px;z-index:200;display:none;max-width:90%;text-align:center}",
".mcol .msg.imgonly:has(> .mm-vt) > .meta{position:static;display:flex;width:fit-content;margin:2px 4px 0 auto;padding:0;background:none;color:#1f2a24;font-weight:600}",
".mcol .msg.imgonly:has(> .mm-vt) > .meta .tick:not(.seen){color:#1f2a24}",
".mcol .msg:not(.imgonly):not(.autoreply) > .meta{color:#1f2a24;font-weight:600}",
".mcol .msg:not(.imgonly):not(.autoreply) > .meta .tick:not(.seen){color:#1f2a24}",
".mcol .msg:not(.imgonly) > .meta .gtick{color:#1f2a24 !important}",
     ".msg:has(> .mm-vt){width:240px;max-width:100%;padding:3px 3px 4px}",
    ".mm-vt{position:relative;display:block;margin-bottom:3px;cursor:pointer;line-height:0}",
    ".mm-vt video{display:block;width:100%;height:340px;object-fit:cover;border-radius:8px;background:#000;pointer-events:none}",
    ".mm-vp{position:absolute;left:50%;top:50%;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;background:rgba(0,0,0,0.55);color:#fff;display:flex;align-items:center;justify-content:center;line-height:1}",
    ".mm-fc{display:flex;align-items:center;gap:10px;min-width:190px;max-width:100%;box-sizing:border-box;padding:8px 10px;margin-bottom:3px;border-radius:8px;background:rgba(128,128,128,0.15);cursor:pointer;line-height:1.3}",
    ".mm-fi{flex:none;width:38px;height:44px;border-radius:6px;background:var(--accent,#4caf7a);color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center}",
    ".mm-fm{min-width:0}",
    ".mm-fm b{display:block;font-size:14px;font-weight:600;word-break:break-all}",
    ".mm-fm span{font-size:12px;color:var(--sub,#667)}"
  ].join("\n");
  var st = document.createElement("style");
  // file popup, same look as the other popups
  css += ".mm-fbox{background:#fff;color:#222;border-radius:20px;width:100%;max-width:280px;box-sizing:border-box;padding:22px 18px 16px;text-align:center}" +
    ".mm-fico{width:52px;height:52px;margin:0 auto 12px;border-radius:50%;background:#EEEDFE;color:#534AB7;display:flex;align-items:center;justify-content:center}" +
    ".mm-fbox .mm-fn{font-size:18px}.mm-fbox .mm-sub{font-size:13px;color:#666;margin:6px 0 18px}" +
    ".mm-acts{display:flex;flex-wrap:wrap;gap:10px}" +
    ".mm-act{flex:1;border:0;border-radius:22px;padding:11px;font-size:14px;font-weight:600;font-family:inherit;cursor:pointer;background:#E4F7E4;color:#0A6B10}" +
    ".mm-act.no{background:#FCEBEB;color:#A32D2D}";
  css += ".mm-pv{background:#fff;color:#111}.mm-pv .mm-ib,.mm-pv .mm-card{color:#111}.mm-pv .mm-ib.on{background:#e4f5e4}" +
    ".mm-pv .mm-cap{background:#fff;color:#111;border:1px solid #c9ccd1}.mm-pv .mm-once{border-color:#111;color:#111}.mm-pv .mm-once.on{color:#fff}" +
    ".mm-pv .mm-th.on{border-color:#0a9d12}.mm-pv .mm-dot{border-color:#bbb}.mm-pv .mm-dot.on{border-color:#111}" +
    ".mm-pv .mm-btn:not(.main){background:#eef0ef;color:#111}.mm-pv .mm-tl,.mm-pv .mm-card span{color:#667}" +
    ".mm-emo{position:absolute;left:10px;right:10px;bottom:70px;max-height:240px;overflow-y:auto;display:none;grid-template-columns:repeat(8,1fr);background:#fff;border:1px solid #ddd;border-radius:14px;padding:6px;z-index:5}" +
    ".mm-emo button{border:0;background:none;font-size:22px;padding:6px 0;cursor:pointer}" +
       ".mm-emo{overscroll-behavior:contain}.mm-emo img.emoji{width:28px;height:28px;vertical-align:middle}" +
     "@media (max-width:480px){.mm-pv .mm-ib{padding:6px}}";
  st.textContent = css;
  document.head.appendChild(st);
}

/* ---------- Cloudinary upload ---------- */
async function upload(blob, kind, name) {
  try {
    var fd = new FormData();
    fd.append("file", blob, name);
    fd.append("upload_preset", PRESET);
    var res = await fetch("https://api.cloudinary.com/v1_1/" + CLOUD + "/" + (kind === "image" ? "image" : (kind === "file" ? "raw" : "video")) + "/upload", { method: "POST", body: fd });
    var d = await res.json();
    return (res.ok && d.secure_url) ? d.secure_url : null;
  } catch (e) {
    return null;
  }
}
function realName(n) {
  return String(n || "File").replace(/^fk1:[^:]+:/, "");
}
function saveAs(href, name) {
  var a = document.createElement("a");
  a.href = href;
  a.download = name || "file";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  say("Downloading");
}
function download(url, name) {
  var p = /^fk1:([^:]+):(.*)$/.exec(name || "");
  if (p) {
    say("Opening...");
    fetch(url)
      .then(function (r) { if (!r.ok) throw new Error("load"); return r.blob(); })
      .then(function (b) { return window.MyChatE2E.unlockFile(b, p[1], "application/octet-stream"); })
      .then(function (b) {
        var u = URL.createObjectURL(b);
        saveAs(u, p[2]);
        setTimeout(function () { URL.revokeObjectURL(u); }, 60000);
      })
      .catch(function () { say("Could not open the file"); });
    return;
  }
  if (cfg.onSave) { try { cfg.onSave(url); } catch (e) {} }
  saveAs(String(url).replace("/upload/", "/upload/fl_attachment/"), name);
}

/* ---------- Preview screen: DOM ---------- */
var root, bar, title, bClose, bCrop, bRot, bPen, bTxt, bUndo, bDel;
var stage, colRow, cropRow, trim, tlS, tlL, tlE, track, selBox, h1, h2, strip, sendRow, capInp, goBtn;

function mkBtn(icon, label, fn) {
  var b = el("button", "mm-ib", ic(icon, 22));
  b.type = "button";
  b.setAttribute("aria-label", label);
  b.onclick = fn;
  return b;
}

function ensureDom() {
  if (root) return;
  addCss();
  root = el("div", "mm-pv");

  bar = el("div", "mm-bar");
  bClose = mkBtn(I.x, "Close", function () { askDiscard(); });
  title = el("div", "mm-t");
  bCrop = mkBtn(I.crop, "Crop", startCrop);
  bRot = mkBtn(I.rot, "Rotate", rotate);
  bPen = mkBtn(I.pen, "Draw", function () { setMode(S.mode === "draw" ? "view" : "draw"); });
  bTxt = mkBtn(I.txt, "Add text", function () { setMode(S.mode === "text" ? "view" : "text"); });
  bUndo = mkBtn('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', "Undo", undo);
  bUndo.style.cssText = "flex-direction:column;align-items:center;padding:2px 6px";
  bUndo.insertAdjacentHTML("beforeend", '<span style="font-size:9px;font-weight:600;line-height:1.2;color:#9aa0a6">UNDO</span>');
  bDel = mkBtn(I.del, "Remove", removeCur);
  [bClose, title, bCrop, bRot, bPen, bTxt, bUndo, bDel].forEach(function (x) { bar.appendChild(x); });
   function picture() {
    var it = S && cur();
    if (!it || !it.cv) return null;
    return new Promise(function (ok) { it.cv.toBlob(ok, "image/png"); });
  }
  var bCopy = mkBtn('<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>', "Copy", function () {
    var p = picture();
    if (!p || !window.ClipboardItem) { say("Cannot copy this"); return; }
    navigator.clipboard.write([new ClipboardItem({ "image/png": p })])
      .then(function () { say("Photo copied"); }, function () { say("Could not copy"); });
  });
  var bDown = mkBtn(I.down, "Download", function () {
    if (!S) return;
    var it = cur(), p = picture();
    (p || Promise.resolve(it.file)).then(function (blob) {
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = p ? "photo.png" : it.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    });
  });
  bar.insertBefore(bCopy, bDel);
  bar.insertBefore(bDown, bDel);
   root.appendChild(bar);

  stage = el("div", "mm-stage");
  root.appendChild(stage);

  colRow = el("div", "mm-row");
  colRow.style.display = "none";
  COLORS.forEach(function (c) {
    var d = el("button", "mm-dot");
    d.type = "button";
    d.style.background = c;
    d.setAttribute("data-c", c);
    d.onclick = function () { S.color = c; paintTop(); };
      colRow.appendChild(d);
  });
  var clr = el("button", "", "Clear all");
  clr.type = "button";
  clr.style.cssText = "border:0;border-radius:16px;padding:7px 12px;background:#FCEBEB;color:#A32D2D;font-size:13px;font-weight:600;font-family:inherit;white-space:nowrap;cursor:pointer";
  clr.onclick = function () { clearDraw(); };
  colRow.appendChild(clr);
  root.appendChild(colRow);

  cropRow = el("div", "mm-row");
  cropRow.style.display = "none";
  var cCancel = el("button", "mm-btn", "Cancel");
  cCancel.type = "button";
  cCancel.onclick = function () { exitCrop(false); };
  var cDone = el("button", "mm-btn main", "Done");
  cDone.type = "button";
  cDone.onclick = function () { exitCrop(true); };
  cropRow.appendChild(cCancel);
  cropRow.appendChild(cDone);
  root.appendChild(cropRow);

  trim = el("div", "mm-trim");
  var tl = el("div", "mm-tl");
  tlS = el("span");
  tlL = el("span");
  tlE = el("span");
  tl.appendChild(tlS);
  tl.appendChild(tlL);
  tl.appendChild(tlE);
  trim.appendChild(tl);
  track = el("div", "mm-track");
  selBox = el("div", "mm-sel");
  h1 = el("div", "mm-h");
  h2 = el("div", "mm-h");
  track.appendChild(selBox);
  track.appendChild(h1);
  track.appendChild(h2);
  trim.appendChild(track);
  root.appendChild(trim);
  dragHandle(h1, "s");
  dragHandle(h2, "e");

  strip = el("div", "mm-strip");
  root.appendChild(strip);

  sendRow = el("div", "mm-send");
  capInp = el("textarea", "mm-cap");
  capInp.rows = 1;
  capInp.onkeydown = function (e) {
    if (e.key === "Enter" && !e.shiftKey && !window.matchMedia("(pointer: coarse)").matches) { e.preventDefault(); sendAll(); }
  };
  capInp.placeholder = "Add a caption";
  capInp.maxLength = 1000;
  capInp.oninput = function () { if (S) cur().caption = capInp.value; };
  goBtn = el("button", "mm-go", ic(I.send, 20));
  goBtn.type = "button";
  goBtn.setAttribute("aria-label", "Send");
  goBtn.onclick = sendAll;
   sendRow.appendChild(capInp);
  // uses the chat page's own emoji panel, so tabs, search and HD images are the same
  var panel = null, home = null;
  function toCaption(e) {
    var b = e.target.closest("#egrid button");
    if (!b) return;
    e.stopPropagation();
    var img = b.querySelector("img");
    capInp.setRangeText(img ? img.alt : b.textContent, capInp.selectionStart, capInp.selectionEnd, "end");
    if (S) cur().caption = capInp.value;
  }
  function closeEmo() {
    if (!panel) return;
    panel.removeEventListener("click", toCaption, true);
    panel.style.display = "none";
    home.parentNode.insertBefore(panel, home);
    home.remove();
    panel = home = null;
  }
  function openEmo() {
    panel = document.getElementById("emojipanel");
    if (!panel) return;
    home = document.createComment("emoji");
    panel.parentNode.insertBefore(home, panel);
    root.insertBefore(panel, sendRow);
    panel.addEventListener("click", toCaption, true);
    panel.style.display = "flex";
    capInp.blur();
  }
  cfg.closeEmo = closeEmo;
  var bEmo = mkBtn('<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/>', "Emoji", function () {
    if (panel) closeEmo(); else openEmo();
  });
  sendRow.insertBefore(bEmo, capInp);
  root.addEventListener("pointerdown", function (e) {
    if (panel && !panel.contains(e.target) && !bEmo.contains(e.target)) closeEmo();
  });  var ob = el("button", "mm-once", "1");
  ob.type = "button";
  ob.setAttribute("aria-label", "View once");
  ob.onclick = function () {
    if (!S) return;
    cur().once = !cur().once;
    paintTop();
    if (cur().once) say("View once is on");
  };
  sendRow.appendChild(ob);
  sendRow.appendChild(goBtn);
  root.appendChild(sendRow);

  cfg.app.appendChild(root);
}

function cur() { return S.items[S.cur]; }

/* ---------- Preview: open, build items ---------- */
function preview(list) {
  if (!cfg.app) return;
  ensureDom();
  var files = Array.prototype.slice.call(list || []);
  if (!files.length) return;
  if (files.length > MAX_ITEMS) {
    say("Only " + MAX_ITEMS + " files at a time");
    files = files.slice(0, MAX_ITEMS);
  }
  var items = [];
  files.forEach(function (f) {
    var k = kindOf(f);
    var max = k === "image" ? MAX_OTHER : MAX_BIG;
    if (f.size > max) { say((f.name || "File") + " is larger than " + (k === "image" ? "25 MB" : "2 GB")); return; }
    items.push({
      file: f, kind: k, name: f.name || (k === "image" ? "photo.jpg" : "file"),
      url: URL.createObjectURL(f), cv: null, hist: [], ops: 0, caption: "",
      dur: 0, start: 0, end: 0, noEdit: false, thumb: ""
    });
  });
  if (!items.length) return;
  if (S) closePreview(false, true);
  S = { items: items, cur: 0, mode: "view", color: "#ffffff", cropper: null, cropUrl: "" };
  items.forEach(prep);
  root.style.display = "flex";
  holdPage();
  capInp.value = "";
  paint();
}

function prep(it) {
  if (it.kind === "image") {
    var im = new Image();
    im.onload = function () {
      var w = im.naturalWidth, h = im.naturalHeight;
      var s = Math.min(1, MAX_SIDE / Math.max(w, h));
      var c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * s));
      c.height = Math.max(1, Math.round(h * s));
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      it.cv = c;
      it.thumb = it.url;
      if (!S) return;
      if (cur() === it) paint(); else paintStrip();
    };
    im.onerror = function () {
      it.noEdit = true;
      if (S && cur() === it) paint();
    };
    im.src = it.url;
  } else if (it.kind === "video") {
    var v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = function () {
      if (isFinite(v.duration) && v.duration > 0) {
        it.dur = v.duration;
        it.start = 0;
        it.end = v.duration;
        if (S && cur() === it) paintTrim();
      }
    };
    v.src = it.url;
  }
}

/* ---------- Preview: painting ---------- */
function paint() {
  if (!S) return;
  paintTop();
  paintStage();
  paintTrim();
  paintStrip();
}

function paintTop() {
  var it = cur();
  var n = S.items.length;
  var isImg = it.kind === "image" && !!it.cv && !it.noEdit;
  var crop = S.mode === "crop";
  title.textContent = n > 1 ? (S.cur + 1) + " of " + n : (it.kind === "image" ? "Photo" : it.kind === "video" ? "Video" : it.kind === "audio" ? "Audio" : "File");
  var tools = (isImg && !crop) ? "flex" : "none";
  bCrop.style.display = tools;
  bRot.style.display = tools;
  bPen.style.display = tools;
  bTxt.style.display = tools;
  bUndo.style.display = tools;
  bClose.style.display = crop ? "none" : "flex";
  bDel.style.display = crop ? "none" : "flex";
  bPen.classList.toggle("on", S.mode === "draw");
  bTxt.classList.toggle("on", S.mode === "text");
  if (!it.hist.length) bUndo.style.display = "none";
  colRow.style.display = (S.mode === "draw" || S.mode === "text") ? "flex" : "none";
  var dots = colRow.children;
  for (var i = 0; i < dots.length; i++) dots[i].classList.toggle("on", dots[i].getAttribute("data-c") === S.color);
  cropRow.style.display = crop ? "flex" : "none";
   sendRow.style.display = crop ? "none" : "flex";
  var ob = sendRow.querySelector(".mm-once");
   var noOnce = typeof cfg.noOnce === "function" ? cfg.noOnce() : !!cfg.noOnce;
  if (noOnce) it.once = false;
  if (ob) { ob.style.display = (noOnce || it.kind === "file") ? "none" : "block"; ob.classList.toggle("on", !!it.once); }
}

function paintStage() {
  var it = cur();
  if (S.cropper) { try { S.cropper.destroy(); } catch (e) {} S.cropper = null; }
  var old = stage.querySelector("video");
  if (old) { try { old.pause(); } catch (e2) {} }
  stage.innerHTML = "";
  stage.className = "mm-stage" + (S.mode === "draw" ? " draw" : "");

  if (S.mode === "crop" && it.cv && S.cropUrl) {
    var wrap = el("div", "mm-crop");
    var img = el("img");
    img.src = S.cropUrl;
    wrap.appendChild(img);
    stage.appendChild(wrap);
    S.cropper = new window.Cropper(img, { viewMode: 1, autoCropArea: 1, background: false, dragMode: "move", guides: true, checkOrientation: false });
    return;
  }
  if (it.kind === "image") {
    if (it.cv && !it.noEdit) {
      stage.appendChild(it.cv);
      bindDraw(it);
    } else {
      var im = el("img");
      im.src = it.url;
      im.style.cssText = "max-width:100%;max-height:100%;display:block";
      stage.appendChild(im);
    }
  } else if (it.kind === "video") {
    var v = el("video");
    v.src = it.url;
    v.controls = true;
    v.preload = "metadata";
    v.setAttribute("playsinline", "");
    v.ontimeupdate = function () {
      if (it.dur && v.currentTime >= it.end - 0.05) { v.pause(); v.currentTime = it.start; }
    };
    v.onplay = function () {
      if (it.dur && (v.currentTime < it.start || v.currentTime >= it.end - 0.1)) v.currentTime = it.start;
    };
    stage.appendChild(v);
  } else {
    var c = el("div", "mm-card");
    c.innerHTML = '<div class="mm-big">' + (it.kind === "audio" ? ic(I.music, 28) : (ext(it.name).toUpperCase().slice(0, 4) || ic(I.file, 28))) + "</div><b></b><span></span>";
    c.querySelector("b").textContent = it.name;
    c.querySelector("span").textContent = fmtSize(it.file.size);
    stage.appendChild(c);
  }
}

function paintTrim() {
  if (!S) return;
  var it = cur();
  var show = it.kind === "video" && it.dur > 0 && S.mode !== "crop";
  trim.style.display = show ? "block" : "none";
  if (!show) return;
  var p1 = it.start / it.dur * 100;
  var p2 = it.end / it.dur * 100;
  selBox.style.left = p1 + "%";
  selBox.style.width = (p2 - p1) + "%";
  h1.style.left = p1 + "%";
  h2.style.left = p2 + "%";
  tlS.textContent = "Start " + fmtTime(it.start);
  tlL.textContent = "Length " + fmtTime(it.end - it.start);
  tlE.textContent = "End " + fmtTime(it.end);
}

function paintStrip() {
  if (!S) return;
  strip.innerHTML = "";
  strip.style.display = (S.items.length > 1 && S.mode !== "crop") ? "flex" : "none";
  S.items.forEach(function (it, i) {
    var t = el("div", "mm-th" + (i === S.cur ? " on" : ""));
    if (it.kind === "image" && it.thumb) t.style.backgroundImage = 'url("' + it.thumb + '")';
    else t.innerHTML = it.kind === "video" ? ic(I.play, 18, true) : (it.kind === "audio" ? ic(I.music, 18) : ic(I.file, 18));
    t.onclick = function () {
      if (S.mode === "crop") return;
      S.mode = "view";
      S.cur = i;
      capInp.value = S.items[i].caption;
      paint();
    };
    strip.appendChild(t);
  });
}

function setMode(m) {
  S.mode = m;
  paintTop();
  paintStage();
}

/* ---------- Image tools ---------- */
function copyCv(o) {
  var c = document.createElement("canvas");
  c.width = o.width;
  c.height = o.height;
  c.getContext("2d").drawImage(o, 0, 0);
  return c;
}
function keepClean(it) {
  if (!it.clean && it.cv) it.clean = copyCv(it.cv);
}
function clearDraw() {
  var it = cur();
  if (!it.clean) return;
  pushHist(it);
  it.cv = copyCv(it.clean);
  it.clean = null;
  makeThumb(it);
  paint();
}
function pushHist(it) {
  if (!it.cv) return;
  var c = document.createElement("canvas");
  c.width = it.cv.width;
  c.height = it.cv.height;
  c.getContext("2d").drawImage(it.cv, 0, 0);
  c.clean = it.clean;
  it.hist.push(c);
  if (it.hist.length > 6) it.hist.shift();
  it.ops++;
}
function makeThumb(it) {
  if (!it.cv) return;
  var s = 96 / Math.max(it.cv.width, it.cv.height);
  var c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(it.cv.width * s));
  c.height = Math.max(1, Math.round(it.cv.height * s));
  c.getContext("2d").drawImage(it.cv, 0, 0, c.width, c.height);
  it.thumb = c.toDataURL("image/jpeg", 0.6);
}
function undo() {
  var it = cur();
  if (!it.hist.length) return;
  it.cv = it.hist.pop();
  it.clean = it.cv.clean || null;
  it.ops = Math.max(0, it.ops - 1);
  makeThumb(it);
  paint();
}
function rotate() {
  var it = cur();
  if (!it.cv) return;
  pushHist(it);
  var o = it.cv;
  var c = document.createElement("canvas");
  c.width = o.height;
  c.height = o.width;
  var x = c.getContext("2d");
  x.translate(c.width, 0);
  x.rotate(Math.PI / 2);
  x.drawImage(o, 0, 0);
  it.cv = c;
  if (it.clean) {
    var k = document.createElement("canvas");
    k.width = c.width;
    k.height = c.height;
    var kx = k.getContext("2d");
    kx.translate(k.width, 0);
    kx.rotate(Math.PI / 2);
    kx.drawImage(it.clean, 0, 0);
    it.clean = k;
  }
  makeThumb(it);
  paint();
}
function drawText(cv, t, p) {
  var c = cv.getContext("2d");
  var fs = Math.max(24, Math.round(cv.width / 12));
  c.font = "700 " + fs + "px system-ui, sans-serif";
  var w = c.measureText(t).width;
  var max = cv.width * 0.92;
  if (w > max) {
    fs = Math.max(12, Math.floor(fs * max / w));
    c.font = "700 " + fs + "px system-ui, sans-serif";
    w = c.measureText(t).width;
  }
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineJoin = "round";
  c.lineWidth = Math.max(3, fs / 8);
  c.strokeStyle = S.color === "#000000" ? "#ffffff" : "#000000";
  c.fillStyle = S.color;
  var half = w / 2;
  var x = Math.max(half, Math.min(cv.width - half, p.x));
  var y = Math.max(fs / 2, Math.min(cv.height - fs / 2, p.y));
  c.strokeText(t, x, y);
  c.fillText(t, x, y);
}
function bindDraw(it) {
  var cv = it.cv;
  var drawing = false;
  var last = null;
  function pos(e) {
    var r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height };
  }
  cv.onpointerdown = function (e) {
    if (S.mode === "draw") {
      e.preventDefault();
      keepClean(it);
      pushHist(it);
      drawing = true;
      last = pos(e);
      var c = cv.getContext("2d");
      c.lineCap = "round";
      c.lineJoin = "round";
      c.strokeStyle = S.color;
      c.lineWidth = Math.max(4, cv.width / 90);
      c.beginPath();
      c.moveTo(last.x, last.y);
      c.lineTo(last.x + 0.1, last.y);
      c.stroke();
      try { cv.setPointerCapture(e.pointerId); } catch (x) {}
    } else if (S.mode === "text") {
      var p = pos(e);
      var t = window.prompt("Type your text", "");
      if (t && t.trim()) {
           keepClean(it);
        pushHist(it);
        drawText(cv, t.trim(), p);
        makeThumb(it);
        paintTop();
        paintStrip();
      }
    }
  };
  cv.onpointermove = function (e) {
    if (!drawing) return;
    var p = pos(e);
    var c = cv.getContext("2d");
    c.beginPath();
    c.moveTo(last.x, last.y);
    c.lineTo(p.x, p.y);
    c.stroke();
    last = p;
  };
  function end() {
    if (!drawing) return;
    drawing = false;
    makeThumb(it);
    paintTop();
    paintStrip();
  }
  cv.onpointerup = end;
  cv.onpointercancel = end;
}

function loadCropper() {
  if (window.Cropper) return Promise.resolve();
  return new Promise(function (res, rej) {
    var l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = CROPPER_CSS;
    document.head.appendChild(l);
    var s = document.createElement("script");
    s.src = CROPPER_JS;
    s.onload = function () { res(); };
    s.onerror = function () { rej(); };
    document.head.appendChild(s);
  });
}
function startCrop() {
  var it = cur();
  if (!it.cv) return;
  loadCropper().then(function () {
    it.cv.toBlob(function (b) {
      if (!b) { say("Could not open crop"); return; }
      if (S.cropUrl) URL.revokeObjectURL(S.cropUrl);
      S.cropUrl = URL.createObjectURL(b);
      S.mode = "crop";
      paint();
    }, "image/png");
  }, function () { say("Could not load the crop tool"); });
}
function exitCrop(apply) {
  var it = cur();
  if (apply && S.cropper) {
    var c = S.cropper.getCroppedCanvas({ maxWidth: MAX_SIDE, maxHeight: MAX_SIDE });
    if (c && c.width > 0 && c.height > 0) {
      pushHist(it);
            it.clean = null;
      it.cv = c;
    }
  }
  if (S.cropper) { try { S.cropper.destroy(); } catch (e) {} S.cropper = null; }
  if (S.cropUrl) { URL.revokeObjectURL(S.cropUrl); S.cropUrl = ""; }
  S.mode = "view";
  makeThumb(it);
  paint();
}

/* ---------- Video trim handles ---------- */
function dragHandle(h, which) {
  var dragging = false;
  h.onpointerdown = function (e) {
    e.preventDefault();
    dragging = true;
    try { h.setPointerCapture(e.pointerId); } catch (x) {}
  };
  h.onpointermove = function (e) {
    if (!dragging || !S) return;
    var it = cur();
    if (!it.dur) return;
    var r = track.getBoundingClientRect();
    var t = (e.clientX - r.left) / r.width * it.dur;
    t = Math.max(0, Math.min(it.dur, t));
    var gap = Math.min(1, it.dur / 2);
    if (which === "s") it.start = Math.max(0, Math.min(t, it.end - gap));
    else it.end = Math.min(it.dur, Math.max(t, it.start + gap));
    var v = stage.querySelector("video");
    if (v) { try { v.currentTime = which === "s" ? it.start : it.end; } catch (y) {} }
    paintTrim();
  };
  function end() { dragging = false; }
  h.onpointerup = end;
  h.onpointercancel = end;
}

/* ---------- Remove, close, send ---------- */
function removeCur() {
  var it = cur();
  try { URL.revokeObjectURL(it.url); } catch (e) {}
  S.items.splice(S.cur, 1);
  if (!S.items.length) { closePreview(true); return; }
  if (S.cur >= S.items.length) S.cur = S.items.length - 1;
  S.mode = "view";
  capInp.value = cur().caption;
  paint();
}
var held = false, skipPop = false, askBox = null, backWrapped = false;
function closeAsk() {
  if (askBox) { askBox.remove(); askBox = null; }
}
function askDiscard() {
  if (!S || askBox) return;
  var n = S.items.length, k = cur().kind;
  askBox = el("div");
  askBox.style.cssText = "position:fixed;inset:0;background:rgba(40,40,60,.35);z-index:400;display:flex;align-items:center;justify-content:center;padding:16px";
  var box = el("div");
  box.style.cssText = "width:100%;max-width:280px;box-sizing:border-box;background:#fff;color:#222;border-radius:20px;padding:22px 18px 16px;text-align:center";
  box.innerHTML = '<div style="width:52px;height:52px;margin:0 auto 12px;border-radius:50%;background:#EEEDFE;color:#534AB7;display:flex;align-items:center;justify-content:center">' + ic(I.del, 24) + '</div>' +
    '<div style="font-size:18px;font-weight:600"></div><div style="font-size:13px;color:#777;margin:6px 0 18px">It has not been sent yet.</div><div style="display:flex;gap:10px"></div>';
  box.children[1].textContent = "Discard " + (n > 1 ? n + " files" : k === "image" ? "photo" : k) + "?";
  function add(label, bg, color, fn) {
    var b = el("button");
    b.type = "button";
    b.textContent = label;
    b.style.cssText = "flex:1;padding:11px;border:0;border-radius:22px;font-size:14px;font-weight:600;font-family:inherit;cursor:pointer;background:" + bg + ";color:" + color;
    b.onclick = fn;
    box.children[3].appendChild(b);
  }
  add("Keep editing", "#f2f2f6", "#222", closeAsk);
  add("Discard", "#FCEBEB", "#A32D2D", function () { closePreview(); });
  askBox.appendChild(box);
  cfg.app.appendChild(askBox);
}
function holdPage() {
  if (!backWrapped && typeof window.__mcBack === "function") {
    var oldBack = window.__mcBack;
    backWrapped = true;
    window.__mcBack = function () {
      if (!S) return oldBack();
      if (askBox) closeAsk(); else askDiscard();
      return "handled";
    };
  }
  if (!held) { history.pushState({ mmPv: 1 }, ""); held = true; }
  root.ontouchmove = function (e) {
    if (!e.target.closest("#emojipanel,.mm-cap,.mm-strip")) e.preventDefault();
  };
}
function releasePage() {
  if (!held) return;
  held = false;
  if (history.state && history.state.mmPv) { skipPop = true; history.back(); }
}
if (history.state && history.state.mmPv) history.replaceState(null, "");
window.addEventListener("popstate", function (e) {
  if (skipPop) { skipPop = false; e.stopImmediatePropagation(); return; }
  if (!S || !held) return;
  e.stopImmediatePropagation();
  history.pushState({ mmPv: 1 }, "");
  if (askBox) closeAsk();
  else if (S.mode === "crop") exitCrop(false);
  else askDiscard();
}, true);
window.addEventListener("beforeunload", function (e) {
  if (S) { e.preventDefault(); e.returnValue = ""; }
});
function closePreview(skipRevoke, keepHist) {
  if (!S) return;
   closeAsk();
  if (cfg.closeEmo) cfg.closeEmo();
  if (!keepHist) releasePage();
  if (S.cropper) { try { S.cropper.destroy(); } catch (e) {} }
  if (S.cropUrl) URL.revokeObjectURL(S.cropUrl);
  var v = stage.querySelector("video");
  if (v) { try { v.pause(); } catch (e2) {} }
  if (!skipRevoke) {
    S.items.forEach(function (it) { try { URL.revokeObjectURL(it.url); } catch (e3) {} });
  }
  S = null;
  root.style.display = "none";
  stage.innerHTML = "";
}
function toBlob(cv, q) {
  var f = document.createElement("canvas");
  f.width = cv.width;
  f.height = cv.height;
  var x = f.getContext("2d");
  x.fillStyle = "#ffffff";
  x.fillRect(0, 0, f.width, f.height);
  x.drawImage(cv, 0, 0);
  return new Promise(function (res) { f.toBlob(function (b) { res(b); }, "image/jpeg", q); });
}
function r1(x) { return Math.round(x * 10) / 10; }

/* ---------- Big files (Backblaze B2) ---------- */
async function bigApi(path, body) {
  var r = await fetch("/api/bigfile" + path, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + localStorage.getItem("mychat_token") }, body: JSON.stringify(body || {}) });
  var d = await r.json();
  if (!r.ok) throw new Error(d.error || "Upload failed");
  return d;
}
function bigPut(url, file) {
  return new Promise(function (ok, no) {
    var x = new XMLHttpRequest();
    x.open("PUT", url);
    x.upload.onprogress = function (e) { if (e.lengthComputable) say("Uploading " + Math.floor(e.loaded * 100 / e.total) + "%. Keep this chat open"); };
    x.onload = function () { if (x.status >= 200 && x.status < 300) ok(); else no(new Error("Upload failed (" + x.status + ")")); };
    x.onerror = function () { no(new Error("Network lost, send again")); };
    x.send(file);
  });
}
async function sendBig(it) {
  if (it.once) { say("View once is not for files over 25 MB"); return false; }
  try {
    var group = /group/i.test(location.pathname);
    var chatId = Number(new URLSearchParams(location.search).get("id"));
    var a = await bigApi("/start", { chatId: chatId, group: group, size: it.file.size, name: it.name });
    await bigPut(a.url, it.file);
    await bigApi("/" + a.id + "/done");
    var head = "\uD83D\uDCE6 " + it.name.slice(-100) + " (" + fmtSize(it.file.size) + ")";
    var text = (it.caption ? it.caption.slice(0, 1500) + "\n" : "") + head + "\n" + location.origin + "/bigfile.html?id=" + a.id;
    return await cfg.emit({ text: text });
  } catch (e) {
    say(e.message);
    return false;
  }
}
async function sendOne(it) {
  if (it.kind !== "image" && it.file.size > MAX_OTHER && (!cfg.queue || it.once)) return sendBig(it);
  var blob = it.file;
  var name = it.name;
  if (it.kind === "image" && (it.ops > 0 || it.file.size > MAX_IMG)) {
    if (!it.cv) { say(name + " is too large"); return false; }
    blob = await toBlob(it.cv, 0.9);
    if (blob && blob.size > MAX_IMG) blob = await toBlob(it.cv, 0.7);
    if (!blob || blob.size > MAX_IMG) { say(name + " is too large"); return false; }
    name = name.replace(/\.[^.]+$/, "") + ".jpg";
  }
    function qIt() {
    return cfg.queue({
          blob: blob, kind: it.kind, name: name, caption: it.caption || "", once: !!it.once,
      trim: (it.kind === "video" && it.dur > 0) ? { start: it.start, end: it.end, dur: it.dur } : null
    });
  }
  if (cfg.queue) return qIt();
  var url = await upload(blob, it.kind, name);
  if (!url) { say("Upload failed: " + name); return false; }
  if (it.kind === "video" && it.dur > 0) {
    var tr = [];
    if (it.start > 0.05) tr.push("so_" + r1(it.start));
    if (it.end < it.dur - 0.05) tr.push("eo_" + r1(it.end));
    if (tr.length) url = url.replace("/upload/", "/upload/" + tr.join(",") + "/");
  }
  if (url.length > 500) { say("Link is too long: " + name); return false; }
  var extra = it.kind === "image"
    ? { text: it.caption || "", image: url }
     : { text: it.caption || "", media: { url: url, type: it.kind, name: name } };
  if (it.once) extra.once = true;
  return cfg.emit(extra);
}
async function sendAll() {
  if (!S) return;
  var items = S.items.slice();
  closePreview(true);
  for (var i = 0; i < items.length; i++) {
    say(items.length > 1 ? "Sending " + (i + 1) + " of " + items.length + "..." : "Sending...");
    var ok = false;
    try { ok = await sendOne(items[i]); } catch (e) { ok = false; }
    try { URL.revokeObjectURL(items[i].url); } catch (e2) {}
    if (!ok) say("Could not send " + items[i].name);
  }
}

/* ---------- In-app video player ---------- */
var pl = null, plVid = null;
function ensurePlayer() {
  if (pl) return;
  addCss();
  pl = el("div", "mm-pl");
  var b = el("div", "mm-bar");
  var x = mkBtn(I.x, "Close", closePlayer);
  var t = el("div", "mm-t", "Video");
  var d = mkBtn(I.down, "Download", function () { if (plVid && plVid.getAttribute("data-url")) download(plVid.getAttribute("data-url"), "video"); });
  b.appendChild(x);
   b.appendChild(t);
  b.appendChild(mkBtn('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>', "Share", function () {
    var u = plVid.getAttribute("data-url");
    if (u) { closePlayer(); shareInApp(u, "video.mp4"); }
  }));
  b.appendChild(d);
  plVid = el("video");
  plVid.controls = true;
  plVid.setAttribute("playsinline", "");
  pl.appendChild(b);
  pl.appendChild(plVid);
  cfg.app.appendChild(pl);
}
function openVideo(url) {
  ensurePlayer();
  plVid.setAttribute("data-url", url);
  plVid.src = url;
  pl.style.display = "flex";
  var p = plVid.play();
  if (p && p.catch) p.catch(function () {});
}
function closePlayer() {
  if (!pl) return;
  try { plVid.pause(); } catch (e) {}
  plVid.removeAttribute("src");
  plVid.removeAttribute("data-url");
  try { plVid.load(); } catch (e2) {}
  pl.style.display = "none";
}

/* ---------- File card (View / Download) and file viewer ---------- */
var fo = null, foBig, foName, foSub, foView, foDl, foClose, foCur = null;
var fv = null, fvTitle, fvFrame, fvDl;

function ensureFileCard() {
  if (fo) return;
  addCss();
  fo = el("div", "mm-ov");
  var box = el("div", "mm-fbox");
  foBig = el("div", "mm-fico");
  foName = el("div", "mm-fn");
  foSub = el("div", "mm-sub");
  var acts = el("div", "mm-acts");
  foView = el("button", "mm-act", "View");
  foView.type = "button";
  foDl = el("button", "mm-act", "Download");
  foDl.type = "button";
  foClose = el("button", "mm-act no", "Cancel");
  foClose.type = "button";
  box.appendChild(foBig);
  box.appendChild(foName);
  box.appendChild(foSub);
  acts.appendChild(foView);
  acts.appendChild(foDl);
  acts.appendChild(foClose);
  box.appendChild(acts);
  fo.appendChild(box);
  fo.onclick = function (e) { if (e.target === fo) fo.style.display = "none"; };
  foClose.onclick = function () { fo.style.display = "none"; };
  foDl.onclick = function () { if (foCur) download(foCur.url, foCur.name); };
  foView.onclick = function () {
    if (!foCur) return;
    fo.style.display = "none";
    openViewer(foCur.url, foCur.name);
  };
  cfg.app.appendChild(fo);
}
function openFile(m) {
  ensureFileCard();
  var raw = m.media_name || "File";
  var locked = /^fk1:/.test(raw);
  var name = realName(raw);
  var e = ext(name, m.media_url);
  foCur = { url: m.media_url, name: raw };
  foBig.innerHTML = ic(I.file, 24);
  foName.textContent = name;
  foSub.textContent = locked ? "Locked file" : (e ? e.toUpperCase() + " file" : "File");
  foView.style.display = e === "pdf" ? "" : "none";
  // PDF: View, Download, then Cancel below. Others: Cancel and Download side by side.
  foClose.style.flexBasis = e === "pdf" ? "100%" : "0";
  foClose.style.order = e === "pdf" ? "0" : "-1";
  fo.style.display = "flex";
}
function ensureViewer() {
  if (fv) return;
  addCss();
  fv = el("div", "mm-fv");
  var b = el("div", "mm-bar");
  var back = mkBtn(I.back, "Back", closeViewer);
  fvTitle = el("div", "mm-t");
  fvDl = mkBtn(I.down, "Download", function () { if (foCur) download(foCur.url, foCur.name); });
  b.appendChild(back);
  b.appendChild(fvTitle);
  b.appendChild(fvDl);
  fvFrame = el("iframe");
  fvFrame.setAttribute("referrerpolicy", "no-referrer");
  var note = el("div", "mm-note", "Preview not loading? Tap the download icon.");
  fv.appendChild(b);
  fv.appendChild(fvFrame);
  fv.appendChild(note);
  cfg.app.appendChild(fv);
}
var pdfRun = 0;
function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve();
  return new Promise(function (ok, no) {
    var sc = document.createElement("script");
    sc.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    sc.onload = function () {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      ok();
    };
    sc.onerror = function () { sc.remove(); no(); };
    document.head.appendChild(sc);
  });
}
function openViewer(url, name) {
  ensureViewer();
  var run = ++pdfRun;
  var p = /^fk1:([^:]+):/.exec(name || "");
  fvTitle.textContent = realName(name);
  fvFrame.style.display = "none";
  var old = fv.querySelector(".mm-pdf");
  if (old) old.remove();
  var box = el("div", "mm-pdf");
  box.style.cssText = "flex:1;overflow:auto;background:#555;color:#fff;text-align:center";
  box.textContent = "Opening...";
  fv.insertBefore(box, fvFrame);
  fv.style.display = "flex";
  fetch(url)
    .then(function (r) { if (!r.ok) throw new Error("load"); return r.blob(); })
    .then(function (b) { return p ? window.MyChatE2E.unlockFile(b, p[1], "application/pdf") : b; })
    .then(function (b) { return Promise.all([b.arrayBuffer(), loadPdfJs()]); })
    .then(function (r) { return window.pdfjsLib.getDocument({ data: r[0], isEvalSupported: false }).promise; })
    .then(function (doc) {
      box.textContent = "";
      function page(n) {
        if (run !== pdfRun || n > doc.numPages) return;
        return doc.getPage(n).then(function (pg) {
          var v = pg.getViewport({ scale: 1.5 });
          var c = document.createElement("canvas");
          c.width = v.width;
          c.height = v.height;
          c.style.cssText = "display:block;width:100%;margin:0 auto 8px";
          box.appendChild(c);
          return pg.render({ canvasContext: c.getContext("2d"), viewport: v }).promise.then(function () { return page(n + 1); });
        });
      }
      return page(1);
    })
    .catch(function () { box.textContent = "Could not open. Tap the download icon."; });
}
function closeViewer() {
  if (!fv) return;
  pdfRun++;
  var old = fv.querySelector(".mm-pdf");
  if (old) old.remove();
  fv.style.display = "none";
}

/* ---------- locked voice notes ---------- */
var voiceOpen = {};
function openVoice(au, url, name) {
  var p = name.split(":");
  if (!voiceOpen[url]) {
    voiceOpen[url] = fetch(url)
      .then(function (r) { if (!r.ok) throw new Error("load"); return r.blob(); })
      .then(function (b) { return window.MyChatE2E.unlockFile(b, p[1], p[2]); })
      .then(function (b) { return URL.createObjectURL(b); });
  }
  voiceOpen[url].then(function (u) { au.src = u; }).catch(function () { delete voiceOpen[url]; });
}
/* ---------- voice player: length first, long slider below ---------- */
var voiceAud = {};
function clock(s) {
  s = Math.max(0, Math.floor(s || 0));
  return Math.floor(s / 60) + ":" + ("0" + s % 60).slice(-2);
}
function voicePlayer(m, selecting) {
  var url = m.media_url;
  var au = voiceAud[url] || (voiceAud[url] = new Audio());
  au.preload = "auto";
  if (!au.getAttribute("src")) {
    if (/^vk1:/.test(m.media_name || "")) openVoice(au, url, m.media_name);
    else au.src = url;
  }
  var box = document.createElement("div");
  box.style.cssText = "width:240px;max-width:100%;margin-bottom:3px;";
  box.innerHTML = '<div style="display:flex;align-items:center;gap:8px">' +
    '<button type="button" style="width:38px;height:38px;flex:none;border:0;border-radius:50%;background:#0a9d12;color:#fff;cursor:pointer"></button>' +
    '<input type="range" min="0" max="1" step="0.1" value="0" aria-label="Voice position" style="flex:1;min-width:0;height:28px;accent-color:#0a9d12"></div>' +
    '<div style="display:flex;justify-content:space-between;font-size:12px;font-weight:500;padding-left:46px"><span></span><span></span></div>';
  var btn = box.querySelector("button"), seek = box.querySelector("input"), t = box.querySelectorAll("span");
  function paint() {
    if (au.fixing) return;
    var d = isFinite(au.duration) ? au.duration : 0;
    seek.max = d || 1;
    seek.value = au.currentTime;
    btn.textContent = au.paused ? "\u25B6" : "\u275A\u275A";
    btn.setAttribute("aria-label", au.paused ? "Play" : "Pause");
    t[0].textContent = clock(au.currentTime);
    t[1].textContent = d ? clock(d) : "--:--";
  }
  // recorded voice notes have no length at first: jump to the end once to find it
  au.onloadedmetadata = function () {
    if (au.duration === Infinity) { au.fixing = true; au.currentTime = 1e7; }
    paint();
  };
  au.ondurationchange = function () {
    if (au.fixing && isFinite(au.duration)) { au.fixing = false; au.currentTime = 0; }
    paint();
  };
  au.onplay = function () {
    Object.keys(voiceAud).forEach(function (k) { if (voiceAud[k] !== au) voiceAud[k].pause(); });
    paint();
  };
  au.ontimeupdate = au.onpause = au.onended = au.onseeked = paint;
  btn.onclick = function (ev) {
    if (selecting()) return;
    ev.stopPropagation();
    if (au.paused) au.play().catch(function () {});
    else au.pause();
  };
  seek.oninput = function () { if (isFinite(au.duration)) au.currentTime = Number(seek.value); };
  // dragging the slider must not swipe or select the message
  ["click", "touchstart", "touchmove", "touchend", "pointerdown", "mousedown"].forEach(function (n) {
    seek.addEventListener(n, function (ev) { ev.stopPropagation(); });
  });
  paint();
  return box;
}
/* ---------- Media inside a chat bubble (video, audio, file) ---------- */
function bubble(b, m, sel) {
  if (!m || (!m.media_url && !m.view_once)) return;
  addCss();
  function selecting() { return sel ? sel() > 0 : false; }
  if (m.view_once && (m.media_type === "video" || m.media_type === "audio")) {
    var oc = el("div", "mm-oc" + (m.once_opened ? " done" : ""));
    var oi = el("div", "mm-oi");
    oi.textContent = "1";
    var ot = el("div", "mm-fm");
    var ob2 = el("b");
    ob2.textContent = m.once_opened ? "Opened" : (m.media_type === "video" ? "Video" : "Voice message");
    var os = el("span");
    os.textContent = m.once_opened ? "" : "Tap to view once";
    ot.appendChild(ob2);
    ot.appendChild(os);
    oc.appendChild(oi);
    oc.appendChild(ot);
    oc.onclick = function (ev) {
      if (selecting() || m.once_opened) return;
      ev.stopPropagation();
      if (cfg.openOnce) cfg.openOnce(m);
    };
    b.appendChild(oc);
    return;
  }

  if (m.media_type === "video") {
    var w = el("div", "mm-vt");
         var v = el("video");
    v.src = m.media_url + "#t=0.1";
    v.preload = "metadata";
    v.muted = true;
    v.setAttribute("playsinline", "");
    var pp = el("div", "mm-vp", ic(I.play, 22, true));
    w.appendChild(v);
    w.appendChild(pp);
    w.onclick = function (ev) {
      if (selecting()) return;
      ev.stopPropagation();
      if (window.MyChatPlayVideo) window.MyChatPlayVideo(m);
      else openVideo(m.media_url);
    };
      b.appendChild(w);
    if (!m.text) b.classList.add("imgonly");
  } else if (/^fp1:/.test(m.media_name || "")) {
      b.appendChild(lockedPhoto(m, selecting));
      if (!m.text) b.classList.add("imgonly");
  } else if(m.media_type === "audio") {
      b.appendChild(voicePlayer(m, selecting));
  } else {
       var name = realName(m.media_name);
    var e = ext(name, m.media_url);
    var c = el("div", "mm-fc");
    var fi = el("div", "mm-fi");
    fi.textContent = e ? e.toUpperCase().slice(0, 4) : "FILE";
    var fm = el("div", "mm-fm");
    var nb = el("b");
    nb.textContent = name;
    var sp = el("span");
    sp.textContent = e === "pdf" ? "Tap to view or download" : "Tap to download";
    fm.appendChild(nb);
    fm.appendChild(sp);
    c.appendChild(fi);
    c.appendChild(fm);
    c.onclick = function (ev) {
      if (selecting()) return;
      ev.stopPropagation();
      openFile(m);
    };
    b.appendChild(c);
  }
}
/* ---------- Share inside MyChat: pick chats, then the edit page ---------- */
async function shareInApp(url, name) {
  say("Preparing...");
  try {
    var saved = window.MyChatFiles ? await window.MyChatFiles.get(url) : null;
    var r = await fetch(saved || url);
    if (!r.ok) throw new Error("gone");
    var blob = await r.blob();
    var type = blob.type || (/\.mp4$/.test(name) ? "video/mp4" : "image/jpeg");
    await caches.delete("mychat-share");
    var c = await caches.open("mychat-share");
    await c.put("/share-file/0", new Response(blob, { headers: { "Content-Type": type } }));
    await c.put("/share-meta", new Response(JSON.stringify({ files: [{ name: name, type: type }] })));
    var here = location.pathname.split("/").pop() + location.search;
    location.replace("share.html#back=" + encodeURIComponent(here));
  } catch (e) { say("Could not share"); }
}
/* ---------- Public API ---------- */
function lockedPhoto(m, selecting) {
  var p = m.media_name.split(":");
  var im = el("img", "mimg");
  if (!voiceOpen[m.media_url]) {
    voiceOpen[m.media_url] = fetch(m.media_url)
      .then(function (r) { if (!r.ok) throw new Error("load"); return r.blob(); })
      .then(function (b) { return window.MyChatE2E.unlockFile(b, p[1], "image/jpeg"); })
      .then(function (b) { return URL.createObjectURL(b); });
  }
  voiceOpen[m.media_url].then(function (u) { im.src = u; m._photo = u; }).catch(function () { delete voiceOpen[m.media_url]; im.alt = "Could not open photo"; });
  im.onclick = function (ev) {
    if (selecting() || !im.src) return;
    ev.stopPropagation();
   if (window.openViewer) { window.openViewer(m.id); return; }
    var full = el("div");
    full.style.cssText = "position:fixed;inset:0;z-index:2147483000;background:#000;display:flex;align-items:center;justify-content:center";
    var big = el("img");
    big.src = im.src;
    big.style.cssText = "max-width:100%;max-height:100%";
    full.appendChild(big);
    full.onclick = function () { full.remove(); };
    document.body.appendChild(full);
  };
  return im;
}
   window.MyChatMedia = {
  setup: function (o) {
        cfg.app = o.app;
    cfg.emit = o.emit;
        cfg.queue = o.queue || null;
    cfg.onSave = o.onSave || null;
       cfg.openOnce = o.openOnce || null;
    cfg.noOnce = o.noOnce || null;
    addCss();
  },
  preview: preview,
  bubble: bubble,
  openVideo: openVideo,
  openFile: openFile,
  share: shareInApp,
  download: download
};
})();
