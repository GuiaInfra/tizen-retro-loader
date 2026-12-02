// Offline end-to-end test of library.js + app.js in jsdom.
// Mocks: Tizen filesystem (in-memory USB drive with write/move support),
// downloads (DATs and a cover served from fixtures/), canvas-free.
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const APP = require("path").join(__dirname, "..", "app");
const FIX = path.join(__dirname, "fixtures");
let fails = 0;
function check(label, cond, extra) {
  console.log((cond ? "PASS " : "FAIL ") + label + (extra !== undefined ? "  -> " + JSON.stringify(extra) : ""));
  if (!cond) fails++;
}

// ---------- fake USB drive ----------
const rnd = n => Buffer.alloc(n, 7);
const tree = {
  "removable_sda1": {
    "roms": {
      "sms": {
        "Kenseiden (USA, Europe).sms": rnd(2048),        // exact name (no CRC match)
        "kenseidn.zip": fs.readFileSync(path.join(FIX, "kenseidn.zip")), // CRC inside zip
        "golden axe warior.sms": rnd(1024),             // typo -> fuzzy
        "qwzx.sms": rnd(512),                           // unknown
        "readme.txt": Buffer.from("x"),
      },
      "arcade": { "mslug.zip": rnd(900), "notagame.zip": rnd(10) },
      "a2600": { "pitfall.a26": rnd(4096) },             // pasta criada pelo Retro Loader Prep (id)
    },
    "System Volume Information": { "IndexerVolumeGuid": rnd(16) },
    "$RECYCLE.BIN": { "x.sms": rnd(10) },
    "bios": { "neogeo.zip": rnd(100) },
  },
};
function getNode(p) { return p.split("/").reduce((n, k) => (n && typeof n === "object" && !Buffer.isBuffer(n)) ? n[k] : undefined, tree); }
function setNode(p, v) {
  const parts = p.split("/"); let n = tree;
  for (let i = 0; i < parts.length - 1; i++) { n[parts[i]] = n[parts[i]] || {}; n = n[parts[i]]; }
  n[parts[parts.length - 1]] = v;
}
function delNode(p) { const parts = p.split("/"); const parent = getNode(parts.slice(0, -1).join("/")); delete parent[parts[parts.length - 1]]; }
const isDir = v => v && typeof v === "object" && !Buffer.isBuffer(v);
const J = (a, b) => a ? a + "/" + b : b;
function fileObj(dirPath, name) {
  const v = getNode(J(dirPath, name));
  return {
    name, fullPath: J(dirPath, name), isDirectory: isDir(v), fileSize: isDir(v) ? 0 : v.length,
    listFiles(ok, err) { const n = getNode(J(dirPath, name)); if (!isDir(n)) return err && err(new Error("not dir")); ok(Object.keys(n).map(k => fileObj(J(dirPath, name), k))); },
  };
}
const tizen = {
  filesystem: {
    listStorages(ok) { ok([{ type: "EXTERNAL", state: "MOUNTED", label: "removable_sda1" }]); },
    resolve(p, ok, err) {
      const v = getNode(p);
      if (v === undefined) return err(new Error("NotFound " + p));
      const parts = p.split("/");
      ok(fileObj(parts.slice(0, -1).join("/"), parts[parts.length - 1]));
    },
    openFile(p, mode) {
      if (mode === "r") {
        const v = getNode(p);
        if (v === undefined || isDir(v)) throw new Error("NotFound " + p);
        return { readData: () => new Uint8Array(v), readString: () => v.toString("utf8"), close() {} };
      }
      let chunks = [];
      return {
        writeData(u8) { chunks.push(Buffer.from(u8)); },
        writeString(s) { chunks.push(Buffer.from(s, "utf8")); },
        close() { setNode(p, Buffer.concat(chunks)); },
      };
    },
    createDirectory(p, mk, ok) { if (!getNode(p)) setNode(p, {}); setTimeout(() => ok && ok(), 0); },
    moveFile(from, to, ow, ok, err) {
      const v = getNode(from); if (v === undefined) return err(new Error("nf"));
      if (getNode(to) !== undefined && !ow) return err(new Error("exists"));
      setNode(to, v); delNode(from); setTimeout(() => ok && ok(), 0);
    },
  },
};

