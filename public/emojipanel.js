/* Same emoji panel as the chat page, for share.html */
(function () {
var EMOJI_CATS = [
  ["😀", "😀😃😄😁😆😅😂🤣🙂🙃😉😊😇🥰😍🤩😘😗😚😙😋😛😜🤪😝🤑🤗🤭🤫🤔🤐😐😑😶😏😒🙄😬😌😔😪😴😷🤒🤕🤢🤮🥵🥶😵🤯🤠😎🤓🧐😕😟🙁😮😯😲😳🥺😦😧😨😰😥😢😭😱😖😣😞😓😩😫🥱😤😡😠🤬"],
  ["👍", "👍👎👊✊🤛🤜👏🙌👐🤲🤝🙏💪👌🤞🤟🤘🤙👈👉👆👇👋🤚✋🖖👀👅👄🧠👶🧒👦👧👨👩🧓👴👵🙋🙆🙅🤷🤦💁🙇💃🕺"],
  ["❤️", "❤️🧡💛💚💙💜🖤🤍🤎💔💕💞💓💗💖💘💝💟🔥✨⭐🌟💫💥💯✅❌⚡🎉🎊🎁🎂🏆🥇🎈"],
  ["🐶", "🐶🐱🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🐔🐧🐦🦆🦉🐴🦄🐝🦋🐌🐢🐍🐙🐬🐳🌸🌹🌻🌴🍀🍁🍎🍌🍉🍇🍓🍑🍍🥭🍅🥕🌽🍕🍔🍟🌭🍿🍩🍪🍫🍦☕🍵🍺🥤"],
  ["⚽", "⚽🏀🏏🎾🎮🎧🎵🎶🎬📱💻📷🚗🚌🚀🏠🌍⏰💰💡📌📍🔔🔒🔑📚🎓💼🛒🌈🌙🌞🎤"]
];
var EKEY = {
  smile: "😀😃😄😁😊🙂😇☺️", happy: "😀😃😄😁😊🥳🤩", laugh: "😂🤣😆😄😹", cry: "😢😭🥲😿", sad: "😢😭😞😔🙁☹️",
  angry: "😡😠🤬😤", love: "❤️😍🥰😘💕💖💘😻", heart: "❤️🧡💛💚💙💜🖤🤍💔💕💞💓💗💖", kiss: "😘😗😚😙💋",
  cool: "😎🤓😏", think: "🤔🧐", sleep: "😴💤😪", sick: "🤒🤕🤢🤮😷", surprise: "😮😯😲😳🤯", shy: "😳🥺🙈",
  yes: "👍✅👌🙆", no: "👎❌🙅🚫", ok: "👌👍🆗", clap: "👏🙌", pray: "🙏", thanks: "🙏🤝", hand: "👋🤚✋🖐️🖖👏🙌",
  strong: "💪", fire: "🔥", star: "⭐🌟✨💫", party: "🎉🎊🥳🎈🎂🎁", gift: "🎁🎀", cake: "🎂🍰", win: "🏆🥇🎉",
  dog: "🐶🐕", cat: "🐱🐈😺", animal: "🐶🐱🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵", bird: "🐦🐧🦆🦉🐔", flower: "🌸🌹🌻🌷🌺", tree: "🌴🌳🍀🍁",
  food: "🍕🍔🍟🌭🍿🍩🍪🍫🍦", pizza: "🍕", burger: "🍔", fruit: "🍎🍌🍉🍇🍓🍑🍍🥭", drink: "☕🍵🍺🥤", coffee: "☕", tea: "🍵",
  ball: "⚽🏀🏏🎾", cricket: "🏏", game: "🎮🎲", music: "🎵🎶🎧🎤", movie: "🎬📽️", phone: "📱☎️", laptop: "💻",
  car: "🚗🚌🚀", home: "🏠", money: "💰💵🤑", time: "⏰⌚", sun: "🌞☀️", moon: "🌙🌛", rain: "🌧️☔", rainbow: "🌈",
  baby: "👶🧒", boy: "👦👨", girl: "👧👩", old: "👴👵🧓", face: "😀😃😄😁😆😅😂🤣🙂😉😊😇"
};
var css = document.createElement("style");
css.textContent =
  ".emojipanel{flex:none;height:320px;background:var(--inb);border-top:1px solid var(--bd);display:none;flex-direction:column;color:var(--txt)}" +
  "#eSearch{margin:6px 8px 2px;padding:8px 14px;border:1.5px solid #6b7682;border-radius:18px;font:14px inherit;outline:none;background:var(--inb);color:var(--txt)}" +
  ".etabs{display:flex;flex:none;border-bottom:1px solid var(--bd)}" +
  ".etabs button{flex:1;background:none;border:0;border-bottom:2px solid transparent;font-size:24px;padding:8px 0;cursor:pointer}" +
  ".etabs button.on{border-bottom-color:var(--accent)}" +
  ".egrid{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:6px;display:grid;grid-template-columns:repeat(auto-fill,minmax(54px,1fr));align-content:start}" +
  ".egrid button{background:none;border:0;font-size:38px;padding:6px;cursor:pointer}" +
  ".egrid img.emoji{width:1.05em;height:1.05em;vertical-align:middle}.etabs img.emoji{width:1em;height:1em;vertical-align:middle}";
document.head.appendChild(css);

var panel = document.createElement("div");
panel.className = "emojipanel";
panel.id = "emojipanel";
panel.innerHTML = '<input id="eSearch" type="text" placeholder="Search emoji (smile, love, food...)" autocomplete="off"><div class="etabs" id="etabs"></div><div class="egrid" id="egrid"></div>';
document.body.appendChild(panel);
var box = panel.children[0], tabs = panel.children[1], grid = panel.children[2];

function hd(node) {
  if (!window.twemoji) return;
  window.twemoji.parse(node, {
    callback: function (icon) { return "/emoji/emoji_u" + icon.split("-").filter(function (c) { return c !== "fe0f"; }).map(function (c) { return c.length < 4 ? ("000" + c).slice(-4) : c; }).join("_") + ".png"; },
    attributes: function () { return { loading: "lazy", onerror: "this.replaceWith(document.createTextNode(this.alt))" }; }
  });
}
function split(s) {
  if (Array.isArray(s)) return s;
  var out = [];
  Array.from(s).forEach(function (ch) {
    if (ch === "\uFE0F" && out.length) out[out.length - 1] += ch;
    else out.push(ch);
  });
  return out;
}
function btn(parent, text, fn) {
  var b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  b.onclick = fn;
  parent.appendChild(b);
}
function fill(list) {
  grid.innerHTML = "";
  list.forEach(function (em) { btn(grid, em); });
  hd(grid);
  grid.scrollTop = 0;
}
function mark(i) {
  for (var t = 0; t < tabs.children.length; t++) tabs.children[t].className = t === i ? "on" : "";
}
function showCat(i) { mark(i); fill(split(EMOJI_CATS[i][1])); }
function build() {
  tabs.innerHTML = "";
  EMOJI_CATS.forEach(function (c, i) { btn(tabs, c[0], function () { showCat(i); }); });
  showCat(0);
  hd(tabs);
}
box.oninput = function () {
  var q = box.value.trim().toLowerCase();
  if (!q) { showCat(0); return; }
  var seen = {}, out = [];
  Object.keys(EKEY).forEach(function (k) {
    if (k.indexOf(q) < 0) return;
    split(EKEY[k]).forEach(function (em) { if (!seen[em]) { seen[em] = 1; out.push(em); } });
  });
  mark(-1);
  fill(out);
};
function loadAll() {
  fetch("https://cdn.jsdelivr.net/npm/unicode-emoji-json@0.8.0/data-by-group.json")
    .then(function (r) { return r.json(); })
    .then(function (d) {
      var cats = [];
      Object.keys(d).forEach(function (k) {
        var list = (d[k].emojis || d[k]).map(function (x) {
          var n = String(x.name || "").toLowerCase();
          if (n && !EKEY[n]) EKEY[n] = [x.emoji];
          return x.emoji;
        });
        if (list.length) cats.push([list[0], list]);
      });
      if (!cats.length) return;
      EMOJI_CATS = cats;
      build();
    })
    .catch(function () {});
}
var tw = document.createElement("script");
tw.src = "https://cdn.jsdelivr.net/npm/twemoji@14.0.2/dist/twemoji.min.js";
tw.onload = tw.onerror = function () { build(); loadAll(); };
document.head.appendChild(tw);
})();
