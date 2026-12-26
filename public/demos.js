/* Help Center: previews for all other features (dummy data only) */
function MCdemo(box, name, use, problem, back) {
  var run = 0, paused = false, speed = 1, root;
  var CSS = ".dm{background:#fff;color:#1c2a21;padding-bottom:24px;font-size:12px}" +
    ".dm-top{position:sticky;top:0;z-index:20;background:#fff;display:flex;gap:12px;align-items:center;padding:14px 16px;border-bottom:1px solid #e6e9e6;font-size:18px;font-weight:600}" +
    ".dm-top button{border:0;background:none;color:#1f9d55;display:flex}" +
    ".dm-ph{position:relative;width:280px;max-width:calc(100% - 32px);height:510px;margin:16px auto 0;border:1px solid #d5dbd5;border-radius:24px;overflow:hidden;background:#f7faf7}" +
    ".dm-hb{background:#e3f7e0;height:56px;padding:0 12px;font-weight:700;font-size:16px;display:flex;align-items:center;gap:10px;border-bottom:3px solid #c6efc2}" +
    ".dm-hb .r{margin-left:auto;display:flex;gap:4px}.dm-hb .r span{padding:4px 6px;border-radius:8px}" +
    ".dm-av{width:32px;height:32px;border-radius:50%;background:#e4f6e1;color:#146317;display:flex;align-items:center;justify-content:center;flex:none;font-weight:600}" +
    ".dm-rw{display:flex;gap:10px;align-items:center;padding:9px 12px;background:#fff;border-bottom:1px solid #eef2ee}" +
    ".dm-sm{display:block;font-size:11px;color:#6b7b71;font-weight:400}" +
    ".dm-menu{position:absolute;right:8px;top:48px;width:180px;max-height:440px;overflow:hidden;background:#fff;border:1px solid #e2e8e2;border-radius:10px;box-shadow:0 4px 14px rgba(0,0,0,.18);z-index:2}" +
    ".dm-menu .dm-rw{padding:8px 12px}" +
    ".dm-sheet{position:absolute;left:8px;right:8px;bottom:8px;background:#fff;border:1px solid #e2e8e2;border-radius:14px;box-shadow:0 -2px 14px rgba(0,0,0,.16);overflow:hidden;z-index:2}" +
    ".dm-bb{margin:10px 12px 0;padding:8px 12px;border-radius:12px;background:#fff;width:max-content;max-width:85%}" +
    ".dm-me{margin-left:auto;background:#dcfbcb}" +
    ".dm-bar{position:absolute;bottom:10px;left:8px;right:8px;display:flex;gap:6px;align-items:center}" +
    ".dm-inp{flex:1;background:#fff;border-radius:20px;padding:10px 12px;color:#6b7b71;white-space:nowrap;overflow:hidden}" +
    ".dm-ic{width:36px;height:36px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center;flex:none}" +
    ".dm-nav{position:absolute;bottom:0;left:0;right:0;display:flex;justify-content:space-around;padding:8px 0;background:#fff;border-top:1px solid #e2e6e3;font-size:10px;text-align:center}" +
    ".dm-nav span{padding:2px 3px;border-radius:8px}" +
    ".dm-fab{position:absolute;right:14px;bottom:62px;width:46px;height:46px;border-radius:50%;background:#dff3e4;border:1px solid #4caf7a;display:flex;align-items:center;justify-content:center;font-size:18px}" +
    ".dm-done{height:508px;background:#fff;padding:170px 20px 0;text-align:center;font-size:44px}.dm-done div{font-size:15px;line-height:1.5}" +
    ".dm .dm-hit{background:#ffe6cc!important;transition:background .2s}" +
    ".dm-cur{position:absolute;left:140px;top:430px;font-size:30px;line-height:1;z-index:6;pointer-events:none}" +
    ".dm-ov{position:absolute;inset:0;background:rgba(20,30,22,.72);display:none;align-items:center;padding:16px;z-index:8}" +
    ".dm-ov>div{background:#fff;border-radius:16px;padding:16px;line-height:1.6;font-size:14px;width:100%}" +
    ".dm-br{height:4px;background:#e4f6e1;border-radius:2px;margin-top:12px}.dm-br i{display:block;height:4px;width:0;background:#2e9e26;border-radius:2px}" +
    ".dm-cap{min-height:40px;text-align:center;margin:10px 16px;line-height:1.5;font-size:13px;font-weight:600}" +
    ".dm-ctl{display:flex;gap:8px;justify-content:center}" +
    ".dm-ctl button{background:#eaf6ec;color:#146317;border:0;border-radius:20px;padding:10px 20px;font-weight:600}" +
    ".dm-spd{display:flex;gap:10px;align-items:center;max-width:300px;margin:14px auto 0;padding:0 16px}.dm-spd input{flex:1;accent-color:#2e9e26}";

  /* ---------- screens ---------- */
  var P = ["Jeevan", "Dj", "Derangula Jeevan", "Jeevan D"];
  function id(s) { return "dm-" + String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-"); }
  function av(t) { return '<span class="dm-av">' + t + '</span>'; }
  function row(label, sub, icon, key) {
    return '<div class="dm-rw" data-k="' + id(key || label) + '">' + (icon ? av(icon) : "") + '<span>' + label + (sub ? '<span class="dm-sm">' + sub + '</span>' : "") + '</span></div>';
  }
  function tap$(label, icon, key) { return '<span data-k="' + id(key || label) + '">' + icon + '</span>'; }
  function nav(on) {
    return '<div class="dm-nav">' + [["💬", "Chats"], ["⭕", "Status"], ["▶️", "Entertainment"], ["✅", "Tasks"], ["💼", "Jobs"]].map(function (t) {
      return '<span data-k="' + id("tab " + t[1]) + '"' + (t[1] === on ? ' style="color:#0a9d12"' : "") + '>' + t[0] + '<br>' + t[1] + '</span>';
    }).join("") + '</div>';
  }
  function home(first) {
    return '<div class="dm-hb">' + av("J") + 'MyChat<span class="r">' + tap$("calls", "📞") + tap$("dots", "⋮") + '</span></div>' +
      '<div class="dm-rw" style="justify-content:space-around">' + ["All", "Unread", "Groups"].concat(first === "arch" ? ["Archived"] : []).map(function (c) { return '<span data-k="' + id("chip " + c) + '">' + c + '</span>'; }).join("") + '</div>' +
      P.filter(function (n) { return !(first === "arch" && n === "Dj"); }).map(function (n, i) { return row(n, ["See you at 5", "Photo", "Okay, done", "Call me later"][i], n.charAt(0), n); }).join("") +
      '<div class="dm-fab" data-k="dm-search">🔍</div>' + nav("Chats");
  }
  function dots() {
    return home() + '<div class="dm-menu">' + row("Broadcast lists") + row("Settings") + row("Feedback") + row("Help") + row("Logout") + '</div>';
  }
  function selBar() {
    return '<div class="dm-hb">✕ 1<span class="r">' + tap$("Pin", "📌") + tap$("Mute", "🔕") + tap$("Archive", "🗄️") + tap$("Delete", "🗑️") + '</span></div>' +
      P.map(function (n, i) { return row(n, "", n.charAt(0), n); }).join("");
  }
  function head(group, extra) {
    return '<div class="dm-hb">←<span data-k="dm-title">' + (group ? "Family group" : "Dj") + '</span><span class="r">' + (extra || tap$("video", "📹") + tap$("voice", "📞") + tap$("menu", "⋮")) + '</span></div>';
  }
  function chat(group) {
    return head(group) + '<div class="dm-bb" data-k="dm-msg">Are you free today?</div><div class="dm-bb dm-me" data-k="dm-mine">Yes, at 5</div>' +
      '<div class="dm-bar">' + ["+:attach", "😊:emoji"].map(function (x) { var a = x.split(":"); return '<span class="dm-ic" data-k="dm-' + a[1] + '">' + a[0] + '</span>'; }).join("") +
      '<span class="dm-inp" data-k="dm-type">Type a message</span><span class="dm-ic" data-k="dm-mic">🎤</span><span class="dm-ic" data-k="dm-send">➤</span></div>';
  }
  function msgSel(group) {
    var ic = [["Reply", "↩️"], ["Star", "⭐"], ["Pin", "📌"], ["Edit", "✏️"], ["Copy", "📋"]];
    if (group) ic.push(["Message info", "ℹ️"]);
    ic.push(["Forward", "➡️"], ["Remind me", "⏰"], ["Delete", "🗑️"]);
    return '<div class="dm-hb" style="height:auto;min-height:56px;flex-wrap:wrap">✕ 1<span class="r" style="flex-wrap:wrap;justify-content:flex-end;max-width:220px">' + ic.map(function (x) { return tap$(x[0], x[1]); }).join("") + '</span></div>' +
      '<div class="dm-bb dm-me dm-hit">Yes, at 5</div>' + (name === "Report" ? '<div class="dm-menu">' + row("Report") + '</div>' : "") +
      (name === "Select messages" ? '<div class="dm-bb" data-k="dm-msg">Are you free today?</div>' : "");
  }
  function menuMain(group) {
    var list = group ? ["Group info", "Starred messages", "Appearance", "Reminders", "Scheduled messages", "Mute notifications", "Hide and lock", "Disappearing messages", "Clear chat"]
      : ["Video call", "Audio call", "Search in chat", "Starred messages", "Media, links and docs", "Reminders", "Scheduled messages", "Safe Trip", "More ›"];
    return chat(group) + '<div class="dm-menu">' + list.map(function (x) { return row(x, "", "", x === "More ›" ? "more" : x); }).join("") + '</div>';
  }
  var MORE = ["Appearance", "Hide and lock", "Special alert", "Watch video", "Export chat", "Chat analytics", "Disappearing messages", "Block contact", "Clear chat"];
  function menuMore() { return chat() + '<div class="dm-menu">' + row("‹ Back") + MORE.map(function (x) { return row(x); }).join("") + '</div>'; }
  function sheet() {
    return chat() + '<div class="dm-sheet">' + [["😊", "Emoji"], ["🖼️", "Photo"], ["📷", "Camera"], ["🎵", "Audio"], ["📎", "File"], ["📊", "Poll"], ["📍", "Location"]].map(function (x) { return row(x[0] + " " + x[1], "", "", x[1]); }).join("") + '</div>';
  }
  function page(title, rows) {
    return '<div class="dm-hb">← ' + title + '</div>' + rows.map(function (r) { var a = r.split("|"); return row(a[0], a[1]); }).join("");
  }
  var SETTINGS = ["View my profile", "Contacts", "Invite friends", "Privacy", "App lock", "Secret code", "Panic button", "Customize look", "Import and export", "Alerts", "Busy mode", "Update"];
  function done(icon, text) { return '<div class="dm-done">' + icon + '<div>' + text + '</div></div>'; }

  /* ---------- the engine ---------- */
  function $(i) { return box.querySelector("#" + i); }
  function show(html, cap) { $("dmS").innerHTML = html; $("dmCap").textContent = cap; }
  function wait(ms, me, tick) {
    return new Promise(function (ok, no) {
      var t = 0, last = Date.now();
      (function f() {
        if (me !== run || !root.isConnected) return no();
        var now = Date.now();
        if (!paused) t += (now - last) * speed;
        last = now;
        if (tick) tick(Math.min(t / ms, 1));
        if (t >= ms) ok(); else setTimeout(f, 60);
      })();
    });
  }
  async function tap(key, me, hold) {
    var list = $("dmS").querySelectorAll('[data-k="' + id(key).replace(/^dm-dm-/, "dm-") + '"]');
    var el = list[list.length - 1];
    if (!el) return;
    var p = box.querySelector(".dm-ph").getBoundingClientRect(), r = el.getBoundingClientRect(), c = $("dmCur");
    c.style.transition = "left " + (0.7 / speed) + "s, top " + (0.7 / speed) + "s, transform .2s";
    c.style.left = (r.left - p.left + Math.min(r.width / 2, 110) - 12) + "px";
    c.style.top = (r.top - p.top + r.height / 2 - 4) + "px";
    await wait(900, me);
    el.classList.add("dm-hit");
    c.style.transform = "scale(.75)";
    await wait(hold ? 1500 : 600, me);
    c.style.transform = "";
  }
  async function explain(html, me) {
    $("dmOt").innerHTML = html;
    $("dmCur").style.display = "none";
    $("dmOv").style.display = "flex";
    await wait(3000 + html.length * 30, me, function (k) { $("dmBar").style.width = (k * 100) + "%"; });
    $("dmOv").style.display = "none";
    $("dmCur").style.display = "";
  }

  /* ---------- the steps of each feature ---------- */
  async function steps(me) {
    async function go(html, cap, key, hold) { show(html, cap); await wait(700, me); if (key) await tap(key, me, hold); }
    async function end(icon, text) { show(done(icon, text), text); $("dmCur").style.display = "none"; await wait(2500, me); $("dmCur").style.display = ""; }
    async function start(cap) { await go(home(), cap || "Start on the home page"); }
    async function openChat(group) {
      await start();
      if (group) { await go(home(), "Tap Groups", "chip Groups"); await go(page("MyChat", ["Family group|Dj: Hello"]), "Open a group", "Family group"); }
      else await go(home(), "Open a chat", "Dj");
    }
    async function hold(icon, result) {
      await start("Press and hold a chat");
      await tap("Dj", me, true);
      await go(selBar(), "Tap " + icon, icon);
      await end("✅", result);
    }
    async function msg(action, result, icon, group) {
      await openChat(group);
      await go(chat(group), "Press and hold a message", "dm-mine", true);
      await go(msgSel(group), "Tap " + action, action);
      await end(icon, result);
    }
    async function menu(item, group) {
      await openChat(group);
      await go(chat(group), "Tap the 3 dots", "menu");
      if (!group && MORE.indexOf(item) >= 0) { await go(menuMain(), "Tap More", "more"); await go(menuMore(), "Tap " + item, item); }
      else await go(menuMain(group), "Tap " + item, item);
    }
    async function panel(title, rows, key, cap) { await go(page(title, rows), cap || "Tap " + key.split("|")[0], key.split("|")[0]); }
    async function settings(item) {
      await start("Tap the 3 dots");
      await tap("dots", me);
      await go(dots(), "Tap Settings", "Settings");
      await go(page("Settings", SETTINGS), "Tap " + item, item);
    }
    async function tab(t) { await start(); await go(home(), "Tap " + t + " at the bottom", "tab " + t); }
    async function attach(item) {
      await openChat();
      await go(chat(), "Tap the attach button", "dm-attach");
      await go(sheet(), "Tap " + item, item);
    }
    async function info(item) {
      await menu("Group info", true);
      await go(page("Group info", [item, "Jeevan|Admin", "Jeevan D"]), "Tap " + item, item);
    }

    switch (name) {
      case "Search chats": await start(); await go(home(), "Tap the search button", "dm-search"); await end("🔍", "Type a name, the chat shows"); break;
      case "New chat by number": await start(); await go(home(), "Tap the search button", "dm-search"); await panel("Search", ["98765 43210|Search this number"], "98765 43210", "Type the mobile number"); await panel("Result", ["Jeevan D|On MyChat"], "Jeevan D", "Tap the person"); await end("💬", "Your new chat is open"); break;
      case "Pin chat": await hold("Pin", "Dj stays on top. You can pin up to 3"); break;
      case "Mute chat": await hold("Mute", "No more alerts from Dj"); break;
      case "Archive chat": await hold("Archive", "Dj moved to Archived"); await go(home("arch"), "Open Archived to see it", "chip Archived"); break;
      case "Delete chat": await hold("Delete", "The chat is removed from your list"); break;
      case "Reply": await msg("Reply", "Type your answer and send", "↩️"); break;
      case "Edit message": await msg("Edit", "Change the text and send", "✏️"); break;
      case "Copy message": await msg("Copy", "Text copied. Paste it anywhere", "📋"); break;
      case "Forward": await msg("Forward", "Pick a person, the message is sent", "➡️"); break;
      case "Star message": await msg("Star", "Saved in Starred messages", "⭐"); break;
      case "Pin message": await msg("Pin", "The message stays at the top of the chat", "📌"); break;
      case "Delete message":
        await openChat(); await go(chat(), "Press and hold a message", "dm-mine", true); await go(msgSel(), "Tap Delete", "Delete");
        await panel("Delete message?", ["Delete for me", "Delete for everyone", "Cancel"], "Delete for everyone"); await end("🗑️", "The message is removed"); break;
      case "Select messages":
        await openChat(); await go(chat(), "Press and hold a message", "dm-mine", true); await go(msgSel(), "Tap another message too", "dm-msg"); await go(msgSel(), "Now choose an action", "Forward"); await end("☑️", "The action runs on all selected"); break;
      case "Remind me": await msg("Remind me", "Pick the time. See it in Reminders", "⏰"); break;
      case "Report": await openChat(); await go(chat(), "Press and hold a message", "dm-msg", true); await go(msgSel(), "Tap Report", "Report"); await panel("Report message", ["Send report"], "Send report"); await end("⚠️", "Your report is sent"); break;
      case "Search in chat": await menu("Search in chat"); await end("🔎", "Type a word to find it"); break;
      case "Clear chat": await menu("Clear chat"); await panel("Clear chat?", ["Clear", "Cancel"], "Clear"); await end("🧹", "Cleared only for you"); break;
      case "Schedule message": await menu("Scheduled messages"); await panel("Scheduled messages", ["Schedule a message"], "Schedule a message"); await panel("Schedule message", ["Good morning|Message", "Tomorrow 8:00 AM|Date and time", "Schedule"], "Schedule"); await end("🕒", "It will be sent later"); break;
      case "Disappearing messages": await menu("Disappearing messages"); await panel("Disappearing messages", ["Pick a time", "Off"], "Pick a time"); await end("⏳", "New messages vanish for you after this time"); break;
      case "Hide and lock": await menu("Hide and lock"); await panel("Hide and lock this chat?", ["Hide", "Cancel"], "Hide"); await end("🔒", "The chat moved to your locked page"); await explain("<b>To open it again</b><br>Type your secret code in the home search.", me); break;
      case "Secret code": await settings("Secret code"); await panel("Secret code", ["Change code", "Forgot secret code"], "Change code"); await end("🔑", "Your new code is saved"); break;
      case "Chat analytics": await menu("Chat analytics"); await end("📈", "You see numbers about this chat"); break;
      case "Watch video": await menu("Watch video"); await end("▶️", "A small player opens. Drag or resize it"); break;
      case "Secret alert": await menu("Special alert"); await end("🚨", "Set up and send your special alert"); break;
      case "Block": await menu("Block contact"); await end("🚫", "This person cannot message you"); break;
      case "Export chat": await menu("Export chat"); await end("📤", "The chat is saved as a text file"); break;
      case "Import chat": await settings("Import and export"); await panel("Import and export", ["Import chat", "Export chat"], "Import chat"); await panel("Import chat", ["Choose file|Chat export file"], "Choose file"); await end("📥", "Old messages come into MyChat"); break;
      case "Photos, videos and files": await attach("Photo"); await panel("Your files", ["beach.jpg", "Send"], "Send"); await end("🖼️", "The photo is sent"); break;
      case "Voice message": await openChat(); await go(chat(), "Tap the mic", "dm-mic", true); await go(chat(), "Speak, then tap Send", "dm-send"); await end("🎤", "Your voice message is sent"); break;
      case "Emojis": await openChat(); await go(chat(), "Tap the emoji button", "dm-emoji"); await panel("Emojis", ["😀", "👍", "🎉"], "👍", "Pick one"); await end("👍", "Emoji sent"); break;
      case "Location": await attach("Location"); await panel("Location", ["Send current location", "Share live location"], "Send current location"); await end("📍", "Your location is sent"); break;
      case "Poll": await attach("Poll"); await panel("Create poll", ["Where to meet?|Question", "Park, Home|Options", "Send"], "Send"); await end("📊", "People can vote now"); break;
      case "View once": await attach("Photo"); await panel("Send photo", ["View once|Turn it on", "Send"], "View once"); await panel("Send photo", ["View once|On", "Send"], "Send"); await end("👁️", "It opens only one time"); break;
      case "Chat panel": await tab("Entertainment"); await panel("Entertainment", ["Nature video"], "Nature video", "Play a video"); await panel("Now playing", ["💬 Chat"], "💬 Chat", "Tap the chat button"); await end("💬", "Chat while the video plays"); break;
      case "New group": await start(); await go(home(), "Tap Groups", "chip Groups"); await panel("Groups", ["+ New group"], "+ New group"); await panel("New group", ["Jeevan D", "Derangula Jeevan", "Create"], "Jeevan D", "Choose people"); await panel("New group", ["Jeevan D|Selected", "Create"], "Create"); await end("👥", "Your group is ready"); break;
      case "Group members and admins": await info("Add person"); await panel("Add person", ["Jeevan D"], "Jeevan D"); await panel("Group info", ["Jeevan D|Member"], "Jeevan D", "Tap a member"); await panel("Jeevan D", ["Make admin", "Remove from group"], "Make admin"); await end("🛡️", "Jeevan D is now an admin"); break;
      case "Invite link and QR": await info("Invite link and QR"); await panel("Invite link and QR", ["Copy link", "Share", "Reset link"], "Copy link"); await end("🔗", "Send the link to people you trust"); break;
      case "Group permissions": await info("Group permissions"); await panel("Group permissions", ["Only admins can send messages", "Only admins can edit group info", "Only admins can add people", "Only admins can pin messages", "Approve new members", "Members can schedule messages"], "Only admins can send messages"); await end("🛡️", "Now only admins can send"); break;
      case "Message info": await msg("Message info", "See who got and read it", "ℹ️", true); break;
      case "Reactions": await openChat(true); await go(chat(true), "Press and hold a message", "dm-msg", true); await panel("React", ["👍", "❤️", "😂"], "👍", "Pick an emoji"); await end("👍", "Your reaction shows on the message"); break;
      case "Leave or delete group": await info("Leave group"); await panel("Leave group?", ["Leave", "Cancel"], "Leave"); await end("🚪", "You left the group"); break;
      case "Broadcast lists": await start("Tap the 3 dots"); await tap("dots", me); await go(dots(), "Tap Broadcast lists", "Broadcast lists"); await panel("Broadcast lists", ["New list"], "New list"); await panel("New list", ["Dj", "Jeevan D", "Create"], "Create", "Choose people, then Create"); await end("📢", "Each person gets your message separately"); break;
      case "Status": await tab("Status"); await panel("Status", ["My status|Tap to add"], "My status"); await panel("New status", ["Text", "Photo", "Video", "Voice", "Poll"], "Text"); await panel("Text status", ["Have a nice day", "Post"], "Post"); await end("⭕", "Your status is shared"); break;
      case "Status privacy and views": await tab("Status"); await panel("Status", ["Privacy", "My status"], "Privacy"); await panel("Status privacy", ["My contacts", "Only selected people"], "Only selected people"); await end("👀", "Only they can see your status"); break;
      case "Voice and video calls": await openChat(); await go(chat(), "Tap the video call button", "video"); await panel("Calling Dj", ["Mute", "Speaker", "Flip camera", "End call"], "End call", "In a call you can mute, flip and more"); await end("📱", "Call ended"); break;
      case "Call history": await start(); await go(home(), "Tap the call icon on top", "calls"); await panel("Calls", ["Dj|Missed call", "Jeevan D|Video call"], "Dj", "Tap a call to call back"); await end("🧾", "Your past calls are here"); break;
      case "Safe Trip": await menu("Safe Trip"); await end("🧭", "Follow the steps on the Safe Trip screen"); break;
      case "PIN or password lock": await settings("App lock"); await panel("App lock", ["PIN or password", "App icon", "Dummy pages"], "PIN or password"); await panel("PIN or password", ["Enter a new code", "Save"], "Save", "Type your code, then Save"); await end("🔐", "MyChat now asks this code"); break;
      case "App icon": await settings("App lock"); await panel("App lock", ["PIN or password", "App icon", "Dummy pages"], "App icon"); await panel("App icon", ["Calculator", "Weather"], "Calculator"); await end("🎭", "MyChat looks like a calculator"); break;
      case "Dummy pages": await settings("App lock"); await panel("App lock", ["PIN or password", "App icon", "Dummy pages"], "Dummy pages"); await panel("Dummy pages", ["Set secret spots", "Save"], "Set secret spots"); await end("🕵️", "Others see a harmless page"); break;
      case "Alerts": await settings("Alerts"); await panel("Alerts", ["Allow alerts|Turn on"], "Allow alerts"); await end("🔔", "You get new message alerts"); break;
      case "Privacy": await settings("Privacy"); await panel("Privacy", ["Read receipts", "Last seen", "Typing", "Profile photo"], "Last seen", "Change what you want"); await end("👓", "Your privacy choice is saved"); break;
      case "Customize look": await settings("Customize look"); await panel("Customize look", ["Theme", "Colour", "Text size", "Wallpaper"], "Theme"); await end("🎨", "Your new look is applied"); break;
      case "Busy mode": await settings("Busy mode"); await panel("Busy mode", ["Gender", "Message|I am busy now", "Time|1 hour", "Save"], "Save", "Fill the details, then Save"); await end("🌙", "People get your auto reply once"); break;
      case "My profile": await settings("View my profile"); await panel("My profile", ["Name|Jeevan", "About", "Song", "Cover and frame"], "About", "Tap what you want to change"); await end("🙂", "Your profile is updated"); break;
      case "Tasks": await tab("Tasks"); await panel("Tasks", ["Add task"], "Add task"); await panel("New task", ["Buy milk|Task", "Today 6 PM|Reminder", "Save"], "Save"); await end("✅", "Your task is added"); break;
      case "Jobs": await tab("Jobs"); await panel("Jobs", ["Private jobs", "Government jobs"], "Private jobs"); await panel("Private jobs", ["Office assistant|Like, save or apply"], "Office assistant", "Open a job"); await end("💼", "Save it or mark it applied"); break;
      case "Entertainment": await tab("Entertainment"); await panel("Entertainment", ["Movies", "Songs", "Comedy", "Shorts"], "Songs"); await end("🎬", "Pick a video and enjoy"); break;
      case "Contacts": await settings("Contacts"); await panel("Contacts", ["Jeevan D|Chat", "New person|Invite"], "Jeevan D"); await end("📇", "See friends who use MyChat"); break;
      case "Invite friends": await settings("Invite friends"); await panel("Invite friends", ["SMS", "WhatsApp", "Copy link", "QR code"], "Copy link"); await end("💌", "Send the link to your friend"); break;
      case "Share into MyChat": await go(page("Other app", ["beach.jpg", "Share"]), "In another app, tap Share", "Share"); await panel("Share with", ["MyChat"], "MyChat"); await panel("Pick a chat", ["Dj", "Jeevan D"], "Dj"); await end("📲", "Sent to Dj"); break;
      case "App update": await settings("Update"); await end("⬆️", "The new version downloads (Android app)"); break;
    }
  }

  async function play() {
    var me = ++run;
    paused = false;
    $("dmPause").textContent = "Pause";
    $("dmOv").style.display = "none";
    $("dmCur").style.display = "";
    try {
      show(home(), name);
      await explain("<b>" + name + "</b><br>" + use, me);
      await steps(me);
      await explain("<b>Problem?</b><br>" + problem, me);
      var t = "Hope you understand how to use " + name + ". Tap Replay to watch again.";
      show(done("👍", t), "");
      $("dmCur").style.display = "none";
    } catch (e) {}
  }

  box.innerHTML = "<style>" + CSS + "</style>" +
    '<div class="dm"><div class="dm-top"><button type="button" id="dmBack" aria-label="Back"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg></button>' + name + ' preview</div>' +
    '<div class="dm-ph"><div id="dmS"></div><div class="dm-cur" id="dmCur">👆</div><div class="dm-ov" id="dmOv"><div><div id="dmOt"></div><div class="dm-br"><i id="dmBar"></i></div></div></div></div>' +
    '<div class="dm-cap" id="dmCap" aria-live="polite"></div>' +
    '<div class="dm-ctl"><button type="button" id="dmPause">Pause</button><button type="button" id="dmReplay">Replay</button></div>' +
    '<div class="dm-spd"><label for="dmSpeed">Speed</label><input type="range" id="dmSpeed" min="0.5" max="2" step="0.25" value="1"><span id="dmVal">1x</span></div></div>';
  root = box.querySelector(".dm");
  box.scrollTop = 0;
  window.scrollTo(0, 0);
  $("dmBack").onclick = function () { run++; back(); };
  $("dmReplay").onclick = play;
  $("dmPause").onclick = function () { paused = !paused; this.textContent = paused ? "Play" : "Pause"; };
  $("dmSpeed").oninput = function () { speed = Number(this.value); $("dmVal").textContent = speed + "x"; };
  play();
}