// ---------- jsdom ----------
const html = fs.readFileSync(path.join(APP, "index.html"), "utf8").replace(/<script[\s\S]*?<\/script>/g, "");
const dom = new JSDOM(html, { runScripts: "outside-only", url: "file:///app/index.html" });
const w = dom.window;
w.tizen = tizen;
w.alert = () => {};
w.requestAnimationFrame = () => {};
w.HTMLElement.prototype.scrollIntoView = function () {};
w.TextDecoder = TextDecoder;
w.URL.createObjectURL = () => "blob:fake-" + Math.random().toString(36).slice(2);
w.URL.revokeObjectURL = () => {};
w.eval("window.__raEarlyErrors=[]; window.raShowError=function(m){document.getElementById('errors').textContent+=m+'\\n';};");
w.eval("window.qrcode=function(){return {addData(){},make(){},createSvgTag(){return ''}}}; window.BrowserFS={};");
w.eval(fs.readFileSync(path.join(APP, "cores.js"), "utf8"));
w.eval(fs.readFileSync(path.join(APP, "usbfs.js"), "utf8"));
w.eval(fs.readFileSync(path.join(APP, "library.js"), "utf8"));
let appJs = fs.readFileSync(path.join(APP, "app.js"), "utf8");
appJs = appJs.replace("function initPhoneLink() {", "function initPhoneLink() { return;");
setNode("removable_sda1/retroarchplus/covers/arcade/mslug.png", fs.readFileSync(path.join(FIX, "cover.png")));
setNode("removable_sda1/retroarchplus/library/arcade.json", Buffer.from(JSON.stringify({ files: { "mslug.zip": { t: "Metal Slug - Super Vehicle-001", st: "ok", sys: "FBNeo - Arcade Games", cv: "retroarchplus/covers/arcade/mslug.png" } } })));
w.eval(appJs);

