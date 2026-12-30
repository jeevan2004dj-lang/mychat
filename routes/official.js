<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">
<title>MyChat Official</title>
 <link rel="manifest" href="/manifest.json">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='22' fill='%234caf7a'/%3E%3Ctext x='50' y='68' font-size='56' text-anchor='middle' fill='white'%3EM%3C/text%3E%3C/svg%3E">
<script src="lock.js"></script>
  <script src="panic.js"></script>
<link rel="stylesheet" href="style.css">
<script src="appearance.js"></script>
   <link href="https://fonts.googleapis.com/css2?family=Noto+Color+Emoji&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
<style>
  #err { position: absolute; left: 0; right: 0; bottom: 76px; z-index: 40; margin: 0; text-align: center; pointer-events: none; }
  html, body { position: fixed; inset: 0; width: 100%; overflow: hidden; }
  .app { position: absolute; top: 0; left: 50%; transform: translateX(-50%); height: 100%; }

  /* When shown on the right side of the laptop screen */
  html.embed .app {
    position: relative !important; left: auto !important; top: auto !important;
    transform: none !important; width: 100% !important; max-width: none !important;
    height: 100% !important; border-radius: 0 !important; box-shadow: none !important;
  }
  html.embed .back { display: none; }

  .chatbar { flex: none; height: 72px; box-sizing: border-box; border-bottom: 1px solid var(--bd); }
  .chatbar .who { flex: 1; min-width: 0; }
   #nm.disap::after { width: 16px !important; height: 16px !important; filter: brightness(0.3); }
  html:not([data-theme="light"]) #nm.disap::after { filter: none; }
   #nm.disap::after { content: ""; display: inline-block; width: 14px; height: 14px; margin-left: 5px; vertical-align: -2px; background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238a8a8a' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='13' r='8'/%3E%3Cpath d='M12 9v4l2 2'/%3E%3Cpath d='M9 2h6'/%3E%3C/svg%3E") center / contain no-repeat; }
  .chatbar .avatar { width: 44px; height: 44px; flex: none; }
  .chatbar .count { flex: 1; font-size: 18px; font-weight: 600; }
  #selbar { overflow-x: auto; scrollbar-width: none; }
  #selbar::-webkit-scrollbar { display: none; }
  #selbar .count { flex: 1 0 auto; min-width: 30px; }
    #selbar { gap: 8px; padding-right: 10px; }
  #selbar .iconbtn { padding: 9px 10px !important; }
    #selAll, #selReply, #selPin, #selRemind { display: none !important; }
  .iconbtn svg, .back svg { display: block; }
  .inputbar { flex: none; align-items: center; }
  .inputbar .iconbtn { flex: none; }
  .status.typing { color: var(--accent); font-weight: 600; }

  /* messages area */
  .mwrap { position: relative; flex: 1; min-height: 0; display: flex; }
  .msgs {
    flex: 1; min-height: 0; gap: 0; padding: 8px 6px;
    overscroll-behavior: contain; overflow-anchor: none;
  }
  .emptynote { align-self: center; margin-top: 30px; color: var(--sub); font-size: 14px; }
  .olderrow { align-self: center; padding: 6px 12px; font-size: 12px; color: var(--sub); cursor: pointer; }
  .dayline { align-self: center; margin: 10px 0 6px; }
  .dayline span {
    display: inline-block; background: var(--inb); border: 1px solid var(--bd); color: var(--sub);
    font-size: 12px; padding: 4px 10px; border-radius: 10px; box-shadow: 0 1px 1px rgba(0,0,0,0.05);
  }
  .unreadline { align-self: stretch; margin: 10px 0 6px; text-align: center; background: rgba(128,128,128,0.18); color: var(--txt); font-size: 12px; font-weight: 600; padding: 5px 10px; }

  .mrow {
    display: flex; width: 100%; padding: 4px 14px;
    user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
    -webkit-tap-highlight-color: transparent;
  }
  .mrow.out { justify-content: flex-end; }
  .mrow.sel { background: rgba(128,128,128,0.25); }
  .mcol { display: flex; flex-direction: column; max-width: 88%; min-width: 0; }
  .mrow.out .mcol { align-items: flex-end; }
  .mrow.in .mcol { align-items: flex-start; }
  @media (min-width: 700px) { .mcol { max-width: 75%; } }

  .mcol .msg {
    position: relative; max-width: 100%; padding: 6px 9px 6px 10px; border-radius: 12px;
    font-size: var(--msg-size); line-height: 1.35; box-shadow: 0 1px 0.5px rgba(0,0,0,0.08);
  }
   .mcol .msg.in { border-top-left-radius: 3px; }
  .mcol .msg.out { border-top-right-radius: 3px; }
    .mrow.in + .mrow.in .msg.in { border-top-left-radius: 12px; }
  html[data-theme="light"] .mwrap { background: #ffffff; }
  html[data-theme="light"] .msgs { background-color: #ffffff; background-image: linear-gradient(rgba(0,0,0,var(--wp-dim,0)), rgba(0,0,0,var(--wp-dim,0))), var(--wp-img, none); background-size: auto, var(--wp-size, auto); background-position: 0 0, center; }
  .mcol .msg.in { background: var(--in-bub, var(--inb)); color: var(--in-txt, var(--txt)); }
    html.sky .msgs {
    --sky-fade: 0.72;
    --sky-edge: 0.95;
    --sky-edge-h: 44px;
    background-color: var(--sky-bg, #eaf5ff);
    background-image:
      linear-gradient(to bottom, rgba(255,255,255,var(--sky-edge)), rgba(255,255,255,0)),
      linear-gradient(to top, rgba(255,255,255,var(--sky-edge)), rgba(255,255,255,0)),
      linear-gradient(rgba(255,255,255,var(--sky-fade)), rgba(255,255,255,var(--sky-fade))),
      var(--sky-img);
    background-size: 100% var(--sky-edge-h), 100% var(--sky-edge-h), 100% 100%, 100% auto;
    background-position: top, bottom, 0 0, top center;
    background-repeat: no-repeat;
  }
  .mrow.out + .mrow.out .msg.out { border-top-right-radius: 12px; }
    html.sky .mcol .msg.in:not(.haspic) { background: var(--in-bub, #ffffff); }
  .msg::after { content: ""; display: block; clear: both; }
  .mtext { white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
  .mtext a { color: inherit; text-decoration: underline; }
  .msg.deleted .mtext { font-style: italic; color: var(--sub); }
  .meta {
    float: right; margin: 7px 0 -3px 12px; font-size: 11px; color: var(--sub);
    display: inline-flex; align-items: center; gap: 3px; line-height: 1;
  }
  .meta .edited { font-style: italic; }
  .meta .stm { color: #e0a800; font-size: 12px; }
  .tick { display: inline-flex; align-items: center; margin-left: 2px; color: #667781; vertical-align: middle; }
  .tick.seen { color: #34b7f1; }
  .tick svg { display: block; }
  .tick { transition: color .6s ease .3s; }
  .tick.tk3 { color: #34b7f1; }
  .tick path { stroke-dasharray: 1; stroke-dashoffset: 1; transition: stroke-dashoffset .4s ease-out; }
  .tick.tk1 .p1, .tick.tk2 .p1, .tick.tk3 .p1, .tick.tk2 .p2, .tick.tk3 .p2 { stroke-dashoffset: 0; }
  .tick .p2 { transition-delay: .2s; }
  .fwd { font-size: 12px; color: var(--sub); font-style: italic; margin-bottom: 2px; }
  .quote {
    background: rgba(128,128,128,0.15); border-left: 4px solid var(--accent); border-radius: 6px;
    padding: 4px 8px; margin-bottom: 4px; cursor: pointer; font-size: 13px; min-width: 120px;
  }
  .quote .qn { font-weight: 600; color: var(--sub); font-size: 12px; }
  .quote .qt { color: var(--txt); opacity: 0.8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .srq { display: flex; align-items: stretch; gap: 8px; background: rgba(128,128,128,0.15); border-left: 4px solid #8f5fe0; border-radius: 6px; padding: 4px 4px 4px 8px; margin-bottom: 4px; min-width: 180px; overflow: hidden; }
  .srq-tx { flex: 1; min-width: 0; align-self: center; }
  .srq-n { font-weight: 600; color: #8f5fe0; font-size: 12px; }
  .srq-t { color: var(--txt); opacity: 0.8; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .srq-th { flex: none; width: 46px; height: 46px; border-radius: 4px; background: #555 center/cover no-repeat; color: #fff; font-weight: 700; font-size: 14px; display: flex; align-items: center; justify-content: center; }
  .reacts { display: flex; gap: 3px; margin: -7px 6px 4px; position: relative; z-index: 1; }
  .rp {
    background: var(--inb); border: 1px solid var(--bd); border-radius: 12px;
    padding: 1px 6px; font-size: 16px; box-shadow: 0 1px 2px rgba(0,0,0,0.12);
  }
  .rp.mine { border-color: var(--accent); background: var(--bar); }
  .rp .rpn { font-size: 11px; font-weight: 600; margin-left: 3px; color: var(--sub); }
  .meta .tick { width: 18px; height: 11px; overflow: visible; justify-content: flex-end; }
   .mrow.flash .msg { animation: flashbox 1.4s ease-out; }
  .pend-ov { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,0.35); border-radius: 12px; z-index: 2; }
  .pend-ring { position: relative; display: flex; align-items: center; justify-content: center; }
  .pend-ring .pr-t { position: absolute; font-size: 13px; font-weight: 600; color: #1c2a21; }
  @keyframes flashbox {
    0%, 55% { box-shadow: 0 0 0 4px rgba(76,175,122,0.6); }
    100% { box-shadow: 0 1px 0.5px rgba(0,0,0,0.08); }
  }

  /* poll and location bubbles */
  .poll { min-width: 220px; max-width: 100%; }
  .poll .pq { font-weight: 600; margin-bottom: 2px; overflow-wrap: anywhere; }
  .poll .ph { font-size: 12px; color: var(--sub); margin-bottom: 6px; }
  .popt { position: relative; padding: 7px 8px; margin-bottom: 5px; border-radius: 8px; background: rgba(128,128,128,0.12); cursor: pointer; overflow: hidden; }
  .popt .pbar { position: absolute; left: 0; top: 0; bottom: 0; background: rgba(76,175,122,0.28); width: 0; }
  .popt .prow { position: relative; display: flex; align-items: center; gap: 8px; }
  .popt .pck { width: 18px; height: 18px; border-radius: 50%; border: 2px solid var(--sub); flex: none; display: flex; align-items: center; justify-content: center; font-size: 11px; color: #fff; }
  .poll.multi .popt .pck { border-radius: 4px; }
  .popt.on .pck { background: var(--accent); border-color: var(--accent); }
  .popt .pt { flex: 1; min-width: 0; font-size: 14px; overflow-wrap: anywhere; }
  .popt .pn { font-size: 13px; color: var(--sub); flex: none; }
  .poll .pf { display: flex; align-items: center; justify-content: space-between; font-size: 12px; color: var(--sub); margin-top: 2px; }
  .poll .pv { border: 0; background: none; color: var(--accent); font-weight: 600; font-size: 12px; cursor: pointer; padding: 2px 0; }
  .loc { min-width: 200px; }
  .loc .lt { font-weight: 600; overflow-wrap: anywhere; }
  .loc .lc { font-size: 12px; color: var(--sub); margin: 2px 0 4px; }
  .loc .la { display: inline-block; margin-right: 12px; font-size: 14px; color: var(--accent); font-weight: 600; text-decoration: underline; }
    /* New poll card */
    .poll { --pc: #bfdbfe; --pcl: #eff6ff; --pcd: #bfdbfe; background: #fff; color: #1e293b; border: 2px solid var(--pc); border-radius: 14px; padding: 12px; min-width: 240px; }
     .poll.c-yellow { --pc: #fef08a; --pcl: #fefce8; --pcd: #fef08a; }
  .poll.c-yellow .pl-crown { background: #fff; border-color: #334155; color: #334155; }
  .poll.c-green { --pc: #bbf7d0; --pcl: #f0fdf4; --pcd: #bbf7d0; }
  .poll.c-purple { --pc: #e9d5ff; --pcl: #faf5ff; --pcd: #e9d5ff; }
  .poll.c-pink { --pc: #fecdd3; --pcl: #fff1f2; --pcd: #fecdd3; }
  .pl-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; margin-bottom: 4px; }
  .pl-q { font-size: 15px; font-weight: 700; color: #0f172a; line-height: 1.35; overflow-wrap: anywhere; }
  .pl-timer { display: inline-flex; align-items: center; gap: 3px; background: #f8fafc; border: 1px solid #e2e8f0; color: #475569; font-size: 11px; font-weight: 600; padding: 3px 7px; border-radius: 12px; white-space: nowrap; flex: none; }
  .pl-timer.urgent { background: #fef2f2; border-color: #fecaca; color: #b91c1c; }
  .pl-sub { font-size: 12px; color: #64748b; margin-bottom: 10px; }
  .pl-reopen { margin-bottom: 10px; padding: 6px 10px; border-radius: 8px; background: #fffbeb; border: 1px solid #fde68a; color: #92400e; font-size: 12px; font-weight: 600; }
  .pl-opt { position: relative; border-radius: 12px; border: 1.5px solid #94a3b8; background: #fff; cursor: pointer; overflow: hidden; margin-bottom: 10px; }
  .pl-opt.on { border-color: var(--pc); background: var(--pcl); }
  .pl-bar { position: absolute; left: 0; top: 0; bottom: 0; width: 0; background: var(--pcd); opacity: 0.55; transition: width 0.7s ease; }
  .pl-opt.on .pl-bar { opacity: 1; }
  .pl-body { position: relative; display: flex; align-items: center; gap: 10px; padding: 9px 11px; }
  .pl-ck { width: 20px; height: 20px; border-radius: 50%; border: 2px solid #94a3b8; background: #fff; flex: none; display: flex; align-items: center; justify-content: center; font-size: 12px; color: #fff; }
  .poll.multi .pl-ck { border-radius: 5px; }
  .pl-opt.on .pl-ck { background: #22c55e; border-color: #22c55e; }
  .pl-info { flex: 1; min-width: 0; }
  .pl-trow { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .pl-t { font-size: 14px; font-weight: 400; color: #000; overflow-wrap: anywhere; }
  .pl-crown { background: #fef08a; border: 1px solid #fde047; color: #854d0e; font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 10px; white-space: nowrap; }
  .pl-stack { display: flex; align-items: center; margin-top: 3px; }
  .pl-av { width: 18px; height: 18px; border-radius: 50%; border: 1.5px solid #fff; margin-left: -5px; font-size: 9px; font-weight: 700; color: #fff; display: flex; align-items: center; justify-content: center; }
  .pl-av:first-child { margin-left: 0; }
  .pl-dots { color: #64748b; font-size: 12px; font-weight: 900; letter-spacing: 1px; margin-left: 3px; }
 .pl-n { font-size: 14px; font-weight: 700; color: #475569; flex: none; text-align: right; line-height: 1.2; }
.pl-n small { display: block; font-size: 11px; font-weight: 600; color: #94a3b8; }
  .pl-add { margin-top: 2px; padding: 9px 12px; border-radius: 10px; border: 1.5px dashed #3b82f6; background: #eff6ff; color: #2563eb; font-size: 13px; font-weight: 600; cursor: pointer; text-align: center; }
  .pl-foot { display: flex; justify-content: space-between; align-items: center; margin-top: 10px; padding-top: 6px; border-top: 1px solid #f1f5f9; }
  .pl-vv { border: 0; background: none; color: #2563eb; font-size: 13px; font-weight: 600; cursor: pointer; padding: 2px 0; }
    .pl-edited { font-size: 11px; color: #64748b; font-style: italic; }
  .pl-top { flex-direction: column; gap: 6px; margin-bottom: 12px; }
  .pl-timer { align-self: flex-start; }
  .pl-crown { margin-left: 18px; }
  .pl-tie { display: inline-flex; align-items: center; gap: 3px; margin-left: 18px; background: #fff; border: 1px solid #cbd5e1; color: #334155; font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 10px; white-space: nowrap; }
  .pl-tie img { width: 40px; height: 20px; }
    /* Create poll screen */
  .pm-screen { position: absolute; inset: 0; z-index: 85; background: var(--inb); color: var(--txt); display: flex; flex-direction: column; }
  .pm-head { flex: none; display: flex; align-items: center; gap: 8px; padding: 10px 8px; border-bottom: 1px solid var(--bd); }
  .pm-x { border: 0; background: none; color: var(--txt); font-size: 22px; padding: 6px 10px; cursor: pointer; }
  .pm-title { flex: 1; font-size: 18px; font-weight: 600; }
  .pm-body { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 16px 16px; }
  .pm-lbl { font-size: 13px; font-weight: 600; color: var(--sub); margin: 16px 0 6px; }
  .pm-note { font-size: 13px; color: #92400e; background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 8px 10px; margin-top: 12px; }
  .pm-in { width: 100%; box-sizing: border-box; padding: 11px 12px; border: 1px solid var(--bd); border-radius: 12px; font-size: 16px; background: var(--inb); color: var(--txt); font-family: inherit; }
  .pm-orow { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
  .pm-orow .pm-in { flex: 1; min-width: 0; }
  .pm-rm { flex: none; width: 34px; height: 34px; border: 0; border-radius: 50%; background: rgba(128,128,128,0.18); color: var(--txt); font-size: 14px; cursor: pointer; }
  .pm-drag { flex: none; width: 30px; height: 34px; border: 0; background: none; color: var(--sub); font-size: 18px; cursor: grab; touch-action: none; }
.pm-orow.drag { background: rgba(128,128,128,0.15); border-radius: 12px; }
  .pm-add { width: 100%; padding: 11px; border: 1.5px dashed var(--accent); border-radius: 12px; background: none; color: var(--accent); font-size: 14px; font-weight: 600; cursor: pointer; }
  .pm-row { display: flex; align-items: center; gap: 10px; padding: 10px 0; font-size: 15px; border-bottom: 1px solid var(--bd); }
   .pm-row input { width: 20px; height: 20px; }
  .pm-row, .pm-chip, .pm-dot { touch-action: manipulation; }
  .pm-colors { display: flex; gap: 12px; }
  .pm-dot { width: 34px; height: 34px; border-radius: 50%; border: 3px solid transparent; cursor: pointer; }
  .pm-dot.on { border-color: var(--txt); }
  .pm-clock { font-size: 14px; font-weight: 600; margin-bottom: 8px; }
  .pm-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
  .pm-chip { padding: 7px 12px; border: 1px solid var(--bd); border-radius: 16px; background: var(--inb); color: var(--txt); font-size: 13px; font-weight: 600; cursor: pointer; }
  .pm-chip.on { border-color: var(--accent); background: var(--bar); }
  .pm-err { min-height: 18px; font-size: 13px; color: #b3402f; margin-top: 10px; }
  .pm-foot { flex: none; padding: 10px 16px 14px; border-top: 1px solid var(--bd); }
  .pm-send { width: 100%; padding: 13px; border: 0; border-radius: 24px; background: var(--accent); color: #fff; font-size: 16px; font-weight: 600; cursor: pointer; }
  .pm-send:disabled { opacity: 0.5; }
    .pm-seg { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
  .pm-custom { display: none; gap: 8px; }
  .pm-custom .pm-in { flex: 1; min-width: 0; }
  .pm-tbtn { flex: 1; text-align: left; cursor: pointer; }
  .pm-clk-ov { position: absolute; inset: 0; z-index: 95; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; padding: 16px; }
  .pm-clk { background: var(--inb); color: var(--txt); border-radius: 20px; padding: 18px; width: 100%; max-width: 320px; box-sizing: border-box; }
  .pm-clk-top { display: flex; align-items: center; justify-content: center; gap: 8px; margin-bottom: 14px; }
  .pm-clk-in { width: 74px; height: 64px; text-align: center; font-size: 34px; border: 2px solid var(--bd); border-radius: 12px; background: var(--inb); color: var(--txt); font-family: inherit; box-sizing: border-box; }
  .pm-clk-in.on { border-color: var(--accent); background: var(--bar); }
  .pm-ap { display: flex; flex-direction: column; gap: 6px; margin-left: 6px; }
  .pm-ap button { padding: 8px 10px; border: 1px solid var(--bd); border-radius: 8px; background: var(--inb); color: var(--txt); font-weight: 600; cursor: pointer; }
  .pm-ap button.on { border-color: var(--accent); background: var(--bar); }
  .pm-face { position: relative; width: 240px; height: 240px; border-radius: 50%; background: rgba(128,128,128,0.14); margin: 0 auto; touch-action: none; }
  .pm-num { position: absolute; width: 32px; height: 32px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 15px; pointer-events: none; }
  .pm-num.on { background: var(--accent); color: #fff; font-weight: 700; }
  .pm-hand { position: absolute; left: 119px; top: 30px; width: 2px; height: 90px; background: var(--accent); transform-origin: 50% 100%; pointer-events: none; }
  .pm-pivot { position: absolute; left: 115px; top: 115px; width: 10px; height: 10px; border-radius: 50%; background: var(--accent); pointer-events: none; }
  .pm-clk-btns { display: flex; justify-content: flex-end; gap: 10px; margin-top: 14px; }
  .pm-clk-btns button { padding: 10px 18px; border-radius: 10px; border: 1px solid var(--bd); background: var(--inb); color: var(--txt); font-weight: 600; cursor: pointer; }
  .pm-clk-btns button.ok { background: var(--accent); color: #fff; border-color: var(--accent); }
  .vt-line { display: flex; align-items: center; gap: 10px; padding: 6px 16px; }
  .vt-av { width: 28px; height: 28px; border-radius: 50%; color: #fff; font-size: 11px; font-weight: 700; display: flex; align-items: center; justify-content: center; flex: none; }
  .vt-nm { font-size: 14px; font-weight: 600; flex: 1; }
  .vt-more { display: block; width: calc(100% - 32px); margin: 6px 16px; padding: 7px; border-radius: 8px; border: 1px solid var(--bd); background: none; color: var(--accent); font-size: 12px; font-weight: 600; cursor: pointer; }
  /* pinned message bar and blocked bar */
  .pinbar { flex: none; display: none; align-items: center; gap: 8px; padding: 6px 8px 6px 12px; background: var(--inb); border-bottom: 1px solid var(--bd); cursor: pointer; }
  .pinbar .pb { flex: 1; min-width: 0; border-left: 3px solid var(--accent); padding-left: 8px; }
  .pinbar .pl { font-size: 12px; font-weight: 600; color: var(--accent); }
  .pinbar .pt { font-size: 13px; color: var(--txt); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pinbar .iconbtn { padding: 4px !important; }
  .nosend { flex: none; display: none; align-items: center; justify-content: center; gap: 12px; padding: 12px 16px; font-size: 14px; color: var(--sub); background: var(--inb); border-top: 1px solid var(--bd); }
  .nosend button { border: none; border-radius: 16px; padding: 7px 14px; background: var(--accent); color: #fff; font-size: 13px; font-weight: 600; cursor: pointer; }

  /* 3 dots menu */
  .gmenu { position: absolute; top: 62px; right: 8px; background: var(--inb); color: var(--txt); border-radius: 12px; box-shadow: 0 2px 12px rgba(0,0,0,0.25); z-index: 55; overflow: hidden; display: none; flex-direction: column; min-width: 190px; }
  .gmenu button { background: none; border: none; padding: 13px 20px; font-size: 15px; text-align: left; cursor: pointer; color: var(--txt); white-space: nowrap; }
  .gmenu button + button { border-top: 1px solid var(--bd); }
  .gmenu button:hover { background: rgba(128,128,128,0.15); }

  /* down arrow */
  .downbtn {
    position: absolute; right: 14px; bottom: 12px; width: 42px; height: 42px;
    border-radius: 50%; background: var(--inb); border: 1px solid var(--bd);
    box-shadow: 0 2px 6px rgba(0,0,0,0.2); display: none;
    align-items: center; justify-content: center; cursor: pointer; color: var(--txt); z-index: 5;
  }
  .dcount {
    position: absolute; top: -8px; right: -4px; background: var(--accent); color: #ffffff;
    font-size: 11px; font-weight: 600; min-width: 18px; height: 18px; border-radius: 9px;
    padding: 0 5px; display: none; align-items: center; justify-content: center;
  }
  .mrow { position: relative; touch-action: pan-y; }
  .swarrow {
    position: absolute; left: 14px; top: 50%; transform: translateY(-50%);
    width: 32px; height: 32px; border-radius: 50%; background: rgba(128,128,128,0.25);
    display: flex; align-items: center; justify-content: center;
    opacity: 0; color: var(--txt); pointer-events: none;
  }
  .reactbar button, .egrid button, .etabs button, .rp, .mtext {
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif;
  }
  .mtext { font-family: var(--font), "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif; }
  img.emoji { height: 1.25em; width: 1.25em; vertical-align: -0.25em; margin: 0 1px; }
  .reactbar img.emoji, .egrid img.emoji, .etabs img.emoji { height: 1em; width: 1em; vertical-align: middle; margin: 0; }
  /* reaction bar */
  .reactbar {
    position: absolute; top: 60px; left: 50%; transform: translateX(-50%);
    background: var(--inb); border-radius: 26px; padding: 6px 8px; display: none;
    gap: 2px; box-shadow: 0 2px 12px rgba(0,0,0,0.25); z-index: 20;
  }
  .reactbar button {
    background: none; border: none; font-size: 24px; padding: 1px 4px;
    cursor: pointer; border-radius: 50%; line-height: 1.2; color: var(--txt);
  }
  .reactbar button.mine { background: var(--bar); }

  /* reply / edit bar */
  .replybar {
    flex: none; display: none; align-items: center; gap: 8px; padding: 8px 12px;
    background: var(--inb); border-top: 1px solid var(--bd);
  }
  .replybar .rb { flex: 1; min-width: 0; border-left: 4px solid var(--accent); padding-left: 8px; }
  .replybar .rl { font-size: 12px; font-weight: 600; color: var(--sub); }
  .replybar .rt { font-size: 13px; color: var(--txt); opacity: 0.8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  /* emoji panel */
  .emojipanel {
    flex: none; height: 270px; background: var(--inb); border-top: 1px solid var(--bd);
    display: none; flex-direction: column;
  }
  .etabs { display: flex; border-bottom: 1px solid var(--bd); }
  .etabs button {
    flex: 1; background: none; border: none; font-size: 20px; padding: 8px 0;
    cursor: pointer; border-bottom: 2px solid transparent;
  }
  .etabs button.on { border-bottom-color: var(--accent); }
  .egrid {
    flex: 1; overflow-y: auto; padding: 6px; display: grid;
    grid-template-columns: repeat(auto-fill, minmax(46px, 1fr)); align-content: start;
  }
  .egrid button {
    background: none; border: none; font-size: 30px; padding: 4px; cursor: pointer; border-radius: 8px;
  }
  .egrid button:hover { background: rgba(128,128,128,0.15); }

  /* popups */
  .overlay {
    position: absolute; inset: 0; background: rgba(0,0,0,0.45); display: none;
    align-items: center; justify-content: center; z-index: 50; padding: 16px;
  }
  .box {
    background: var(--inb); color: var(--txt); border-radius: 14px; width: 100%; max-width: 360px; max-height: 85%;
    display: flex; flex-direction: column; overflow: hidden;
  }
  .box h3 { padding: 14px 16px 8px; font-size: 16px; color: var(--txt); }
  .box .sub { padding: 0 16px 8px; font-size: 13px; color: var(--sub); }
  .box .btns { display: flex; flex-direction: column; padding: 6px 10px 12px; gap: 6px; }
    .box .btns { display: flex; flex-direction: column; padding: 8px 14px 16px; gap: 14px; }
  .box .btns button {
    padding: 11px; border: none; border-radius: 20px; font-size: 14px;
    cursor: pointer; background: var(--bar); color: var(--txt); font-weight: 600;
  }
  .box .btns button.danger { background: #fdeaea; color: #b3402f; }
  .box .btns button.main { background: var(--accent); color: #ffffff; }
  .box .btns button:disabled { opacity: 0.5; cursor: default; }
  .box .fld { margin: 0 14px 8px; padding: 10px; border: 1px solid var(--bd); border-radius: 10px; font-size: 16px; background: var(--inb); color: var(--txt); font-family: inherit; width: calc(100% - 28px); }
  .box .chk { display: flex; align-items: center; gap: 8px; margin: 2px 16px 10px; font-size: 14px; }
  .box .addopt { border: 0; background: none; color: var(--accent); font-weight: 600; font-size: 14px; margin: 0 16px 8px; padding: 4px 0; text-align: left; cursor: pointer; }
  .memlist { overflow-y: auto; flex: 1; min-height: 60px; }
  .irow { padding: 10px 16px; border-bottom: 1px solid var(--bd); }
  .irow .in { font-size: 14px; font-weight: 600; }
  .gi-sec { padding: 12px 16px 4px; font-size: 12px; color: var(--sub); }
  .starrow { margin: 10px 12px; padding: 12px 14px; border-radius: 14px; border: 1.5px solid rgba(224,150,0,.5); border-left-width: 5px; background: linear-gradient(135deg, rgba(255,200,60,.06), rgba(255,170,40,.2)); cursor: pointer; }
  .starrow:nth-child(3n+2) { border-color: rgba(47,127,240,.5); background: linear-gradient(135deg, rgba(47,127,240,.05), rgba(47,127,240,.16)); }
  .starrow:nth-child(3n) { border-color: rgba(224,81,143,.5); background: linear-gradient(135deg, rgba(224,81,143,.05), rgba(224,81,143,.16)); }
  .starrow:hover { filter: brightness(0.96); }
   .pm-screen.pvw { background: #ffffff; color: #1c2a21; }
  .pvw .pm-head { height: 64px; box-sizing: border-box; padding: 0 8px; border: 0; background: #e3f7e0; }
  .pvw .pm-x { width: 44px; height: 44px; padding: 0; align-items: center; justify-content: center; color: #0a5d10; }
  .pvw .pm-x svg { width: 22px; height: 22px; }
  .pvw .pm-title { color: #0a5d10; }
  .pvw .pv-star { margin-right: 12px; display: flex; }
   .pv-row { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-bottom: 1px solid #e8eee9; box-sizing: border-box; cursor: pointer; }
  .pv-av { width: 40px; height: 40px; border-radius: 50%; flex: none; display: flex; align-items: center; justify-content: center; font-size: 15px; font-weight: 600; }
  .pv-main { flex: 1; min-width: 0; }
  .pv-top { display: flex; justify-content: space-between; gap: 8px; font-size: 15px; font-weight: 600; }
  .pv-time { align-self: flex-start; flex: none; font-size: 12px; font-weight: 400; color: #5d6b62; }
  .pv-text { font-size: 14px; color: #3f4d44; margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pv-thumb { width: 48px; height: 48px; border-radius: 10px; flex: none; background: center/cover no-repeat; }
  .starrow .sh { display: flex; justify-content: space-between; font-size: 12px; color: var(--sub); }
  .starrow .sb { font-size: 14px; margin-top: 3px; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .gal-tabs { display: flex; gap: 6px; padding: 4px 16px 8px; }
  .gal-tabs button { flex: 1; padding: 8px 4px; border: 1px solid var(--bd); border-radius: 16px; background: var(--inb); color: var(--txt); font-size: 13px; font-weight: 600; cursor: pointer; }
  .gal-tabs button.on { border-color: var(--accent); background: var(--bar); }
  .gal-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; padding: 0 16px 6px; }
  .gal-cell { aspect-ratio: 1 / 1; background: var(--bar) center/cover no-repeat; border-radius: 6px; display: flex; align-items: center; justify-content: center; font-size: 26px; cursor: pointer; }
  .gal-row { display: flex; align-items: center; gap: 10px; padding: 8px 16px; cursor: pointer; border-bottom: 1px solid var(--bd); }
  .gal-row .gi { font-size: 22px; flex: none; }
  .gal-row .gt { flex: 1; min-width: 0; }
  .gal-row .g1 { font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .gal-row .g2 { font-size: 12px; color: var(--sub); margin-top: 1px; }
  .gal-note { padding: 14px 16px; color: var(--sub); font-size: 14px; text-align: center; }
  .gi-more { display: block; width: 100%; border: 0; background: none; color: var(--accent); font-size: 14px; font-weight: 600; padding: 12px 16px; cursor: pointer; text-align: center; }
  .fwdlist { overflow-y: auto; flex: 1; min-height: 60px; }
  .fwdrow { display: flex; align-items: center; gap: 12px; padding: 10px 16px; cursor: pointer; }
  .fwdrow:hover { background: rgba(128,128,128,0.15); }
  .fwdrow .avatar { width: 38px; height: 38px; font-size: 13px; }
  .fwdrow .fn { font-size: 15px; font-weight: 600; flex: 1; min-width: 0; }
  .fwdrow .ck {
    width: 22px; height: 22px; border-radius: 50%; border: 2px solid var(--bd); color: #ffffff;
    display: flex; align-items: center; justify-content: center; font-size: 13px; flex: none;
  }
  .fwdrow.on .ck { background: var(--accent); border-color: var(--accent); }
  .fwdnote { padding: 16px; text-align: center; color: var(--sub); font-size: 14px; }
  #fwdModal { padding: 0; --txt: #1c2a21; --sub: #5d6b62; --bd: #d9dfd9; --accent: #0a7d10; }
  #fwdModal .box { max-width: none; width: 100%; height: 100%; max-height: none; border-radius: 0; background: #ffffff; position: relative; }
  .fwdhead { flex: none; height: 64px; display: flex; align-items: center; gap: 8px; padding: 0 8px; background: #e3f7e0; }
  .fwdhead button { width: 44px; height: 44px; padding: 0; border: 0; background: none; color: #0a5d10; display: flex; align-items: center; justify-content: center; cursor: pointer; }
  .fwdhead b { display: block; font-size: 18px; color: #0a5d10; }
  .fwdhead span { font-size: 12px; color: var(--sub); }
  #fwdSearch { flex: none; margin: 12px 16px 8px; height: 44px; box-sizing: border-box; border: 1px solid var(--bd); border-radius: 22px; padding: 0 18px; font-size: 16px; background: #ffffff; color: var(--txt); outline: none; }
   #fwdChips { flex: none; display: flex; flex-wrap: nowrap; gap: 8px; padding: 0 16px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
  #fwdChips::-webkit-scrollbar { display: none; }
  #fwdChips button { flex: none; position: relative; width: 58px; border: 0; background: none; padding: 6px 0 4px; cursor: pointer; }
  #fwdChips button span { display: block; margin-top: 2px; font-size: 11px; color: #1c2a21; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #fwdChips button .avatar { width: 46px; height: 46px; margin: 0 auto; }
  #fwdChips button i { position: absolute; z-index: 1; top: 2px; right: 0; width: 18px; height: 18px; border-radius: 50%; background: #8a998f; color: #ffffff; font: normal 10px/18px sans-serif; text-align: center; }
  #fwdModal .fwdlist { padding: 0 8px 96px; }
  #fwdModal .fwdsec { padding: 10px 10px 4px; font-size: 12px; color: var(--sub); }
  #fwdModal .fwdrow { padding: 10px; border-radius: 14px; }
  #fwdModal .fwdrow .avatar { width: 46px; height: 46px; }
  #fwdModal .fwdrow.on, #fwdModal .fwdrow:hover { background: transparent; }
  #fwdSend { position: absolute; right: 18px; bottom: 18px; width: 60px; height: 60px; border: 0; border-radius: 50%; background: #0a7d10; color: #ffffff; display: flex; align-items: center; justify-content: center; box-shadow: 0 3px 10px rgba(0,0,0,0.25); cursor: pointer; }
  #fwdSend:disabled { opacity: 0.4; cursor: default; }
  .toast {
    position: absolute; left: 50%; bottom: 80px; transform: translateX(-50%);
    background: rgba(30,40,35,0.92); color: #ffffff; font-size: 13px;
    padding: 8px 14px; border-radius: 16px; z-index: 90; display: none; max-width: 90%; text-align: center;
  }
  .dateinp { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; right: 40px; top: 40px; }
    .mimg { display: block; width: 100%; height: auto; max-height: 340px; object-fit: cover; object-position: center; border-radius: 9px; margin-bottom: 3px; cursor: pointer; }   .msg:has(> .mimg) { width: 240px; max-width: 100%; }
    .imgview { position: absolute; inset: 0; background: #000; display: none; flex-direction: column; z-index: 88; }
  .iv-top { flex: none; display: flex; align-items: center; gap: 8px; padding: 10px 8px; color: #fff; }
  .iv-btn { border: 0; background: none; color: #fff; width: 40px; height: 40px; display: flex; align-items: center; justify-content: center; cursor: pointer; flex: none; }
  .iv-who { flex: 1; min-width: 0; }
  .iv-name { margin: 0; font-size: 16px; font-weight: 600; color: #fff; }
  .iv-time { margin: 0; font-size: 12px; color: #b5b5b5; }
  .iv-count { font-size: 13px; color: #b5b5b5; padding-right: 8px; }
  .iv-stage { flex: 1; min-height: 0; position: relative; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.imgview img#imgBig { max-width: 100%; max-height: 100%; object-fit: contain; }
  .imgview video#vidBig { display: none; max-width: 100%; max-height: 100%; }
  .iv-nav { position: absolute; top: 50%; transform: translateY(-50%); width: 36px; height: 36px; border-radius: 50%; border: 0; background: rgba(0,0,0,0.55); color: #fff; display: flex; align-items: center; justify-content: center; cursor: pointer; }
  .iv-nav.prev { left: 8px; }
  .iv-nav.next { right: 8px; }
  .iv-strip { flex: none; display: flex; gap: 6px; overflow-x: auto; padding: 10px; scrollbar-width: none; }
  .iv-strip::-webkit-scrollbar { display: none; }
  .iv-th { flex: none; width: 44px; height: 44px; border-radius: 6px; background: #333 center/cover no-repeat; opacity: 0.6; border: 2px solid transparent; box-sizing: border-box; cursor: pointer; }
  .iv-th.on { opacity: 1; border-color: #4caf7a; }
  .iv-bar { flex: none; display: flex; justify-content: space-around; padding: 8px 10px 14px; border-top: 1px solid #2a2a2a; }
  .iv-act { border: 0; background: none; color: #fff; display: flex; flex-direction: column; align-items: center; gap: 3px; font-size: 12px; font-family: inherit; cursor: pointer; padding: 4px 16px; }
  .iv-act.red { color: #f09595; }
  .plusmenu { position: absolute; left: 8px; bottom: 64px; background: var(--inb); border-radius: 12px; box-shadow: 0 2px 12px rgba(0,0,0,0.25); display: none; flex-direction: column; z-index: 30; overflow: hidden; width: 220px; max-width: calc(100% - 16px); }
  .plusmenu button { background: none; border: none; padding: 14px 20px; font-size: 16px; white-space: nowrap; text-align: left; cursor: pointer; color: var(--txt); }  .plusmenu button:hover { background: rgba(128,128,128,0.15); }
  .avview { position: absolute; inset: 0; background: rgba(0,0,0,0.92); display: none; flex-direction: column; align-items: center; justify-content: center; z-index: 80; }
  .avview .x { position: absolute; top: 14px; right: 14px; width: 40px; height: 40px; border-radius: 50%; border: none; background: rgba(255,255,255,0.25); color: #fff; font-size: 20px; cursor: pointer; }
  .avview .avname { position: absolute; top: 24px; left: 20px; right: 70px; color: #fff; font-size: 18px; font-weight: 600; }
   .avbig { width: min(94vw, 700px); height: min(78vh, 700px); border-radius: 12px; background: var(--accent) center/contain no-repeat; color: #fff; font-size: 80px; font-weight: 600; display: flex; align-items: center; justify-content: center; touch-action: none; }
  .avview, .imgview { touch-action: none; }
  .imgview img { touch-action: none; }
  .avatar.img { background-size: cover; background-position: center; color: transparent; }
  mark { background: #fde68a; color: #1c2a21; border-radius: 3px; padding: 0 1px; }
  mark.cur { background: #f5a623; }
  #sInp { flex: 1; min-width: 0; border: none; outline: none; background: transparent; color: var(--txt); font-family: inherit; font-size: 16px; padding: 0 6px; }
  #sCnt { font-size: 12px; color: var(--sub); white-space: nowrap; }
  .chatbar { gap: 2px; padding: 10px 6px 10px 8px; }
  .chatbar .avatar { margin-right: 6px; }
  .chatbar .who { display: flex; flex-direction: column; justify-content: center; gap: 2px; }
  .chatbar .who p { margin: 0 !important; padding: 0 !important; line-height: 1.25 !important; min-height: 0 !important; height: auto !important; }
  .chatbar .who p.name, .chatbar .who p.status { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
  .chatbar .iconbtn { padding: 6px 5px !important; flex: none; min-width: 0; font-size: 20px !important; }
  .chatbar .iconbtn svg { width: 19px; height: 19px; }

  /* Busy mode auto reply */
  .mcol .msg.autoreply { width: 100%; background: rgba(143,95,224,0.16); border: 1px solid rgba(143,95,224,0.35); border-left: 4px solid #8f5fe0; border-radius: 16px; color: var(--txt); min-width: 190px; padding: 8px 10px 6px 12px; }
  .arlabel { display: flex; width: fit-content; align-items: center; gap: 5px; background: rgba(143,95,224,0.28); color: var(--txt); border-radius: 12px; padding: 3px 10px 3px 8px; font-size: 12px; font-weight: 600; margin-bottom: 6px; }
  .arlabel svg { display: block; }
  .arpic { float: right; width: 44%; max-width: 150px; height: auto; border-radius: 10px; margin: 2px 0 4px 8px; }
  .mcol .msg.autoreply .meta { clear: right; color: var(--sub); }
  .mcol .msg.autoreply .mtext { color: var(--txt); }
  .mcol .msg.autoreply .arlabel { font-size: 14px; padding: 5px 12px 5px 10px; }
  .mcol:has(.msg.autoreply) { width: 100%; max-width: 85%; }
  .mcol .msg.autoreply.haspic {
    display: flex; flex-direction: column; overflow: hidden;
    min-height: 170px; height: auto; padding: 14px 16px 10px 16px;
    border: 1px solid rgba(160,122,240,0.35); border-radius: 18px;
    background-color: #efe4fb; background-repeat: no-repeat;
    background-size: auto 100%; background-position: right center;
    box-shadow: 0 1px 3px rgba(0,0,0,0.08);
  }
  .mcol .msg.autoreply.haspic::before {
    content: ""; position: absolute; inset: 0; pointer-events: none; z-index: 0;
    background: linear-gradient(90deg, #efe4fb 0%, #efe4fb 42%, rgba(239,228,251,0) 70%);
  }
  .mcol .msg.autoreply.haspic::after { display: none; }
  .mcol .msg.autoreply.haspic > * { position: relative; z-index: 1; }
  .mcol .msg.autoreply.haspic .arlabel {
    font-size: 18px; font-weight: 700; padding: 6px 14px 6px 10px; border-radius: 20px;
    background: rgba(190,160,250,0.55); color: #1a1033; gap: 8px; margin-bottom: 16px;
  }
  .mcol .msg.autoreply.haspic .arlabel svg { width: 22px; height: 22px; color: #6d28d9; }
  .mcol .msg.autoreply.haspic .mtext {
    font-size: var(--msg-size); font-weight: 400; line-height: 1.35;
    max-width: 55%; color: #1a1033; margin-bottom: 16px;
  }
  .mcol .msg.autoreply.haspic .meta {
    float: none; clear: none; align-self: flex-end; margin: auto 0 0 0;
    background: rgba(0,0,0,0.35); color: #fff; border-radius: 10px; padding: 3px 7px;
  }
  .mcol .msg.autoreply.haspic .meta .tick:not(.seen) { color: #fff; }
  @media (max-width: 600px) {
    .mcol .msg.autoreply.haspic { padding: 12px 12px 8px 14px; min-height: 150px; }
    .mcol .msg.autoreply.haspic::before { background: linear-gradient(90deg, #efe4fb 0%, #efe4fb 38%, rgba(239,228,251,0) 68%); }
    .mcol .msg.autoreply.haspic .arlabel { font-size: 15px; margin-bottom: 14px; }
    .mcol .msg.autoreply.haspic .arlabel svg { width: 18px; height: 18px; }
    .mcol .msg.autoreply.haspic .mtext { max-width: 56%; margin-bottom: 14px; }
  }
   #send { touch-action: none; }
  .inputbar { position: relative; }
  .recbar { position: absolute; inset: 0; display: none; align-items: center; gap: 10px; padding: 0 8px; background: var(--inb); z-index: 3; font-size: 16px; }
  .recbar .recdot { width: 10px; height: 10px; border-radius: 50%; background: #d23b3b; animation: recb 1s infinite; }
  .recbar .recnote { flex: 1; color: var(--sub); font-size: 14px; }
  @keyframes recb { 50% { opacity: .25; } }
     .inputbar { align-items: flex-end; }
  .inputbar .iconbtn, .inputbar .send { border: 0 !important; box-shadow: none !important; outline: 0 !important; flex: none; }
  .inputbar .iconbtn { background: transparent !important; }
  .inputbar .send { background: #4caf7a !important; }
  .inputbar #inp { flex: 1; min-width: 0; height: 40px; max-height: 120px; resize: none; overflow-y: auto; line-height: 1.35; padding: 7px 14px; border: 1px solid #c9ccd1 !important; border-radius: 20px; box-sizing: border-box; font-family: var(--font), inherit; font-size: var(--msg-size, 16px); outline: none !important; box-shadow: none !important; }
  .inputbar #inp:focus { border: 1px solid #c9ccd1 !important; outline: none !important; box-shadow: none !important; }     /* Safe Trip cards */
  .msg:has(> .stcard), .msg:has(> .mimg) { padding: 3px 3px 4px 3px; }
  .stcard { border-width: 1px; }
  .stcard { min-width: 230px; max-width: 100%; border-radius: 14px; overflow: hidden; background: #fff; color: #1e293b; border: 1.5px solid #b8c4d0; }
  .stc-h { padding: 9px 12px; font-size: 14px; font-weight: 500; }
  .stcard.green .stc-h { background: #c4e8d4; color: #145a37; }
  .stcard.red .stc-h { background: #f7c9c5; color: #8f2f28; }
  .stcard.amber .stc-h { background: #f7deb0; color: #75480b; }
  .stc-b { padding: 8px 12px 11px; }
  .stc-r { font-size: 14px; margin: 3px 0; overflow-wrap: anywhere; }
  .stc-r b { color: #5b6b7f; font-weight: 500; margin-right: 4px; }
.stc-btn { display: block; margin-top: 9px; padding: 10px; border-radius: 10px; background: #f3b8b2; color: #7d241d; text-align: center; font-weight: 500; font-size: 14px; text-decoration: none; cursor: pointer; border: 1px solid #e59a93; }
.stc-btn.off { background: #e5e7eb; color: #8a9199; border-color: #cfd4da; }
  .msg:has(> .stcard) .stc-b { padding-bottom: 22px; }
  .msg:has(> .stcard) .meta { position: relative; z-index: 1; margin: -20px 11px 4px 0; }  /* call lines */
  .mrow.callrow { justify-content: center; padding-top: 5px !important; padding-bottom: 5px !important; }
  .mrow.callrow .mcol { align-items: center; max-width: 90%; }
  .mrow.callrow .mcol .msg { border-radius: 14px; padding: 6px 14px; box-shadow: 0 1px 2px rgba(0,0,0,0.12); background: var(--inb); font-weight: 600; }
  .mrow.callrow .meta { float: none; margin: 0 0 0 8px; }
  .mrow.callrow .tick { display: none; }
   .mrow.callrow.call-missed .mcol .msg { color: #e57373; background: #fff6f6; border: 1px solid #f9dcdc; }
  .mrow.callrow.call-video .mcol .msg { color: #6b93e8; background: #f3f7ff; border: 1px solid #d6e3ff; }
  .mrow.callrow.call-voice .mcol .msg { color: #4fae78; background: #f2fbf5; border: 1px solid #d3eedd; }
  .remprev { margin: 0 16px 8px; padding: 6px 10px; border-left: 3px solid var(--accent); background: rgba(128,128,128,0.12); border-radius: 6px; font-size: 13px; color: var(--txt); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .remnote { margin: 0 16px 8px; font-size: 12px; color: var(--sub); }
  .remerr { margin: 0 16px 6px; font-size: 13px; color: #b3402f; min-height: 16px; }
  .reminp { margin: 0 10px 6px; padding: 10px; border: 1px solid var(--bd); border-radius: 10px; font-size: 16px; background: var(--inb); color: var(--txt); font-family: inherit; width: calc(100% - 20px); }
  .pf-hero { text-align: center; padding: 20px 12px 10px; }
  .pf-av { width: 110px; height: 110px; border-radius: 50%; margin: 0 auto 10px; background: var(--accent) center/cover no-repeat; color: #fff; font-size: 34px; font-weight: 600; display: flex; align-items: center; justify-content: center; cursor: pointer; }
  .pf-nm { font-size: 22px; font-weight: 600; color: var(--txt); }
  .pf-st { font-size: 13px; color: var(--sub); margin-top: 2px; min-height: 16px; }
  .pf-acts { display: flex; gap: 8px; padding: 8px 4px 14px; }
  .pf-act { flex: 1; border: 1px solid var(--bd); border-radius: 12px; background: var(--inb); color: var(--accent); padding: 10px 0; font-size: 12px; font-weight: 600; cursor: pointer; font-family: inherit; display: flex; flex-direction: column; align-items: center; gap: 4px; }
  .pf-act { border-width: 1.5px; }
  .pf-act:nth-child(1) { color: #1f9d5c; border-color: rgba(31,157,92,.6); background: linear-gradient(135deg, rgba(31,157,92,.06), rgba(31,157,92,.2)); }
  .pf-act:nth-child(2) { color: #2f7ff0; border-color: rgba(47,127,240,.6); background: linear-gradient(135deg, rgba(47,127,240,.06), rgba(47,127,240,.2)); }
  .pf-act:nth-child(3) { color: #d17a00; border-color: rgba(224,134,0,.6); background: linear-gradient(135deg, rgba(255,180,40,.08), rgba(255,150,30,.24)); }
  .pf-act:nth-child(4) { color: #8b5cf6; border-color: rgba(139,92,246,.6); background: linear-gradient(135deg, rgba(139,92,246,.06), rgba(139,92,246,.2)); }
  .pf-act:nth-child(5) { color: #d9467f; border-color: rgba(224,81,143,.6); background: linear-gradient(135deg, rgba(224,81,143,.06), rgba(224,81,143,.2)); }
  .pf-sec { border-top: 8px solid rgba(128,128,128,0.12); }
  .pf-row { display: flex; align-items: center; gap: 10px; padding: 14px 8px; font-size: 15px; color: var(--txt); border: 0; border-bottom: 1px solid var(--bd); background: none; width: 100%; text-align: left; cursor: pointer; font-family: inherit; }
  .pf-row .pr { margin-left: auto; font-size: 13px; color: var(--sub); }
  .pf-row.red { color: #d23b3b; }
  .pf-card { --pc-bg: #ffffff; --pc-txt: #1c2a21; --pc-sub: #3f7a57; background: var(--pc-bg); border-radius: 18px; overflow: hidden; padding: 0 12px 16px; margin-top: 8px; box-shadow: 0 2px 10px rgba(0,0,0,.12); }
  .pf-card.th-pastel { --pc-bg: #ffe8f1; --pc-txt: #3a2230; --pc-sub: #a24a74; }
  .pf-card.th-dark { --pc-bg: #1e293b; --pc-txt: #f1f5f9; --pc-sub: #9fb3c8; }
  .pf-card.th-green { --pc-bg: #dff3e4; --pc-txt: #1c2a21; --pc-sub: #2f6b49; }
  .pf-card .pf-nm { color: var(--pc-txt); }
  .pf-card .pf-st { color: var(--pc-sub); }
  .pf-card .pf-av { position: relative; margin-top: 30px; margin-bottom: 20px; }
  .pf-cover { position: relative; height: 170px; margin: 0 -12px; background: center/cover no-repeat; }
  .pf-cover::after { content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 45%; background: linear-gradient(to bottom, transparent, var(--pc-bg)); }
  .pf-card .pf-cover + .pf-av { margin-top: -55px; }
  .pf-ring { position: absolute; transform: translate(-50%, -50%); max-width: none; height: auto; pointer-events: none; }
  .pf-about { font-size: 15px; color: var(--pc-sub); margin-top: 8px; overflow-wrap: anywhere; }
  .pf-chip { display: inline-block; margin-top: 10px; padding: 6px 16px; border-radius: 18px; font-size: 14px; font-weight: 600; }
  .pf-song { display: flex; align-items: center; gap: 10px; margin-top: 14px; padding: 8px 10px; border-radius: 14px; background: rgba(128,128,128,.16); color: var(--pc-txt); text-align: left; }
  .pf-song button { flex: none; width: 40px; height: 40px; border: 0; border-radius: 50%; background: var(--accent); color: #fff; font-size: 16px; cursor: pointer; }
  .pf-song span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; font-weight: 600; }
    /* Location cards (light colours) */
  .lcard { min-width: 240px; max-width: 100%; background: #fff; color: #1e293b; border: 2px solid #bfdbfe; border-radius: 14px; padding: 12px; }
  .lcard.live { background: #f0fdf4; border-color: #bbf7d0; }
  .lcard.end { background: #f8fafc; border-color: #e2e8f0; }
  .lc-head { display: flex; align-items: center; gap: 10px; }
  .lc-ic { width: 38px; height: 38px; border-radius: 50%; background: #dbeafe; color: #2563eb; display: flex; align-items: center; justify-content: center; flex: none; }
  .lcard.live .lc-ic { background: #dcfce7; color: #16a34a; }
  .lcard.end .lc-ic { background: #e2e8f0; color: #64748b; }
  .lc-tt { flex: 1; min-width: 0; }
  .lc-t { font-size: 15px; font-weight: 700; color: #0f172a; overflow-wrap: anywhere; }
  .lc-s { font-size: 12px; color: #64748b; margin-top: 1px; }
  .lc-wave { position: relative; width: 36px; height: 36px; flex: none; display: flex; align-items: center; justify-content: center; color: #16a34a; }
  .lc-wave i { position: absolute; inset: 0; border-radius: 50%; border: 2px solid #16a34a; opacity: 0; transform: scale(.35); animation: lcw 2.4s ease-out infinite; }
  .lc-wave i:nth-child(2) { animation-delay: .8s; }
  .lc-wave i:nth-child(3) { animation-delay: 1.6s; }
  @keyframes lcw { 0% { opacity: .8; transform: scale(.35); } 100% { opacity: 0; transform: scale(1); } }
  .lc-until { margin-top: 10px; font-size: 12px; color: #64748b; }
  .lc-until b { display: block; font-size: 16px; color: #0f172a; margin-top: 1px; }
  .lc-bar { height: 6px; border-radius: 3px; background: #bbf7d0; margin: 10px 0 6px; overflow: hidden; }
  .lc-bar span { display: block; height: 100%; background: #22c55e; border-radius: 3px; }
  .lc-left { font-size: 13px; font-weight: 700; color: #15803d; }
  .lc-btn { display: block; width: 100%; box-sizing: border-box; padding: 11px; border: 0; border-radius: 11px; font-size: 14px; font-weight: 700; margin-top: 10px; cursor: pointer; text-align: center; text-decoration: none; font-family: inherit; }
  .lc-btn.blue { background: #2563eb; color: #fff; }
  .lc-btn.green { background: #22c55e; color: #fff; }
  .lc-btn.line { background: #fff; border: 1.5px solid #cbd5e1; color: #334155; }
  .lc-btn.red { background: #fff; border: 1.5px solid #fca5a5; color: #dc2626; }
  .lc-two { display: flex; gap: 8px; }
  .lc-two .lc-btn { flex: 1; }
  .lc-link { display: block; text-align: center; margin-top: 8px; color: #15803d; font-weight: 600; font-size: 14px; text-decoration: none; cursor: pointer; }
  @media (prefers-reduced-motion: reduce) { .lc-wave i { animation: none; opacity: .4; transform: scale(.8); } }

  /* Share location page */
  .ll-opt { display: flex; align-items: center; gap: 12px; width: 100%; padding: 12px; border: 1.5px solid var(--bd); border-radius: 14px; background: none; color: var(--txt); text-align: left; margin: 8px 0; font-family: inherit; cursor: pointer; }
  .ll-opt.on { border-color: var(--accent); background: rgba(76,175,122,0.1); }
  .ll-ic { width: 40px; height: 40px; border-radius: 50%; background: rgba(76,175,122,0.18); display: flex; align-items: center; justify-content: center; font-size: 19px; flex: none; }
  .ll-opt b { display: block; font-size: 15px; }
  .ll-opt small { color: var(--sub); font-size: 12px; }
  .ll-rad { margin-left: auto; width: 20px; height: 20px; border-radius: 50%; border: 2px solid var(--sub); flex: none; }
  .ll-opt.on .ll-rad { border-color: var(--accent); background: radial-gradient(var(--accent) 45%, transparent 50%); }
  .ll-box { border: 1px solid var(--bd); border-radius: 16px; padding: 12px; margin-top: 12px; }
  .ll-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; }
  .ll-dh { text-align: center; font-size: 11px; color: var(--sub); padding: 2px 0; }
  .ll-dy { aspect-ratio: 1; border: 0; border-radius: 50%; background: none; color: var(--txt); font-size: 13px; cursor: pointer; }
  .ll-dy.off { opacity: .3; pointer-events: none; }
  .ll-dy.on { background: var(--accent); color: #fff; font-weight: 700; }
  .ll-tops { display: flex; align-items: center; justify-content: center; gap: 8px; margin-bottom: 10px; }
  .ll-tb { width: 70px; height: 56px; border: 2px solid var(--bd); border-radius: 12px; background: none; font-size: 30px; text-align: center; color: var(--txt); font-family: inherit; outline: none; }
  .ll-tb.on { border-color: var(--accent); background: rgba(76,175,122,0.15); }
  .ll-ap { display: flex; flex-direction: column; gap: 6px; margin-left: 6px; }
  .ll-ap button { padding: 7px 10px; border: 1px solid var(--bd); border-radius: 8px; background: none; color: var(--txt); font-weight: 600; font-size: 13px; cursor: pointer; }
  .ll-ap button.on { border-color: var(--accent); background: rgba(76,175,122,0.15); }
  .ll-face { display: block; margin: 0 auto; width: 220px; height: 220px; touch-action: none; }
  .ll-sum { margin-top: 14px; padding: 11px 12px; border-radius: 10px; background: rgba(76,175,122,0.12); font-size: 14px; }
  .ll-sum.err { background: rgba(210,59,59,0.12); color: #d23b3b; }
  .ll-note { font-size: 12px; color: var(--sub); margin-top: 10px; line-height: 1.4; }
  @keyframes lift { 0% { transform: scale(.6) translateY(14px); opacity: 0; } 100% { transform: scale(1) translateY(0); opacity: 1; } }
  @keyframes softpop { 0% { transform: scale(.6); opacity: 0; } 100% { transform: scale(1); opacity: 1; } }
  .mrow.anim-lift .msg { animation: lift .35s cubic-bezier(.2,.9,.3,1) var(--ad, 0ms) backwards; transform-origin: right bottom; }
  .mrow.anim-pop .msg { animation: softpop .35s cubic-bezier(.2,.9,.3,1) var(--ad, 0ms) backwards; transform-origin: left bottom; }
  @media (prefers-reduced-motion: reduce) { .mrow.anim-lift .msg, .mrow.anim-pop .msg { animation: none; } }
  html.mini .mrow.anim-lift .msg, html.mini .mrow.anim-pop .msg { animation: none !important; }
  #pmEmoji { display: none; }
  #closeBtn { display: none; }
  html.mini #pmEmoji { display: block; }
  html.mini #closeBtn { display: inline-flex !important; }
  html.mini .back, html.embed.mini .back { display: inline-flex !important; }
  html.mini .chatbar { height: 44px; padding: 4px 6px; }
  html.mini .chatbar .avatar { width: 30px; height: 30px; font-size: 11px; margin-right: 4px; }
  html.mini .chatbar .who p.name { font-size: 14px; }
  html.mini .chatbar .who p.status { font-size: 11px; }
  html.mini #vidBtn, html.mini #callBtn, html.mini #srchBtn { display: none !important; }
  html.mini .gmenu { top: 44px; }
  html.mini .inputbar { padding: 4px 6px; gap: 4px; }
  html.mini .inputbar .iconbtn { padding: 4px; }
  html.mini #inp { font-size: 15px; line-height: 20px; padding: 9px 12px !important; }
  html.mini .send { width: 34px; height: 34px; }
  html.mini .plusmenu { bottom: 50px; }
  html.mini .emojipanel { height: 150px; }
  html.mini .mcol .msg { font-size: 14px; padding: 4px 8px; }
   html.mini .msgs { padding: 4px 2px; }

    /* live mode: floating chat over a playing video (phone only) */
  html.live, html.live body, html.live .app { background: transparent !important; }
  html.live #normalbar, html.live #sbar { position: absolute; top: 0; left: 0; right: 0; z-index: 30; background: linear-gradient(to bottom, rgba(255,255,255,0.9), rgba(255,255,255,0)) !important; border-bottom: 0; }
  html.live #normalbar, html.live #normalbar *, html.live #sbar, html.live #sbar * { color: #1c2a21 !important; }
    html.live #selbar, html.live .pinbar { display: none !important; }
 html.live #reactbar { display: none !important; }
#livePop img.emoji, #liveEmo img.emoji { height: 1em; width: 1em; vertical-align: middle; margin: 0; }
  html.live .mwrap { background: transparent; align-items: flex-end; }
  html.live .msgs { display: flex; flex-direction: column; flex: 0 1 auto; width: 100%; max-height: 50vh; overflow-x: hidden; overflow-y: auto !important; justify-content: flex-start; background: transparent; -webkit-mask-image: linear-gradient(to bottom, transparent, #000 18%); mask-image: linear-gradient(to bottom, transparent, #000 18%); }
  html.live .dayline, html.live .unreadline, html.live .olderrow, html.live .emptynote { display: none !important; }
  html.live .downbtn { width: 36px; height: 36px; right: 10px; bottom: 8px; background: rgba(0,0,0,0.6) !important; border: 0 !important; color: #fff !important; }
  html.live .tick.seen { color: #34b7f1; }
  html.live .mrow.sel { background: transparent; }
  html.live .mrow.sel .msg { box-shadow: 0 0 0 2px rgba(255,255,255,0.9); }
  html.live .inputbar { background: rgba(255,255,255,0.92) !important; }
  html.live #inp { background: rgba(255,255,255,0.92) !important; color: #000 !important; }
   html.live .inputbar .iconbtn { color: #1c2a21; }
  /* keyboard open: chat starts below the video, messages hide at its edge */
html.live.kbv .mwrap {
  margin-top: var(--vbot, calc(44px + 56.25vw + 8px)); align-items: stretch;
  background-color: #f4f8fb;
  background-image: linear-gradient(rgba(0,0,0,var(--wp-dim,0)), rgba(0,0,0,var(--wp-dim,0))), var(--wp-img, none), linear-gradient(#f4f8fb, #f4f8fb);  background-size: auto, var(--wp-size, auto), auto;
  background-position: 0 0, center, 0 0;
}
  html.live.kbv .msgs { flex: 1 1 auto; max-height: none; -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 40px); mask-image: linear-gradient(to bottom, transparent 0, #000 40px); }
 html.live.kbv .msgs::before { content: ""; margin-top: auto; }
html.live.kbv #normalbar, html.live.kbv #sbar { background: linear-gradient(to bottom, rgba(255,255,255,0.9), rgba(255,255,255,0)) !important; }
html.live.kbv .inputbar { background: #ffffff !important; border-top: 0 !important; }
html.live.kbv .inputbar .iconbtn { color: #1c2a21 !important; }
html.live.kbv .mwrap { -webkit-mask-image: linear-gradient(to bottom, transparent 0, rgba(0,0,0,.4) 28px, #000 80px, #000 calc(100% - 24px), transparent 100%); mask-image: linear-gradient(to bottom, transparent 0, rgba(0,0,0,.4) 28px, #000 80px, #000 calc(100% - 24px), transparent 100%); }html.sky.live.kbv .mwrap {
  --sky-fade: 0.72; --sky-edge: 0.95; --sky-edge-h: 44px;
  background-color: var(--sky-bg, #eaf5ff);
  background-image:
    linear-gradient(to bottom, rgba(255,255,255,var(--sky-edge)), rgba(255,255,255,0)),
    linear-gradient(to top, rgba(255,255,255,var(--sky-edge)), rgba(255,255,255,0)),
    linear-gradient(rgba(255,255,255,var(--sky-fade)), rgba(255,255,255,var(--sky-fade))),
    var(--sky-img);
  background-size: 100% var(--sky-edge-h), 100% var(--sky-edge-h), 100% 100%, 100% auto;
  background-position: top, bottom, 0 0, top center;
  background-repeat: no-repeat;
}
 /* Entertainment live chat: black chat, normal input */
html.live #normalbar, html.live #sbar { background: linear-gradient(to bottom, rgba(0,0,0,.75), rgba(0,0,0,0)) !important; }
html.live #normalbar, html.live #normalbar *, html.live #sbar, html.live #sbar * { color: #fff !important; }
html.live.kbv #normalbar, html.live.kbv #sbar { background: #000 !important; }
html.live.kbv .mwrap { background: #000 !important; border-top: 0 !important; -webkit-mask-image: none !important; mask-image: none !important; }
html.live.kbv .msgs { padding-bottom: 10px !important; }
html.live.kbv .msgs { -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 20px) !important; mask-image: linear-gradient(to bottom, transparent 0, #000 20px) !important; }
html.live.kbv .inputbar { background: #fff !important; }
html.live.kbv .inputbar .iconbtn { color: #1c2a21 !important; }
html.live.kbv #inp { background: #fff !important; color: #1c2a21 !important; }
/* Shorts: floating chat text over the video */
html.live.shorts #normalbar, html.live.shorts #sbar, html.live.shorts.kbv #normalbar, html.live.shorts.kbv #sbar { background: linear-gradient(to bottom, rgba(0,0,0,.6), rgba(0,0,0,0)) !important; }
html.live.shorts.kbv .mwrap { margin-top: 0 !important; align-items: flex-end !important; background: transparent !important; background-image: none !important; -webkit-mask-image: none !important; mask-image: none !important; }
html.live.shorts .msgs, html.live.shorts.kbv .msgs { flex: 0 1 auto !important; max-height: 38vh !important; -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 40%) !important; mask-image: linear-gradient(to bottom, transparent 0, #000 40%) !important; }
html.live.shorts .mrow { padding-left: 12px !important; padding-right: 12px !important; justify-content: flex-start !important; }
html.live.shorts .mrow.sel { background: transparent !important; }
html.live.shorts .mrow .mcol { align-items: flex-start !important; max-width: 82% !important; }
html.live.shorts .mcol .msg.in, html.live.shorts .mcol .msg.out { background: transparent !important; box-shadow: none !important; border-radius: 0 !important; padding: 0 !important; font-size: 14px; text-shadow: 0 1px 3px #000, 0 0 2px #000; }
html.live.shorts .mcol .msg.in { color: #fff !important; }
html.live.shorts .mcol .msg.out { color: #b7f0c2 !important; }
html.live.shorts .mrow.callrow.call-missed .mcol .msg { color: #ff5a5a !important; }
html.live.shorts .mcol .msg.in { border: 0 !important; }
  html.live.shorts .reacts { margin: 1px 0 2px !important; gap: 2px !important; }
html.live.shorts .rp { font-size: 11px !important; padding: 0 4px !important; border-radius: 9px !important; box-shadow: none !important; }
html.live.shorts .rp .rpn { font-size: 9px !important; margin-left: 2px !important; }
html.live.shorts .msg .meta { display: none !important; }
html.live.shorts .sname { display: inline !important; margin: 0 5px 0 0 !important; font-size: 12px !important; color: #9fd8ff !important; }
html.live.shorts .msg .mtext { display: inline; }

/* ===== green look: top header only (Light theme) ===== */
html[data-theme="light"]:not(.live) #normalbar {
  position: relative; z-index: 3; border-bottom: 0;
  background:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 340 80' preserveAspectRatio='none'%3E%3Cpath d='M0 62C70 52 130 78 210 68S300 56 340 64V80H0Z' fill='%23c6efc2'/%3E%3Cpath d='M0 73C80 66 150 80 230 74S310 71 340 73V80H0Z' fill='%23fff'/%3E%3C/svg%3E") center / 100% 100% no-repeat,
    linear-gradient(180deg, #f3fcf1, #e3f7e0);
}
html[data-theme="light"]:not(.live):not(.mini) #normalbar { height: 80px; padding: 8px 6px 20px 8px; box-sizing: border-box; }
html[data-theme="light"]:not(.live):not(.mini) .gmenu { top: 72px; }
/* back button: plain arrow, no background, with space on the right */
html[data-theme="light"]:not(.live):not(.embed) #backBtn { display: flex; }
html[data-theme="light"]:not(.live) #backBtn {
  padding: 4px 6px; flex: none; align-items: center; margin-right: 12px;
  background: none; border: 0; box-shadow: none; color: #0a5d10;
}
/* avatar, name, status, icons */
html[data-theme="light"]:not(.live) #av:not(.img) { background: #e4f1fb; color: #1c2a21; border: 1.5px solid #a9d9bd; }
html[data-theme="light"]:not(.live) #nm { color: #0a5d10; font-weight: 700; }
html[data-theme="light"]:not(.live) #st,
html[data-theme="light"]:not(.live) #st.typing { color: #4b2a8c; font-weight: 400; }
html[data-theme="light"]:not(.live) #normalbar .iconbtn { color: #0a9d12; }
html[data-theme="light"]:not(.live) .inputbar .send { background: #0a9d12 !important; }
 html[data-theme="light"]:not(.live):not(.mini) #selbar {
  position: relative; z-index: 3; border-bottom: 0;
  height: 80px; padding: 8px 10px 20px 8px; box-sizing: border-box;
  background:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 340 80' preserveAspectRatio='none'%3E%3Cpath d='M0 62C70 52 130 78 210 68S300 56 340 64V80H0Z' fill='%23c6efc2'/%3E%3Cpath d='M0 73C80 66 150 80 230 74S310 71 340 73V80H0Z' fill='%23fff'/%3E%3C/svg%3E") center / 100% 100% no-repeat,
    linear-gradient(180deg, #f3fcf1, #e3f7e0);
}
html[data-theme="light"]:not(.live) #selbar .iconbtn, html[data-theme="light"]:not(.live) #selbar .count { color: #0a5d10; }
.meta .stm { display: inline-flex; align-items: center; }
.meta .stm svg { width: 10px; height: 10px; }
.starfly { position: fixed; z-index: 200; pointer-events: none; animation: starfly .8s ease-out forwards; }
@keyframes starfly { 0% { transform: translateY(0); opacity: 1; } 100% { transform: translateY(-38px); opacity: 0; } }
.msg:has(> .mgrid) { width: 260px; max-width: 100%; padding: 3px; }
.mgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 2px; border-radius: 9px; overflow: hidden; }
.mgrid .gt { position: relative; aspect-ratio: 1 / 1; background: rgba(128,128,128,0.18); cursor: pointer; overflow: hidden; }
.mgrid .gt img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
.mgrid.n3 .gt:first-child { grid-column: 1 / 3; aspect-ratio: 4 / 3; }
.mgrid .gmore { position: absolute; inset: 0; background: rgba(0,0,0,.5); color: #fff; font-size: 30px; font-weight: 500; display: flex; align-items: center; justify-content: center; }
.msg.imgonly > .mtext { display: none; }
.msg.imgonly > .meta { position: absolute; right: 8px; bottom: 7px; margin: 0; float: none; color: #fff; background: rgba(0,0,0,.4); border-radius: 10px; padding: 2px 6px; }
.msg.imgonly > .meta .tick { color: #fff; }
.msg.imgonly > .meta .tick.seen { color: #34b7f1; }
.box.ask { max-width: 300px; padding: 22px 20px 16px; border-radius: 22px; text-align: center; }
.ask-ic { width: 52px; height: 52px; margin: 0 auto 12px; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: #fdeaea; color: #c0392b; }
.ask h3 { padding: 0 0 6px; font-size: 17px; }
.ask p { margin: 0 0 16px; font-size: 14px; color: var(--sub); }
.ask-row { display: flex; gap: 10px; }
.ask-row.col { flex-direction: column; }
.ask-row button { flex: 1; padding: 11px; border: 0; border-radius: 22px; font-size: 14px; font-weight: 600; font-family: inherit; cursor: pointer; background: rgba(128,128,128,.15); color: var(--txt); }
.ask-row button.red { background: #d64533; color: #fff; }
.ask-ic.green { background: #e6f6ec; color: #1f6b40; }
.ask-row button.ok { background: var(--accent); color: #fff; }
.box.ask { overflow-y: auto; }
.box.ask > * { flex-shrink: 0; }
.ask-opts { display: flex; flex-direction: column; gap: 8px; margin: 0 0 14px; }
.ask-opts button { padding: 11px; border: 1.5px solid var(--bd); border-radius: 14px; background: var(--inb); color: var(--txt); font-size: 14px; font-weight: 600; font-family: inherit; cursor: pointer; }
.ask-opts button.on { border-color: var(--accent); background: var(--bar); }
.gi-sw { width: 44px; height: 26px; border-radius: 13px; position: relative; background: #b8c7bc; flex: none; }
.gi-sw i { position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: #fff; transition: left .15s; }
.gi-sw.on { background: var(--accent); }
.gi-sw.on i { left: 21px; }
   .fwdrow:nth-of-type(5n+1) .avatar:not(.img) { background: #e1fbe1 !important; color: #1c2a21 !important; }
  .fwdrow:nth-of-type(5n+2) .avatar:not(.img) { background: #eee0fd !important; color: #1c2a21 !important; }
  .fwdrow:nth-of-type(5n+3) .avatar:not(.img) { background: #fdf4d5 !important; color: #1c2a21 !important; }
  .fwdrow:nth-of-type(5n+4) .avatar:not(.img) { background: #ddf2fd !important; color: #1c2a21 !important; }
  .fwdrow:nth-of-type(5n) .avatar:not(.img) { background: #fde2e8 !important; color: #1c2a21 !important; }
  #fwdModal .fwdhead { position: relative; height: 80px; padding: 0 8px 14px; background: #dff3e4; }
  #fwdModal .fwdhead::before, #fwdModal .fwdhead::after { content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 22px; pointer-events: none; background-size: 100% 100%; }
  #fwdModal .fwdhead::before { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 340 22' preserveAspectRatio='none'%3E%3Cpath fill='%231D9E75' fill-opacity='.2' d='M0 4C70-6 130 20 210 10S300-2 340 6V22H0Z'/%3E%3C/svg%3E"); }
  #fwdModal .fwdhead::after { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 340 22' preserveAspectRatio='none'%3E%3Cpath fill='%23ffffff' d='M0 15C80 8 150 22 230 16S310 13 340 15V22H0Z'/%3E%3C/svg%3E"); }
</style>
<style>
  /* MyChat Official: the look above is copied from chat.html */
  html.embed #backBtn { display: inline-flex !important; }
  .foot { flex: none; text-align: center; font-size: 13px; color: var(--sub); background: var(--inb); border-top: 1px solid var(--bd); padding: 18px 14px; padding-bottom: calc(14px + env(safe-area-inset-bottom, 0px)); }
  .tick-badge { display: inline-flex; align-items: center; justify-content: center; width: 15px; height: 15px; margin-left: 6px; border-radius: 50%; background: var(--accent); color: #fff; font-size: 10px; vertical-align: 1px; }
</style>
</head>
<body>
<div class="app">
  <header class="chatbar" id="normalbar">
    <a class="back" id="backBtn" href="index.html" aria-label="Back"><svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg></a>
    <div class="avatar" id="av">M</div>
    <div class="who">
      <p class="name" id="nm">MyChat Official<span class="tick-badge">&#10003;</span></p>
      <p class="status" id="st">Official account</p>
    </div>
  </header>
  <div class="mwrap"><main class="msgs" id="msgs"></main></div>
  <div class="foot">Only MyChat can send messages</div>
</div>
<script>
var msgs = document.getElementById("msgs");
(function () {
  var SKIP = ["dark", "midnight", "aurora", "sunrise", "lagoon", "forest"];
  var root = document.documentElement;
  var last = "";
  function skyName() {
    var h = new Date().getHours();
    if (h >= 5 && h < 10) return "morning";
    if (h >= 10 && h < 13) return "clouds";
    if (h >= 13 && h < 16) return "afternoon";
    if (h >= 16 && h < 19) return "evening";
    return "night";
  }
  function updateSky() {
    var wp = (getComputedStyle(root).getPropertyValue("--wp-img") || "").trim();
    var theme = root.getAttribute("data-theme") || "light";
    var on = (wp === "" || wp === "none") && SKIP.indexOf(theme) < 0;
    root.classList.toggle("sky", on);
    if (!on) { last = ""; return; }
    var n = skyName();
    if (n === last) return;
    last = n;
    msgs.parentNode.style.setProperty("--sky-img", 'url("/bg/bg-' + n + '.jpg")');
    var im = new Image();
    im.onload = function () {
      try {
        var c = document.createElement("canvas");
        c.width = 16; c.height = 16;
        var x = c.getContext("2d");
        x.drawImage(im, 0, 0, 16, 16);
        var d = x.getImageData(0, 15, 16, 1).data, r = 0, g = 0, b = 0;
        for (var i = 16; i < 48; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
        msgs.parentNode.style.setProperty("--sky-bg", "rgb(" + Math.round(r / 8) + "," + Math.round(g / 8) + "," + Math.round(b / 8) + ")");
      } catch (e) {}
    };
    im.src = "/bg/bg-" + n + ".jpg";
  }
  updateSky();
  setInterval(updateSky, 60000);
  new MutationObserver(updateSky).observe(root, { attributes: true, attributeFilter: ["style", "data-theme"] });
})();
</script>
<script>
(function () {
  var token = localStorage.getItem("mychat_token");
  if (!token) { location.href = "login.html"; return; }
  var embed = window.self !== window.top;
  if (embed) document.documentElement.classList.add("embed");
  var box = document.getElementById("msgs"), count = -1;

  document.getElementById("backBtn").addEventListener("click", function (e) {
    if (!embed) return;
    e.preventDefault();
    if (window.parent.MCPG) window.parent.MCclose(); else window.parent.closeRight();
  });

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function paint(msgs) {
    box.textContent = "";
    var prev = "";
    msgs.forEach(function (m) {
      var d = new Date(Number(m.created_ms)), day = d.toDateString();
      if (day !== prev) {
        prev = day;
        var label = day === new Date().toDateString() ? "Today" : day === new Date(Date.now() - 86400000).toDateString() ? "Yesterday" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
        var line = el("div", "dayline");
        line.appendChild(el("span", "", label));
        box.appendChild(line);
      }
      var row = el("div", "mrow in"), col = el("div", "mcol"), b = el("div", "msg in");
      b.appendChild(el("span", "mtext", m.body));
      b.appendChild(el("span", "meta", d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })));
      col.appendChild(b);
      row.appendChild(col);
      box.appendChild(row);
    });
    box.scrollTop = box.scrollHeight;
  }
  function api(method, path) {
    return fetch("/api/official" + path, { method: method, headers: { Authorization: "Bearer " + token } })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); });
  }
  function load() {
    api("GET", "").then(function (d) {
      if (d.messages.length === count) return;
      count = d.messages.length;
      paint(d.messages);
      api("POST", "/seen").catch(function () {});
    }).catch(function () {});
  }
  setInterval(function () { if (!document.hidden) load(); }, 60000);
  load();
})();
</script>
</body>
</html>
