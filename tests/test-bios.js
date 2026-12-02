// Offline test of the [plus] USB loading logic: mock Tizen filesystem,
// run app.js inside jsdom, intercept the ROM set handed to startCore.
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const APP = require("path").join(__dirname, "..", "app");
let appJs = fs.readFileSync(path.join(APP, "app.js"), "utf8");
// intercept: the ROM set that would be written into RetroArch's filesystem
// \r?\n: no Windows o git pode trazer app.js com CRLF
appJs = appJs.replace(
  /pendingRom = \{ main: name, files: files \};(\r?\n\s*)startCore\(selectedCore\);/,
  "pendingRom = { main: name, files: files };$1window.__captured = pendingRom; window.__core = selectedCore;"
);
if (!appJs.includes("window.__core = selectedCore")) throw new Error("ponto de interceptação não encontrado em app.js");
const html = fs.readFileSync(path.join(APP, "index.html"), "utf8")
  .replace(/<script src="[^"]+"><\/script>/g, "");

// fake USB drive
const tree = {
  "removable_sda1": {
    "BIOS": { "neogeo.zip": 1200, "scph1001.bin": 512, "fbneo": { "hiscore.dat": 10 } },
    "roms": {
      "psx": { "Game.cue": 'FILE "Game (Track 1).bin" BINARY\n  TRACK 01 MODE2/2352\nFILE "Game (Track 2).bin" BINARY\n', "Game (Track 1).bin": 3000, "Game (Track 2).bin": 2000, "Other.bin": 5 },
      "multi": { "Disc.m3u": "D1.cue\nD2.cue\n", "D1.cue": 'FILE "d1.bin" BINARY', "D2.cue": 'FILE "d2.bin" BINARY', "d1.bin": 7, "d2.bin": 8 },
      "neogeo": { "mslug.zip": 900 },
      "big": { "Big.cue": 'FILE "Big.bin" BINARY\n  TRACK 01 MODE2/2352\n', "Big.bin": 20 * 1024 * 1024 }
    }
  }
};
function node(p) { return p.split("/").reduce((n, k) => (n && typeof n === "object") ? n[k] : undefined, tree); }
function fileObj(p, name, v) {
  const isDir = typeof v === "object";
  const bytes = typeof v === "string" ? Buffer.from(v) : Buffer.alloc(isDir ? 0 : v, 1);
  return {
    name, fullPath: p + "/" + name, isDirectory: isDir, fileSize: bytes.length,
    listFiles(ok) { ok(Object.keys(v).map(k => fileObj(p + "/" + name, k, v[k]))); },
  };
}
const tizen = {
  filesystem: {
    listStorages(ok) { ok([{ type: "EXTERNAL", state: "MOUNTED", label: "removable_sda1" }]); },
    resolve(p, ok, err) {
      const v = node(p);
      if (!v || typeof v !== "object") return err(new Error("nf"));
      const parts = p.split("/");
      ok(fileObj(parts.slice(0, -1).join("/"), parts[parts.length - 1], v));
    },
    openFile(p) {
      const v = node(p);
      const data = typeof v === "string" ? new Uint8Array(Buffer.from(v)) : new Uint8Array(v);
      return { readData: () => data, close() {} };
    },
  },
};

const dom = new JSDOM(html, { runScripts: "outside-only", url: "file:///app/index.html" });
const w = dom.window;
w.tizen = tizen;
w.alert = () => {}; w.HTMLElement.prototype.scrollIntoView = function(){};
w.requestAnimationFrame = () => {};
w.TextDecoder = TextDecoder;
w.eval(fs.readFileSync(path.join(APP, "cores.js"), "utf8"));
w.eval(fs.readFileSync(path.join(APP, "usbfs.js"), "utf8"));
w.eval("window.qrcode = function(){return {addData(){},make(){},createSvgTag(){return ''}}};");
w.eval("window.BrowserFS = {}; window.__raEarlyErrors=[]; window.raShowError=function(m){document.getElementById('errors').textContent+=m+'\\n';};");
w.eval(appJs);

function clickTile(label) {
  const t = [...w.document.querySelectorAll(".tile")].find(b => b.textContent.includes(label));
  t.click();
}
function clickItem(text) {
  const it = [...w.document.querySelectorAll("#source-list .item, #browser-list .item")].find(b => b.textContent.includes(text));
  if (!it) throw new Error("item not found: " + text + " in " + [...w.document.querySelectorAll(".item")].map(b => b.textContent).join(" | "));
  it.click();
}
const wait = ms => new Promise(r => setTimeout(r, ms));
function summary() {
  const c = w.__captured; w.__captured = null;
  return { core: w.__core.id, main: c.main, files: c.files.map(f => `${f.name} (${f.usb ? "USB " + f.usb.size : f.data.length}B) -> ${(f.dirs || ["ROM_DIR"]).map(d => d.replace("/home/web_user/retroarch", "")).join(", ")}`) };
}

(async () => {
  // PS1 cue + 2 bins
  clickTile("PlayStation"); clickItem("Load ROM from USB drive"); await wait(50);
  clickItem("roms"); await wait(50); clickItem("psx"); await wait(50); clickItem("Game.cue"); await wait(400);
  console.log(JSON.stringify(summary(), null, 1));
  // m3u -> cue -> bin
  w.document.querySelector("#screen-home") && clickTile("PlayStation"); clickItem("Load ROM from USB drive"); await wait(50);
  clickItem("roms"); await wait(50); clickItem("multi"); await wait(50); clickItem("Disc.m3u"); await wait(400);
  console.log(JSON.stringify(summary(), null, 1));
  // Neo Geo
  clickTile("Arcade (Neo Geo)"); clickItem("Load ROM from USB drive"); await wait(50);
  clickItem("roms"); await wait(50); clickItem("neogeo"); await wait(50); clickItem("mslug.zip"); await wait(400);
  console.log(JSON.stringify(summary(), null, 1));
  // CD grande: a faixa de 20 MB é lida do pendrive sob demanda, não copiada para a memória
  clickTile("PlayStation"); clickItem("Load ROM from USB drive"); await wait(50);
  clickItem("roms"); await wait(50); clickItem("big"); await wait(50); clickItem("Big.cue"); await wait(400);
  const big = w.__captured; w.__captured = null;
  const bin = big.files.find(f => f.name === "Big.bin");
  console.log("big:", JSON.stringify(big.files.map(f => [f.name, f.usb || (f.data && f.data.length)])));
  if (!bin || !bin.usb || bin.usb.size !== 20 * 1024 * 1024 || bin.usb.path !== "removable_sda1/roms/big/Big.bin" || bin.data)
    throw new Error("Big.bin should be streamed from USB");
  if (big.files.find(f => f.name === "Big.cue").usb) throw new Error("the .cue should be read normally");
  console.log("PASS big CD streamed from USB");
  const errs = w.document.getElementById("errors").textContent;
  console.log("errors box:", JSON.stringify(errs));
  if (errs.trim()) process.exit(1);
})().catch(e => { console.error("TEST FAILED", e); process.exit(1); });