// downloads served from fixtures
const net = [];
function serve(url) {
  net.push(decodeURIComponent(url));
  const u = decodeURIComponent(url);
  if (u.includes("libretro-database")) {
    const f = path.join(FIX, u.split("/").pop());
    if (fs.existsSync(f)) return Promise.resolve(fs.readFileSync(f));
    return Promise.reject(new Error("HTTP 404 " + url));
  }
  if (u.includes("/Named_Boxarts/Kenseiden (USA, Europe, Brazil) (En).png") ||
      u.includes("/Named_Boxarts/Metal Slug - Super Vehicle-001.png") ||
      u.includes("/Named_Titles/Golden Axe Warrior")) return Promise.resolve(fs.readFileSync(path.join(FIX, "cover.png")));
  return Promise.reject(new Error("HTTP 404 " + url));
}
w.RAPlus.download = (url) => serve(url).then(b => b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
w.RAPlus.downloadText = (url) => serve(url).then(b => b.toString("utf8"));
let played = null;
w.RAPlus.playUsbFile = (core, file, folder) => { played = { core: core.id, file: file.name, folder }; };

const T = w.RAPlusUI._t;
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 8000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await wait(20); } return false; }
function key(code) {
  const ev = new w.Event("keydown", { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "keyCode", { get: () => code });
  w.dispatchEvent(ev);
}
const $ = id => w.document.getElementById(id);
const active = () => w.document.querySelector(".screen.active").id;
const loadingOn = () => $("loading").classList.contains("active");

(async () => {
  // ---- unit ----
  check("crc32('123456789')", T.crc32(new Uint8Array(Buffer.from("123456789"))) === "CBF43926");
  const z = T.zipMain(new Uint8Array(fs.readFileSync(path.join(FIX, "kenseidn.zip"))));
  check("zipMain reads inner name + crc", z && z.name === "kenseidn.sms" && z.crc === "516ED32E", z);
  const sms = T.parseDat(fs.readFileSync(path.join(FIX, "Sega - Master System - Mark III.dat"), "utf8"), false);
  T.prepareFuzzy(sms);
  check("SMS dat parsed", sms.names.length > 400, sms.names.length);
  check("SMS crc index", sms.names[sms.crc["516ED32E"]] === "Kenseiden (USA, Europe, Brazil) (En)");
  const fz = T.fuzzy(sms, "golden axe warior", 3).map(r => [sms.names[r.i], +r.score.toFixed(2)]);
  check("fuzzy typo -> Golden Axe Warrior", /^Golden Axe Warrior/.test(fz[0][0]), fz);
  const fbn = T.parseDat(fs.readFileSync(path.join(FIX, "FBNeo - Arcade Games.dat"), "utf8"), true);
  check("FBNeo short name mslug", fbn.names[fbn.short["mslug"]] === "Metal Slug - Super Vehicle-001", fbn.names[fbn.short["mslug"]]);
  check("thumb name sanitizing", T.thumbName('A: B/C "x"') === "A_ B_C _x_");

  // ---- main screen: library of the Arcade (first start) ----
  await until(() => active() === "screen-library" && T.lib.c && !loadingOn());
  check("starts on the Arcade library", active() === "screen-library" && T.lib.c.id === "arcade", T.lib.c && T.lib.c.id);
  const tabs = [...w.document.querySelectorAll("#sys-tabs .tab")].map(t => t.getAttribute("data-id"));
  check("top bar lists consoles found on the USB drive", tabs.includes("sms") && tabs.includes("arcade") && tabs.includes("a2600") && tabs.length === 3, tabs);
  check("tab icon from retroarch-assets", w.document.querySelector("#sys-tabs .tab img").src.includes("retroarch-assets"));
  check("clock shown", /\d\d:\d\d/.test($("big-clock").textContent), $("big-clock").textContent);
  check("arcade library", T.lib.items.length === 2, T.lib.items.map(i => i.file.name));
  check("PC-prepared cover path resolved", T.metaMem.arcade.files["mslug.zip"].cv === "removable_sda1/retroarchplus/covers/arcade/mslug.png", T.metaMem.arcade.files["mslug.zip"].cv);
  await wait(300);
  check("PC-prepared cover shown", [...w.document.querySelectorAll(".cf-item img")].some(i => /^blob:/.test(i.src)));
  const channels = [...w.document.querySelectorAll(".tile.channel")];
  check("all-consoles grid still built", channels.length >= 18, channels.length);

  // ---- favourites ----
  T.lib.sel = T.lib.items.findIndex(i => i.file.name === "mslug.zip");
  key(90003);
  check("Share marks favourite", T.metaMem.arcade.files["mslug.zip"].fav === true && w.document.querySelector(".cf-item.center.fav"));
  await wait(50);
  check("favourite saved on USB", JSON.parse(getNode("removable_sda1/retroarchplus/library/arcade.json").toString()).files["mslug.zip"].fav === true);
  $("tb-fav").click();
  check("favourites filter", T.lib.favOnly && T.lib.items.length === 1 && T.lib.items[0].file.name === "mslug.zip", T.lib.items.map(i => i.file.name));
  $("tb-fav").click();
  check("filter off shows all", !T.lib.favOnly && T.lib.items.length === 2);

  // ---- change cover ----
  $("lib-cover").click();
  check("cover choice lists box/title/snap", [...$("pick-list").querySelectorAll(".item")].length === 4, $("pick-list").textContent);
  key(10009);
  check("BACK from cover choice -> library", active() === "screen-library", active());

  // ---- setup on BACK ----
  T.lib.focus = "flow";
  key(10009);
  check("BACK on the cover flow opens setup", active() === "screen-pick" && $("pick-title").textContent === "Configurações");
  check("setup focuses first option (not the hidden search box)", w.document.querySelector(".focused") && w.document.querySelector(".focused").classList.contains("item"));
  key(10009);
  check("BACK from setup -> library", active() === "screen-library", active());

  // ---- tab: Master System (saved folder was System Volume Information -> found roms/sms again) ----
  T.lib.focus = "flow";
  T.cfg(T.CONSOLES.find(c => c.id === "sms"), { folder: "removable_sda1/System Volume Information" });
  w.document.querySelector('#sys-tabs .tab[data-id="sms"]').click();
  await until(() => T.lib.c && T.lib.c.id === "sms" && !loadingOn());
  check("wrong saved folder is replaced by roms/sms", T.cfg(T.CONSOLES.find(c => c.id === "sms")).folder === "removable_sda1/roms/sms", T.cfg(T.CONSOLES.find(c => c.id === "sms")));
  check("library opened via auto folder", active() === "screen-library" && T.lib.folder === "removable_sda1/roms/sms", T.lib.folder);
  check("only ROM files listed", T.lib.items.length === 4, T.lib.items.map(i => i.file.name));
  check("cover flow rendered", w.document.querySelectorAll(".cf-item").length === 4);

  // navigation
  const sel0 = T.lib.sel; key(39); check("RIGHT moves cover flow", T.lib.sel === sel0 + 1); key(37);
  key(427); check("CH+ jumps (clamped to end)", T.lib.sel === 3); key(428); check("CH- jumps back", T.lib.sel === 0);

  // ---- update covers (BLUE) ----
  key(406);
  await until(() => !loadingOn(), 15000);
  await wait(2700);
  const meta = T.metaMem.sms.files;
  const by = n => meta[n] || {};
  check("exact name identified", by("Kenseiden (USA, Europe).sms").t === "Kenseiden (USA, Europe, Brazil) (En)" || by("Kenseiden (USA, Europe).sms").t === "Kenseiden (Japan)", by("Kenseiden (USA, Europe).sms"));
  check("zip identified by CRC", by("kenseidn.zip").t === "Kenseiden (USA, Europe, Brazil) (En)" && by("kenseidn.zip").st === "ok", by("kenseidn.zip"));
  check("typo -> suggestion (not auto)", ["suggest", "ok"].includes(by("golden axe warior.sms").st) && /Golden Axe Warrior/.test(by("golden axe warior.sms").sg || by("golden axe warior.sms").t), by("golden axe warior.sms"));
  check("unknown stays unknown", ["unknown", "suggest"].includes(by("qwzx.sms").st), by("qwzx.sms"));
  const covers = getNode("removable_sda1/retroarchplus/covers/sms") || {};
  check("covers saved on USB", Object.keys(covers).length >= 2, Object.keys(covers));
  check("library meta saved on USB", !!getNode("removable_sda1/retroarchplus/library/sms.json"));
  check("DAT cache saved on USB", !!getNode("removable_sda1/retroarchplus/db/Sega - Master System - Mark III.json"));

  // ---- search (YELLOW) ----
  key(405);
  check("search screen", active() === "screen-pick");
  const inp = $("pick-input"); inp.value = "golden"; inp.dispatchEvent(new w.Event("input"));
  const res = [...$("pick-list").querySelectorAll(".item")];
  check("search filters", res.length === 1, res.map(r => r.textContent));
  res[0].click();
  check("back to library on the found game", active() === "screen-library" && /golden/i.test(T.lib.items[T.lib.sel].file.name));

  // ---- identify + rename (GREEN) ----
  key(404);
  await until(() => active() === "screen-pick" && !loadingOn());
  const first = $("pick-list").querySelector(".item");
  check("identify offers suggestion/candidates", first && /Golden Axe Warrior/.test(first.textContent) && /Manter|sugest/.test(first.textContent), first && first.textContent);
  first.click();
  await until(() => $("pick-title").textContent === "Jogo identificado" && !loadingOn());
  const ren = [...$("pick-list").querySelectorAll(".item")].find(b => /Renomear/.test(b.textContent));
  check("rename offered", !!ren, ren && ren.textContent);
  ren.click();
  await until(() => active() === "screen-library" && !loadingOn());
  const names = Object.keys(getNode("removable_sda1/roms/sms"));
  check("file renamed on USB", names.some(n => /^Golden Axe Warrior.*\.sms$/.test(n)) && !names.includes("golden axe warior.sms"), names);
  check("selection follows renamed game", /^Golden Axe Warrior/.test(T.lib.items[T.lib.sel].file.name));

  // ---- play (ENTER) ----
  key(13);
  check("ENTER plays with Gearsystem", played && played.core === "gearsystem" && played.folder === "removable_sda1/roms/sms", played);

  // ---- emulator choice ----
  key(40); // to button bar
  $("lib-core").click();
  const opts = [...$("pick-list").querySelectorAll(".item")];
  opts[1].click();
  check("emulator switched to Genesis Plus GX", /Genesis Plus GX/.test($("lib-core").textContent), $("lib-core").textContent);

  // ---- back to the Arcade by its tab ----
  T.lib.focus = "flow";
  w.document.querySelector('#sys-tabs .tab[data-id="arcade"]').click();
  await until(() => T.lib.c.id === "arcade" && !loadingOn());
  check("tab switches console", T.lib.c.id === "arcade");
  key(406);
  await until(() => !loadingOn(), 15000); await wait(2700);
  const am = T.metaMem.arcade.files;
  check("arcade identified by short name", am["mslug.zip"] && am["mslug.zip"].t === "Metal Slug - Super Vehicle-001", am["mslug.zip"]);
  T.lib.sel = T.lib.items.findIndex(i => i.file.name === "mslug.zip");
  key(404);
  await until(() => active() === "screen-pick" && !loadingOn());
  $("pick-list").querySelector(".item").click();
  await until(() => $("pick-title").textContent === "Jogo identificado" && !loadingOn());
  check("arcade keeps current title first", T.metaMem.arcade.files["mslug.zip"].t === "Metal Slug - Super Vehicle-001", T.metaMem.arcade.files["mslug.zip"].t);
  check("arcade rename blocked", ![...$("pick-list").querySelectorAll(".item")].some(b => /Renomear/.test(b.textContent)));
  [...$("pick-list").querySelectorAll(".item")].pop().click();
  check("back to arcade library", active() === "screen-library");
  check("history clean: library is the root", (() => { key(10009); const ok = $("pick-title").textContent === "Configurações"; key(10009); return ok && active() === "screen-library"; })());

  // ---- cover write failure: cover must still show, with a warning ----
  w.document.querySelector('#sys-tabs .tab[data-id="sms"]').click();
  await until(() => T.lib.c.id === "sms" && !loadingOn());
  const smsMeta = T.metaMem.sms.files;
  Object.keys(smsMeta).forEach(k => { delete smsMeta[k].cv; delete smsMeta[k].cu; });
  T.lib.items.forEach(i => { delete i.meta.cv; delete i.meta.cu; });
  T.lib.urls = {};
  // legacy path also fails here: the mock has no createFile/openStream
  const origOpen = tizen.filesystem.openFile;
  try {
  tizen.filesystem.openFile = function (p, mode) {
    if (mode !== "r" && /covers\//.test(p)) throw new Error("InvalidValuesError: simulated");
    return origOpen.apply(this, arguments);
  };
  key(406);
  await until(() => /não gravadas/.test($("loading").textContent), 15000);
  check("write failure message shown", /não gravadas no pendrive/.test($("loading").textContent), $("loading").textContent);
  check("write failure message has error", /openFile: .*simulated/.test($("loading").textContent), $("loading").textContent);
  await until(() => !loadingOn(), 15000);
  const withCu = Object.keys(smsMeta).filter(k => smsMeta[k].cu);
  check("meta keeps remote cover url (cu)", withCu.length >= 1 && !smsMeta[withCu[0]].cv, withCu);
  const imgs = [...w.document.querySelectorAll(".cf-item img")].map(i => i.src);
  check("cover shown without reopening", imgs.some(s => /^blob:/.test(s)), imgs);
  } finally { tizen.filesystem.openFile = origOpen; }

  // ---- all consoles grid -> channel with no folder -> folder picker ----
  $("tb-all").click();
  check("grid button opens all consoles", active() === "screen-home", active());
  [...w.document.querySelectorAll(".tile.channel")].find(c => c.textContent.includes("Mega Drive")).click();
  await until(() => active() === "screen-library" && T.lib.c.id === "md" && !loadingOn());
  check("no folder -> message with the expected folder", /roms\/md/.test($("cf-track").textContent) && !T.lib.folder, $("cf-track").textContent);
  $("lib-folder").click();
  await until(() => active() === "screen-pick");
  const pickNames = [...$("pick-list").querySelectorAll(".item")].map(i => i.textContent);
  check("folder picker hides system folders", !pickNames.some(t => /System Volume|RECYCLE/.test(t)) && pickNames.some(t => /roms/.test(t)), pickNames);
  key(10009);
  check("BACK from picker -> library", active() === "screen-library", active());

  check("no error box", !$("errors").textContent, $("errors").textContent);
  console.log("downloads:", [...new Set(net.map(u => u.replace(/^.*githubusercontent.com\//, "")))].slice(0, 12));
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error("TEST CRASH", e); process.exit(2); });
