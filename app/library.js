/*
 * Tizen Retro Loader (RetroArch Plus) — game library for Samsung Tizen TVs.
 *
 *  - Console "channels" on the home screen (CRT-style tiles, console icons
 *    from libretro/retroarch-assets).
 *  - Cover-flow library per console, reading the ROM folder on the USB drive.
 *  - "Update covers": identifies each ROM (arcade short name, CRC32 against
 *    the libretro-database DATs, exact or fuzzy file-name match) and downloads
 *    its box art from libretro-thumbnails, caching it on the USB drive.
 *  - Manual identification with search, suggested name, optional rename.
 *
 * Inspired by USB Loader GX (cover flow + automatic cover download).
 * Covers, icons and databases are fetched at runtime and never bundled.
 *
 * Loaded before app.js; app.js exposes window.RAPlus and calls RAPlusUI.init().
 */
(function () {
   "use strict";

   var RAW = "https://raw.githubusercontent.com/";
   var DB_BASE = RAW + "libretro/libretro-database/master/metadat/";
   var THUMB_BASE = RAW + "libretro-thumbnails/";
   var ICON_BASE = RAW + "libretro/retroarch-assets/master/xmb/systematic/png/";
   var DATA_DIR = "retroarchplus";
   var CRC_MAX_BYTES = 32 * 1024 * 1024;
   var DISC_EXT = ["cue", "chd", "pbp", "m3u", "iso", "img", "ccd", "toc", "mdf", "gdi"];

   /* sys: libretro system name (DAT file, thumbnails repo, icon)
      bySubExt: other system for some extensions (e.g. .gbc)
      dat: folder of the DAT in libretro-database/metadat */
   var CONSOLES = [
      { id: "nes", name: "Nintendo", short: "NES", sys: "Nintendo - Nintendo Entertainment System", dat: "no-intro",
         cores: ["fceumm", "nestopia"], ext: ["nes", "fds", "unf", "unif"], folders: ["nes", "famicom", "nintendo", "nintendo nes"] },
      { id: "snes", name: "Super Nintendo", short: "SNES", sys: "Nintendo - Super Nintendo Entertainment System", dat: "no-intro",
         cores: ["snes9x2005", "snes9x2010", "snes9x"], ext: ["smc", "sfc", "swc", "fig", "bs"], folders: ["snes", "super nintendo", "supernintendo", "sfc", "super famicom"] },
      { id: "n64", name: "Nintendo 64", short: "N64", sys: "Nintendo - Nintendo 64", dat: "no-intro",
         cores: ["mupen64plus_next"], ext: ["n64", "v64", "z64"], folders: ["n64", "nintendo 64", "nintendo64"] },
      { id: "gb", name: "Game Boy / Color", short: "GB", sys: "Nintendo - Game Boy", dat: "no-intro",
         bySubExt: { gbc: "Nintendo - Game Boy Color" },
         cores: ["gambatte", "mgba"], ext: ["gb", "gbc", "dmg"], folders: ["gb", "gbc", "game boy", "gameboy", "game boy color"] },
      { id: "gba", name: "Game Boy Advance", short: "GBA", sys: "Nintendo - Game Boy Advance", dat: "no-intro",
         cores: ["mgba", "vba_next"], ext: ["gba"], folders: ["gba", "game boy advance", "gameboy advance"] },
      { id: "vb", name: "Virtual Boy", short: "VB", sys: "Nintendo - Virtual Boy", dat: "no-intro",
         cores: ["mednafen_vb"], ext: ["vb", "vboy"], folders: ["vb", "virtual boy", "virtualboy"] },
      { id: "sms", name: "Master System", short: "SMS", sys: "Sega - Master System - Mark III", dat: "no-intro",
         bySubExt: { sg: "Sega - SG-1000" },
         cores: ["gearsystem", "genesis_plus_gx"], ext: ["sms", "sg"], folders: ["sms", "master system", "mastersystem", "sega master system"] },
      { id: "gg", name: "Game Gear", short: "GG", sys: "Sega - Game Gear", dat: "no-intro",
         cores: ["gearsystem", "genesis_plus_gx"], ext: ["gg"], folders: ["gg", "game gear", "gamegear"] },
      { id: "md", name: "Mega Drive", short: "MD", sys: "Sega - Mega Drive - Genesis", dat: "no-intro",
         cores: ["genesis_plus_gx", "picodrive"], ext: ["md", "gen", "smd", "bin", "68k"], folders: ["md", "megadrive", "mega drive", "genesis", "sega genesis"] },
      { id: "32x", name: "Sega 32X", short: "32X", sys: "Sega - 32X", dat: "no-intro",
         cores: ["picodrive"], ext: ["32x"], folders: ["32x", "sega 32x"] },
      { id: "segacd", name: "Sega CD", short: "SCD", sys: "Sega - Mega-CD - Sega CD", dat: "redump",
         cores: ["genesis_plus_gx", "picodrive"], ext: ["cue", "chd", "m3u", "iso"], disc: true, folders: ["segacd", "sega cd", "megacd", "mega cd"] },
      { id: "psx", name: "PlayStation", short: "PS1", sys: "Sony - PlayStation", dat: "redump",
         cores: ["pcsx_rearmed"], ext: ["cue", "chd", "pbp", "m3u", "iso", "img"], disc: true, folders: ["psx", "ps1", "playstation", "playstation 1"] },
      { id: "pce", name: "PC Engine", short: "PCE", sys: "NEC - PC Engine - TurboGrafx 16", dat: "no-intro",
         cores: ["mednafen_pce_fast"], ext: ["pce"], folders: ["pce", "pc engine", "pcengine", "turbografx", "tg16"] },
      { id: "arcade", name: "Arcade", short: "ARC", sys: "FBNeo - Arcade Games", dat: "fbneo-split", arcade: true,
         cores: ["fbneo", "mame2003_plus", "fbalpha2012_cps1", "fbalpha2012_cps2", "fbalpha2012_neogeo"],
         ext: ["zip", "7z"], folders: ["arcade", "fbneo", "mame", "mame2003", "fba", "cps1", "cps2"] },
      { id: "neogeo", name: "Neo Geo", short: "NEO", sys: "FBNeo - Arcade Games", icon: "SNK - Neo Geo", dat: "fbneo-split", arcade: true,
         cores: ["fbalpha2012_neogeo", "fbneo"], ext: ["zip"], folders: ["neogeo", "neo geo", "neo-geo"] },
      { id: "a2600", name: "Atari 2600", short: "2600", sys: "Atari - 2600", dat: "no-intro",
         cores: ["stella2014"], ext: ["a26", "bin"], folders: ["atari 2600", "atari2600", "2600", "atari"] },
      { id: "lynx", name: "Atari Lynx", short: "LYNX", sys: "Atari - Lynx", dat: "no-intro",
         cores: ["handy"], ext: ["lnx", "o"], folders: ["lynx", "atari lynx"] },
      { id: "ngp", name: "Neo Geo Pocket", short: "NGP", sys: "SNK - Neo Geo Pocket", dat: "no-intro",
         bySubExt: { ngc: "SNK - Neo Geo Pocket Color", ngpc: "SNK - Neo Geo Pocket Color", npc: "SNK - Neo Geo Pocket Color" },
         cores: ["mednafen_ngp"], ext: ["ngp", "ngc", "ngpc", "npc"], folders: ["ngp", "ngpc", "neo geo pocket"] },
      { id: "ws", name: "WonderSwan", short: "WS", sys: "Bandai - WonderSwan", dat: "no-intro",
         bySubExt: { wsc: "Bandai - WonderSwan Color" },
         cores: ["mednafen_wswan"], ext: ["ws", "wsc", "pc2"], folders: ["ws", "wsc", "wonderswan"] },
      { id: "doom", name: "Doom", short: "DOOM", sys: null, icon: "DOOM",
         cores: ["prboom"], ext: ["wad", "iwad", "pwad"], folders: ["doom", "wad", "wads"] }
   ];

   CONSOLES.forEach(function (c) { if (c.folders.indexOf(c.id) < 0) c.folders.push(c.id); });

   /* CPS-1 games run faster on FB Alpha 2012 CPS-1 than on FinalBurn Neo (TV test, 0.4.1):
      short names from that core's gamelist.txt (excluded / not working left out) */
   var CPS1 = {};
   "1941 1941j 1941r1 1941u 3wonders 3wondersh 3wondersu area88 area88r captcomm captcommb captcommb2 captcommj captcommjr1 captcommr1 captcommu cawing cawingb2 cawingbl cawingj cawingr1 cawingu chikij cps1demo cps1frog cworld2j daimakai daimakaib daimakair dino dinoeh dinoh dinohunt dinoj dinopic dinopic2 dinot dinotpic dinou dynwar dynwara dynwarj dynwarjr fcrash ffight ffighta ffightj ffightj1 ffightj2 ffightjh ffightu ffightu1 ffightua ffightub forgottn forgottnu forgottnu1 forgottnua ganbare ghouls ghoulsu knights knightsb knightsb2 knightsb3 knightsb4 knightsh knightsh2 knightsj knightsja knightsu kod kodb kodda kodh kodj kodja kodr1 kodu lostwrld lostwrldo mbomberj mbombrd mbombrdj megaman megamana mercs mercsj mercsu mercsur1 msword mswordj mswordr1 mswordu mtwins nemo nemoj pang3 pang3b pang3b2 pang3b3 pang3j pang3r1 pnickj punipic punipic2 punipic3 punisher punisherbz punisherh punisherj punisheru qad qadjr qtono2j rockmanj sf2 sf2acc sf2acca sf2accp2 sf2amf sf2amf2 sf2amf3 sf2amf4 sf2amf5 sf2amf6 sf2ce sf2ceea sf2ceeab2 sf2ceeabl sf2ceja sf2cejab2 sf2cejabl sf2cejb sf2cejc sf2ceua sf2ceuab2 sf2ceuab3 sf2ceuab4 sf2ceuabl sf2ceub sf2ceuc sf2dkot2 sf2dongb sf2eb sf2ebbl sf2ee sf2hf sf2hfj sf2hfjb sf2hfjb2 sf2hfu sf2j sf2ja sf2jc sf2koryu sf2koryu2 sf2koryu3 sf2mdt sf2mdta sf2mega sf2mega2 sf2qp1 sf2rb sf2rb2 sf2rb3 sf2rb4 sf2rb5 sf2red sf2red2 sf2stt sf2thndr sf2tlona sf2tlonb sf2tlonc sf2ua sf2ub sf2uc sf2ud sf2ue sf2uf sf2ug sf2ui sf2uk sf2v004 sf2v0042 sf2v0043 sf2yyc sf2yyc2 sfzch sgyxz slammast slammastu strider striderj striderjr striderua unsquad varth varthj varthr1 varthu willow willowj willowo wof wof3js wof3jsa wof3sj wof3sja wofa wofah wofaha wofahb wofb wofch wofh wofha wofhfh wofj wofjh wofr1 wofsj wofsja wofsjb wofu wonder3".split(" ").forEach(function (n) { CPS1[n] = 1; });

   /* folders the TV / Windows create on a USB drive: never games */
   function sysDir(name) {
      var n = lower(name);
      return n.charAt(0) === "." || n.charAt(0) === "$" || n === "system volume information" || n === "lost.dir" || /^found\.\d+$/.test(n);
   }


   var R = null;                 /* window.RAPlus, set in init() */

   /* line icons (24x24), drawn with currentColor */
   var ICO = {
      play: '<path d="M7 4l13 8-13 8z" fill="currentColor" stroke="none"/>',
      star: '<path d="M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z"/>',
      image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-9 8"/>',
      refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
      edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>',
      pad: '<path d="M7 8h10a4 4 0 0 1 4 4l.7 4.2a2 2 0 0 1-3.6 1.5L16 15H8l-2.1 2.7a2 2 0 0 1-3.6-1.5L3 12a4 4 0 0 1 4-4z"/><path d="M8 10v4M6 12h4"/><circle cx="16" cy="11" r=".6"/><circle cx="17.5" cy="13" r=".6"/>',
      folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
      search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>',
      grid: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
      gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
      power: '<path d="M12 3v9"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>'
   };
   function icon(name) {
      return '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICO[name] + "</svg>";
   }
   var $ = function (id) { return document.getElementById(id); };
   var hasTizen = typeof tizen !== "undefined";

   /* ------------------------------------------------------------------ */
   /* Small helpers                                                        */
   /* ------------------------------------------------------------------ */

   function lower(s) { return String(s).toLowerCase(); }
   function extOf(name) { var i = name.lastIndexOf("."); return i < 0 ? "" : lower(name.slice(i + 1)); }
   function baseOf(name) { var i = name.lastIndexOf("."); return i < 0 ? name : name.slice(0, i); }
   function coreById(id) { return R.cores.filter(function (c) { return c.id === id; })[0]; }
   function repoOf(sys) { return sys.replace(/ /g, "_"); }
   function thumbName(title) { return title.replace(/[&*\/:`<>?\\|"]/g, "_"); }
   function safeFile(s) { return s.replace(/[\\\/:*?"<>|]/g, "_").trim(); }

   var memStore = {};
   function store(key, val) {
      if (val === undefined) {
         try {
            var v = localStorage.getItem("rap_" + key);
            if (v !== null) return JSON.parse(v);
         } catch (e) { /* no localStorage */ }
         return key in memStore ? JSON.parse(memStore[key]) : null;
      }
      memStore[key] = JSON.stringify(val);
      try { localStorage.setItem("rap_" + key, memStore[key]); } catch (e) { /* memory only */ }
      return val;
   }

   function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

   /* tiny UI sounds (WebAudio, generated - no assets) */
   var audioCtx = null;
   function blip(freq, dur) {
      if (store("sound") === false) return;
      try {
         audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
         var o = audioCtx.createOscillator(), g = audioCtx.createGain();
         o.type = "sine";
         o.frequency.value = freq;
         g.gain.setValueAtTime(0.06, audioCtx.currentTime);
         g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + (dur || 0.06));
         o.connect(g); g.connect(audioCtx.destination);
         o.start(); o.stop(audioCtx.currentTime + (dur || 0.06));
      } catch (e) { /* no audio */ }
   }
   function tick() { blip(1320, 0.03); }
   function chime() { blip(880, 0.12); setTimeout(function () { blip(1320, 0.12); }, 70); }

   /* ------------------------------------------------------------------ */
   /* CRC32 and zip directory                                              */
   /* ------------------------------------------------------------------ */

   var CRC_TABLE = (function () {
      var t = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
         var c = n;
         for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
         t[n] = c >>> 0;
      }
      return t;
   })();

   function crc32(u8) {
      var c = 0xFFFFFFFF;
      for (var i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
      return hex8((c ^ 0xFFFFFFFF) >>> 0);
   }
   function hex8(n) { return ("00000000" + n.toString(16).toUpperCase()).slice(-8); }

   /* Largest file inside a zip, from the central directory (no inflating):
      { name, crc } or null. */
   function zipMain(u8) {
      var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      var end = -1;
      for (var i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
         if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
      }
      if (end < 0) return null;
      var count = dv.getUint16(end + 10, true);
      var p = dv.getUint32(end + 16, true);
      var best = null;
      for (var n = 0; n < count && p + 46 <= u8.length; n++) {
         if (dv.getUint32(p, true) !== 0x02014b50) break;
         var crc = dv.getUint32(p + 16, true);
         var size = dv.getUint32(p + 24, true);
         var nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
         var name = "";
         for (var j = 0; j < nl; j++) name += String.fromCharCode(u8[p + 46 + j]);
         if (name.slice(-1) !== "/" && (!best || size > best.size)) best = { name: name, crc: hex8(crc), size: size };
         p += 46 + nl + xl + cl;
      }
      return best;
   }

   /* ------------------------------------------------------------------ */
   /* USB storage (Tizen filesystem API)                                   */
   /* ------------------------------------------------------------------ */

   var usbRootCache = null;

   function usbRoot() {
      if (usbRootCache) return Promise.resolve(usbRootCache);
      return new Promise(function (resolve) {
         if (!hasTizen || !tizen.filesystem) { resolve(null); return; }
         tizen.filesystem.listStorages(function (st) {
            var usb = st.filter(function (s) { return s.type === "EXTERNAL" && s.state === "MOUNTED"; });
            usbRootCache = usb.length ? usb[0].label : null;
            resolve(usbRootCache);
         }, function () { resolve(null); });
      });
   }

   function resolveDir(path, mode) {
      return new Promise(function (resolve, reject) {
         tizen.filesystem.resolve(path, resolve, reject, mode || "r");
      });
   }

   function ensureDir(path) {
      return new Promise(function (resolve) {
         /* Tizen 5+: createDirectory(path, makeParents, ok, err) */
         if (tizen.filesystem.createDirectory) {
            try {
               tizen.filesystem.createDirectory(path, true, function () { resolve(true); }, function () { resolve(false); });
               return;
            } catch (e) { /* fall through */ }
         }
         /* legacy: create level by level */
         var parts = path.split("/");
         var i = 1;
         (function step() {
            if (i >= parts.length) { resolve(true); return; }
            var parent = parts.slice(0, i).join("/");
            var name = parts[i];
            resolveDir(parent, "rw").then(function (dir) {
               try { dir.createDirectory(name); } catch (e) { /* exists */ }
               i++; step();
            }, function () { resolve(false); });
         })();
      });
   }

   function errMsg(e) {
      if (!e) return "erro";
      var n = e.name || "", m = e.message || "";
      return (n && m ? n + ": " + m : n || m || String(e));
   }

   function writeUsb(path, data) {
      var dirPath = path.slice(0, path.lastIndexOf("/"));
      var name = path.slice(path.lastIndexOf("/") + 1);
      var isText = typeof data === "string";
      var errs = [];
      return ensureDir(dirPath).then(function () {
         return new Promise(function (resolve, reject) {
            function fail(label, e) {
               errs.push(label + ": " + errMsg(e));
               reject(new Error(errs.join("; ")));
            }
            try {
               if (tizen.filesystem.openFile) {
                  var h = tizen.filesystem.openFile(path, "w");
                  if (isText) h.writeString(data); else h.writeData(data);
                  h.close();
                  resolve(true);
                  return;
               }
            } catch (e) { errs.push("openFile: " + errMsg(e)); R.log("openFile(w) failed, legacy write", e); }
            var rp;
            try { rp = resolveDir(dirPath, "rw"); } catch (e) { fail("resolveDir", e); return; }
            rp.then(function (dir) {
               var f;
               try { f = dir.createFile(name); } catch (e) {
                  try { f = dir.resolve(name); } catch (e2) { fail("createFile/resolve", e2); return; }
               }
               try {
                  f.openStream("w", function (s) {
                     try {
                        if (isText) s.write(data); else s.writeBytes(Array.prototype.slice.call(data));
                        s.close();
                        resolve(true);
                     } catch (e) { fail("openStream", e); }
                  }, function (e) { fail("openStream", e); }, "UTF-8");
               } catch (e) { fail("openStream", e); }
            }, function (e) { fail("resolveDir", e); });
         });
      });
   }

   function readUsbText(path) {
      return new Promise(function (resolve) {
         try {
            if (tizen.filesystem.openFile) {
               var h = tizen.filesystem.openFile(path, "r");
               var t = h.readString();
               h.close();
               resolve(t);
               return;
            }
         } catch (e) { /* missing or legacy */ }
         tizen.filesystem.resolve(path, function (f) {
            f.readAsText(function (t) { resolve(t); }, function () { resolve(null); }, "UTF-8");
         }, function () { resolve(null); }, "r");
      });
   }

   function readUsbData(path) {
      return new Promise(function (resolve) {
         try {
            if (tizen.filesystem.openFile) {
               var h = tizen.filesystem.openFile(path, "r");
               var d = h.readData();
               h.close();
               resolve(d);
               return;
            }
         } catch (e) { /* missing or legacy */ }
         tizen.filesystem.resolve(path, function (f) {
            R.readUsbBytes(f).then(resolve, function () { resolve(null); });
         }, function () { resolve(null); }, "r");
      });
   }

   function moveUsb(from, to) {
      return new Promise(function (resolve, reject) {
         try {
            if (tizen.filesystem.moveFile) {
               tizen.filesystem.moveFile(from, to, false, function () { resolve(true); }, reject);
               return;
            }
         } catch (e) { /* legacy below */ }
         var dirPath = from.slice(0, from.lastIndexOf("/"));
         resolveDir(dirPath, "rw").then(function (dir) {
            dir.moveTo(from, to, false, function () { resolve(true); }, reject);
         }, reject);
      });
   }

   /* ------------------------------------------------------------------ */
   /* Game databases (libretro-database DATs)                              */
   /* ------------------------------------------------------------------ */

   var dbMem = {};   /* sys -> index */

   function datUrl(c, sys) {
      return DB_BASE + c.dat + "/" + encodeURIComponent(sys) + ".dat";
   }

   /* index: { names: [title], crc: {CRC: i}, short: {shortname: i} } */
   function parseDat(text, arcade) {
      var idx = { v: 2, names: [], crc: {}, short: {} };
      var blocks = text.split(/\ngame \(/);
      for (var b = 1; b < blocks.length; b++) {
         var blk = blocks[b];
         var m = /name "([^"]+)"/.exec(blk);
         if (!m) continue;
         var title = m[1];
         var i = idx.names.length;
         idx.names.push(title);
         var re = /rom \( name (?:"([^"]+)"|(\S+)) size \d+ crc ([0-9A-Fa-f]{8})/g;
         var r, first = true;
         while ((r = re.exec(blk))) {
            var rn = r[1] || r[2];
            if (arcade) {
               if (first) idx.short[lower(baseOf(rn))] = i;
            } else if (!(r[3].toUpperCase() in idx.crc)) {
               idx.crc[r[3].toUpperCase()] = i;
            }
            first = false;
         }
      }
      return idx;
   }

   function loadDb(c, sys) {
      if (!sys) return Promise.resolve(null);
      if (dbMem[sys]) return Promise.resolve(dbMem[sys]);
      var cacheName = safeFile(sys) + ".json";
      return usbRoot().then(function (root) {
         var cachePath = root ? root + "/" + DATA_DIR + "/db/" + cacheName : null;
         return (cachePath ? readUsbText(cachePath) : Promise.resolve(null)).then(function (t) {
            if (t) {
               try { var j = JSON.parse(t); if (j.v === 2) return j; } catch (e) { /* re-download */ }
            }
            R.loading("Baixando banco de dados: " + sys + "…", null);
            return R.downloadText(datUrl(c, sys)).then(function (txt) {
               var idx = parseDat(txt, c.arcade);
               if (cachePath) writeUsb(cachePath, JSON.stringify(idx)).catch(function () { /* read-only drive */ });
               return idx;
            });
         });
      }).then(function (idx) {
         prepareFuzzy(idx);
         dbMem[sys] = idx;
         return idx;
      });
   }

   /* ---- name matching ---- */

   function norm(s) {
      return lower(s)
         .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
         .replace(/&/g, " and ")
         .replace(/^the\s+|,\s*the\b/g, " ")
         .replace(/['’]/g, "")
         .replace(/[^a-z0-9]+/g, " ")
         .trim();
   }

   function bigrams(s) {
      var c = s.replace(/ /g, "");
      var out = {};
      for (var i = 0; i < c.length - 1; i++) out[c.substr(i, 2)] = (out[c.substr(i, 2)] || 0) + 1;
      out.__n = Math.max(1, c.length - 1);
      return out;
   }

   function dice(a, b) {
      var hit = 0;
      for (var k in a) if (k !== "__n" && b[k]) hit += Math.min(a[k], b[k]);
      return 2 * hit / (a.__n + b.__n);
   }

   function prepareFuzzy(idx) {
      if (idx._norm) return;
      idx._norm = idx.names.map(norm);
      /* no prototype: game names like "Constructor" must not hit Object.prototype */
      idx._byNorm = Object.create(null);
      idx._byWord = Object.create(null);
      idx._byPre = Object.create(null);
      idx._norm.forEach(function (n, i) {
         (idx._byNorm[n] = idx._byNorm[n] || []).push(i);
         n.split(" ").forEach(function (w) {
            if (w.length < 3) return;
            (idx._byWord[w] = idx._byWord[w] || []).push(i);
            if (w.length >= 4) (idx._byPre[w.slice(0, 4)] = idx._byPre[w.slice(0, 4)] || []).push(i);
         });
      });
   }

   /* prefer the region/tags written in the file name, then USA/Europe/Brazil */
   function regionScore(title, fileName) {
      var s = 0;
      var tags = (fileName.match(/\(([^)]+)\)/g) || []).map(lower);
      tags.forEach(function (t) { if (lower(title).indexOf(t) >= 0) s += 3; });
      var t = lower(title);
      if (t.indexOf("brazil") >= 0) s += 1.5;
      if (t.indexOf("usa") >= 0) s += 1.2;
      if (t.indexOf("europe") >= 0 || t.indexOf("world") >= 0) s += 1;
      if (/\((beta|proto|demo|sample|pirate|unl|hack)/i.test(title)) s -= 4;
      return s;
   }

   function pickBest(idx, list, fileName) {
      var best = null, bestS = -Infinity;
      list.forEach(function (i) {
         var s = regionScore(idx.names[i], fileName);
         if (s > bestS) { bestS = s; best = i; }
      });
      return best;
   }

   /* top N fuzzy candidates: [{ i, score }] */
   function fuzzy(idx, query, n) {
      var q = norm(query);
      if (!q) return [];
      var qb = bigrams(q);
      var cand = {};
      q.split(" ").forEach(function (w) {
         if (w.length < 3) return;
         (idx._byWord[w] || []).forEach(function (i) { cand[i] = 1; });
         /* also words starting the same way (typos, abbreviations) */
         if (w.length >= 4) (idx._byPre[w.slice(0, 4)] || []).forEach(function (i) { cand[i] = 1; });
      });
      var keys = Object.keys(cand);
      if (!keys.length) keys = idx.names.map(function (_, i) { return i; });
      var seenNorm = {};
      return keys.map(function (k) {
         var i = +k;
         return { i: i, score: dice(qb, bigrams(idx._norm[i])) };
      }).sort(function (a, b) { return b.score - a.score; })
        .filter(function (r) {
           var nn = idx._norm[r.i];
           if (seenNorm[nn]) return false;
           seenNorm[nn] = true;
           return true;
        })
        .slice(0, n || 10)
        .map(function (r) {
           /* replace by the best region variant of the same game */
           var same = idx._byNorm[idx._norm[r.i]] || [r.i];
           return { i: pickBest(idx, same, query), score: r.score };
        });
   }

   /* ------------------------------------------------------------------ */
   /* Library state (per console)                                          */
   /* ------------------------------------------------------------------ */

   function cfg(c, val) {
      var cur = store("cfg_" + c.id) || {};
      if (val === undefined) return cur;
      for (var k in val) cur[k] = val[k];
      store("cfg_" + c.id, cur);
      return cur;
   }

   /* meta: { files: { fileName: { t: title, st: "ok"|"suggest"|"unknown", sg: suggestion, cv: coverFile,
                                   ck: cover kind chosen by the user, fav: true } } } */
   var metaMem = {};

   function metaPath(root, c) { return root + "/" + DATA_DIR + "/library/" + c.id + ".json"; }

   function loadMeta(c) {
      if (metaMem[c.id]) return Promise.resolve(metaMem[c.id]);
      var root = null;
      return usbRoot().then(function (r) {
         root = r;
         if (!root) return null;
         return readUsbText(metaPath(root, c));
      }).then(function (t) {
         var m = null;
         try { m = t ? JSON.parse(t) : null; } catch (e) { m = null; }
         m = m || store("meta_" + c.id) || { files: {} };
         /* covers prepared on a PC (tools/preparar-pendrive) are relative to the drive root */
         if (root) for (var k in m.files) {
            var f = m.files[k];
            if (f && f.cv && f.cv.indexOf(DATA_DIR + "/") === 0) f.cv = root + "/" + f.cv;
         }
         metaMem[c.id] = m;
         return m;
      });
   }

   function saveMeta(c) {
      var m = metaMem[c.id];
      if (!m) return Promise.resolve();
      store("meta_" + c.id, m);
      return usbRoot().then(function (root) {
         if (root) return writeUsb(metaPath(root, c), JSON.stringify(m)).catch(function (e) { R.log("meta not saved on USB", e); });
      });
   }

   /* ------------------------------------------------------------------ */
   /* Scanning the ROM folder                                              */
   /* ------------------------------------------------------------------ */

   function scanFolder(c, folder) {
      var files = [];
      return R.listUsb(folder).then(function (list) {
         var subs = [];
         list.forEach(function (f) {
            if (f.name.charAt(0) === "." || (f.isDirectory && sysDir(f.name))) return;
            if (f.isDirectory) {
               if (["bios", "system", DATA_DIR].indexOf(lower(f.name)) < 0) subs.push(f);
               return;
            }
            files.push({ file: f, folder: folder });
         });
         /* one level of sub-folders (e.g. roms/sms/A-F) */
         return subs.reduce(function (p, d) {
            return p.then(function () {
               var path = folder + "/" + d.name;
               return R.listUsb(path).then(function (inner) {
                  inner.forEach(function (f) {
                     if (!f.isDirectory && f.name.charAt(0) !== ".") files.push({ file: f, folder: path });
                  });
               });
            });
         }, Promise.resolve());
      }).then(function () {
         var ok = files.filter(function (x) {
            var e = extOf(x.file.name);
            return c.ext.indexOf(e) >= 0 || (!c.disc && (e === "zip" || e === "7z"));
         });
         if (c.disc) {
            /* hide the tracks / discs referenced by a cue or m3u */
            var hasList = {};
            ok.forEach(function (x) { if (/^(cue|m3u)$/.test(extOf(x.file.name))) hasList[x.folder] = true; });
            ok = ok.filter(function (x) {
               var e = extOf(x.file.name);
               if (e === "img" || e === "bin") return !hasList[x.folder];
               return true;
            });
            var m3uBases = ok.filter(function (x) { return extOf(x.file.name) === "m3u"; })
               .map(function (x) { return norm(baseOf(x.file.name)); });
            if (m3uBases.length) {
               ok = ok.filter(function (x) {
                  if (extOf(x.file.name) !== "cue") return true;
                  var b = norm(baseOf(x.file.name));
                  return !m3uBases.some(function (m) { return b.indexOf(m) === 0; });
               });
            }
         }
         return ok;
      });
   }

   /* first time: look for a folder named like the console in / and /roms */
   function autoFolder(c) {
      return usbRoot().then(function (root) {
         if (!root) return null;
         var tries = [root, root + "/roms", root + "/ROMs", root + "/Roms"];
         var found = null;
         return tries.reduce(function (p, dir) {
            return p.then(function () {
               if (found) return;
               return R.listUsb(dir).then(function (list) {
                  list.forEach(function (f) {
                     if (!found && f.isDirectory && c.folders.indexOf(lower(f.name)) >= 0) found = dir + "/" + f.name;
                  });
               });
            });
         }, Promise.resolve()).then(function () { return found; });
      });
   }

   /* ------------------------------------------------------------------ */
   /* Identification + covers                                              */
   /* ------------------------------------------------------------------ */

   function sysFor(c, name, inner) {
      var e = extOf(inner || name);
      return (c.bySubExt && c.bySubExt[e]) || c.sys;
   }

   /* -> { t, st, sg, sys } */
   function identify(c, item) {
      var name = item.file.name;
      var base = baseOf(name);
      var sys = sysFor(c, name);
      if (!sys) return Promise.resolve({ t: base, st: "ok", sys: null });

      if (c.arcade) {
         return loadDb(c, sys).then(function (idx) {
            var i = idx.short[lower(base)];
            if (i !== undefined) return { t: idx.names[i], st: "ok", sys: sys };
            var f = fuzzy(idx, base, 1)[0];
            return { t: null, st: f && f.score > 0.45 ? "suggest" : "unknown", sg: f ? idx.names[f.i] : null, sys: sys };
         });
      }

      var e = extOf(name);
      var canCrc = DISC_EXT.indexOf(e) < 0 && item.file.fileSize <= CRC_MAX_BYTES;
      var crcP = canCrc ? R.readUsbBytes(item.file).then(function (u8) {
         if (e === "zip") {
            var z = zipMain(u8);
            return z ? { crc: z.crc, inner: z.name } : null;
         }
         if (e === "7z") return null;
         /* headered SNES dumps (512-byte copier header) */
         var data = u8;
         if ((e === "smc" || e === "swc" || e === "fig") && u8.length % 1024 === 512) data = u8.subarray(512);
         return { crc: crc32(data) };
      }, function () { return null; }) : Promise.resolve(null);

      return crcP.then(function (cr) {
         if (cr && cr.inner) sys = sysFor(c, name, cr.inner);
         return loadDb(c, sys).then(function (idx) {
            if (cr && cr.crc && idx.crc[cr.crc] !== undefined) return { t: idx.names[idx.crc[cr.crc]], st: "ok", sys: sys };
            var n = norm(base);
            var exact = idx._byNorm[n];
            if (exact && exact.length) return { t: idx.names[pickBest(idx, exact, base)], st: "ok", sys: sys };
            var f = fuzzy(idx, base, 1)[0];
            if (f && f.score >= 0.9) return { t: idx.names[f.i], st: "ok", sys: sys };
            return { t: null, st: f && f.score > 0.45 ? "suggest" : "unknown", sg: f ? idx.names[f.i] : null, sys: sys };
         });
      });
   }

   function coverUrls(sys, title) {
      var n = encodeURIComponent(thumbName(title));
      var base = THUMB_BASE + repoOf(sys) + "/master/";
      return [base + "Named_Boxarts/" + n + ".png", base + "Named_Titles/" + n + ".png", base + "Named_Snaps/" + n + ".png"];
   }

   function coverPath(root, c, fileName) {
      return root + "/" + DATA_DIR + "/covers/" + c.id + "/" + safeFile(baseOf(fileName)) + ".png";
   }

   /* downloads the first available image and saves it on the USB drive */
   function fetchCover(c, item, sys, title, only) {
      var urls = coverUrls(sys, title);
      if (only) urls = only.map(function (k) { return urls[k]; });
      var i = 0;
      function next() {
         if (i >= urls.length) return Promise.resolve(null);
         var u = urls[i++];
         return R.download(u, null).then(function (buf) {
            return usbRoot().then(function (root) {
               var u8 = new Uint8Array(buf);
               if (!root) return { remote: u };
               var p = coverPath(root, c, item.file.name);
               return writeUsb(p, u8).then(function () { return { saved: p, bytes: u8 }; }, function (e) { return { remote: u, bytes: u8, err: errMsg(e) }; });
            });
         }, next);
      }
      return next();
   }

   /* ------------------------------------------------------------------ */
   /* Home: console channels                                               */
   /* ------------------------------------------------------------------ */

   function buildChannels() {
      var grid = $("channel-grid");
      grid.innerHTML = "";
      CONSOLES.forEach(function (c) {
         var cores = c.cores.filter(coreById);
         if (!cores.length) return;
         var t = R.el("button", "tile channel");
         var icon = ICON_BASE + encodeURIComponent(c.icon || c.sys) + ".png";
         t.innerHTML =
            '<div class="crt"><div class="crt-label">' + R.esc(c.short) + '</div>' +
            '<img class="crt-icon" alt="" src="' + icon + '" onerror="this.style.display=\'none\'">' +
            '<div class="crt-glass"></div></div>' +
            '<div class="ch-name">' + R.esc(c.name) + '</div>';
         t.onclick = function () { chime(); openLibrary(c); };
         grid.appendChild(t);
      });
   }

   function clock() {
      var d = new Date();
      var hm = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
      var day = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][d.getDay()] + " " + d.getDate() + "/" + (d.getMonth() + 1);
      var el = $("clock");
      if (el) el.textContent = hm + "  " + day;
      var big = $("big-clock");
      if (big) big.innerHTML = '<span class="hm">' + hm + '</span><span class="day">' + day + "</span>";
   }

   /* ------------------------------------------------------------------ */
   /* Library screen (cover flow)                                          */
   /* ------------------------------------------------------------------ */

   var lib = { c: null, folder: null, all: [], items: [], sel: 0, focus: "flow", urls: {}, favOnly: !!store("favOnly") };

   /* ---- top bar: consoles that have a games folder on the USB drive ---- */
   var detected = [];   /* [{ c, folder }] */

   function detectConsoles() {
      return usbRoot().then(function (root) {
         if (!root) return [];
         var dirs = {};
         var tries = [root, root + "/roms", root + "/ROMs", root + "/Roms"];
         return tries.reduce(function (p, dir) {
            return p.then(function () {
               return R.listUsb(dir).then(function (list) {
                  list.forEach(function (f) { if (f.isDirectory && !(lower(f.name) in dirs)) dirs[lower(f.name)] = dir + "/" + f.name; });
               }, function () { /* missing */ });
            });
         }, Promise.resolve()).then(function () {
            detected = [];
            CONSOLES.forEach(function (c) {
               if (!c.cores.filter(coreById).length) return;
               var folder = cfg(c).folder;
               if (folder && sysDir(folder.split("/").pop())) folder = null;
               if (!folder) c.folders.some(function (n) { if (dirs[n]) { folder = dirs[n]; return true; } return false; });
               if (folder) detected.push({ c: c, folder: folder });
            });
            return detected;
         });
      });
   }

   function buildTabs() {
      var bar = $("sys-tabs");
      bar.innerHTML = "";
      if (lib.c && !detected.some(function (d) { return d.c === lib.c; })) detected.push({ c: lib.c, folder: lib.folder });
      detected.forEach(function (d) {
         var c = d.c;
         var b = R.el("button", "btn tab" + (lib.c === c ? " current" : ""),
            '<img alt="" src="' + ICON_BASE + encodeURIComponent(c.icon || c.sys) + '.png" onerror="this.remove()"><span>' + R.esc(c.short) + "</span>");
         b.title = c.name;
         b.setAttribute("data-id", c.id);
         b.onclick = function () { switchConsole(c); };
         bar.appendChild(b);
      });
   }

   function switchConsole(c) {
      if (lib.c === c) { setLibFocus("flow"); return; }
      chime();
      openLibrary(c);
   }

   function cycleConsole(dir) {
      if (!detected.length) return;
      var i = -1;
      detected.forEach(function (d, k) { if (d.c === lib.c) i = k; });
      var n = detected[(i + dir + detected.length) % detected.length];
      if (n && n.c !== lib.c) openLibrary(n.c);
   }

   /* first screen: the last console played (Arcade the first time) */
   function start() {
      /* browser / TizenBrew: no USB access, the console & emulator launcher is the start */
      if (!R.usbAvailable()) { R.showScreen("screen-home", false); return; }
      showLibrary();
      buildTabs();
      R.loading("Lendo pendrive…", null);
      detectConsoles().then(function () {
         R.loading(null);
         var want = store("lastConsole") || "arcade";
         var pickD = function (id) { return detected.filter(function (d) { return d.c.id === id; })[0]; };
         var d = pickD(want) || pickD("arcade") || detected[0];
         buildTabs();
         if (!d) { renderEmpty("Nenhuma pasta de jogos encontrada no pendrive.<br>Crie <b>roms/arcade</b>, <b>roms/snes</b>… ou use o botão de consoles no topo."); return; }
         openLibrary(d.c);
      }, function (e) { R.fail("Não consegui ler o pendrive", e); });
   }

   function renderEmpty(msg) {
      lib.all = []; lib.items = [];
      $("cf-track").innerHTML = '<div class="cf-empty">' + msg + "</div>";
      $("lib-info").innerHTML = "";
      $("lib-count").textContent = "";
   }

   function applyFilter(keepName) {
      lib.items = lib.favOnly ? lib.all.filter(function (it) { return it.meta.fav; }) : lib.all.slice();
      lib.sel = 0;
      if (keepName) lib.items.forEach(function (it, i) { if (it.file.name === keepName) lib.sel = i; });
   }

   function toggleFav() {
      var it = lib.items[lib.sel];
      if (!it) return;
      var meta = metaMem[lib.c.id];
      var m = meta.files[it.file.name] || {};
      if (m.fav) delete m.fav; else m.fav = true;
      meta.files[it.file.name] = m;
      it.meta = m;
      chime();
      if (lib.favOnly && !m.fav) {
         var keep = lib.items[lib.sel + 1] || lib.items[lib.sel - 1];
         applyFilter(keep && keep.file.name);
      }
      render();
      saveMeta(lib.c);
   }

   function toggleFavOnly() {
      var cur = lib.items[lib.sel];
      lib.favOnly = !lib.favOnly;
      store("favOnly", lib.favOnly);
      applyFilter(cur && cur.file.name);
      tick();
      render();
   }

   /* ---- change cover: box art, title screen or in-game image ---- */
   var COVER_KINDS = [["Named_Boxarts", "Caixa do jogo"], ["Named_Titles", "Tela de título"], ["Named_Snaps", "Imagem do jogo"]];

   function openCoverChoice() {
      var it = lib.items[lib.sel];
      if (!it) return;
      if (!it.meta.t || !it.meta.sys) { openIdentify(); return; }
      pick.onInput = null;
      showPick("Trocar capa", it.title, false);
      COVER_KINDS.forEach(function (k, i) {
         var cur = (it.meta.ck || COVER_KINDS[0][0]) === k[0];
         pickItem(k[1], cur ? "atual" : "", function () { setCover(it, i); }, cur ? "accent" : "");
      });
      pickItem("Outro jogo… (identificar de novo)", "", openIdentify);
      R.focusFirst();
   }

   function setCover(it, k) {
      var c = lib.c, m = it.meta, key = it.file.name;
      R.loading("Baixando " + COVER_KINDS[k][1].toLowerCase() + "…", null);
      fetchCover(c, it, m.sys, m.t, [k]).then(function (res) {
         if (!res) { R.loading("Essa imagem não existe para este jogo.", 1); return sleep(2000); }
         if (lib.urls[key] && lib.urls[key].indexOf("blob:") === 0) URL.revokeObjectURL(lib.urls[key]);
         delete lib.urls[key];
         if (res.saved) { m.cv = res.saved; delete m.cu; }
         else if (res.remote) applyRemote(c, it, m, res);
         m.ck = COVER_KINDS[k][0];
         metaMem[c.id].files[key] = m;
         return saveMeta(c);
      }).then(function () { R.loading(null); backToFlow(); });
   }

   /* ---- setup ---- */
   function openSetup() {
      pick.onInput = null;
      showPick("Configurações", "Tizen Retro Loader", false);
      pickItem("Contador de FPS nos jogos", R.fps() ? "Ligado" : "Desligado", function () { R.fps(!R.fps()); openSetup(); });
      pickItem("Sincronismo vertical (V-Sync)", R.vsync() ? "Ligado" : "Desligado (recomendado na TV)", function () { R.vsync(!R.vsync()); openSetup(); });
      pickItem("Atalhos do controle e do controle remoto", "", function () { R.showScreen("screen-help"); });
      pickItem("Todos os consoles", "escolher pasta de outro console", function () { R.showScreen("screen-home"); });
      pickItem("Todos os emuladores", "lista completa, carregar de outras fontes", function () { R.showScreen("screen-cores"); });
      pickItem("Restaurar configurações padrão", "", confirmReset);
      pickItem("Sair para a TV", "", R.exitApp);
      R.focusFirst();
   }

   function confirmReset() {
      pick.onInput = null;
      showPick("Restaurar configurações padrão?", "Apaga as configurações do RetroArch e também os jogos salvos (saves e estados). Capas, favoritos e jogos no pendrive não são afetados.", false);
      pickItem("Sim, restaurar", "", function () {
         ["lastConsole", "favOnly"].forEach(function (k) { try { localStorage.removeItem("rap_" + k); } catch (e) { /* ignore */ } });
         R.fps(false);
         R.vsync(false);
         R.resetSettings();
         backToFlow();
      }, "accent");
      pickItem("Cancelar", "", backToFlow);
      R.focusFirst();
   }

   function currentCore(c, it) {
      var id = cfg(c).core;
      if (id && c.cores.indexOf(id) >= 0) return coreById(id);
      if (it && c.cores.indexOf("fbalpha2012_cps1") >= 0 && CPS1[lower(baseOf(it.file.name))] && coreById("fbalpha2012_cps1"))
         return coreById("fbalpha2012_cps1");
      return coreById(c.cores.filter(coreById)[0]);
   }

   function openLibrary(c) {
      if (!R.usbAvailable()) { R.fail("Pendrive não disponível (só funciona na TV)"); return; }
      lib.c = c;
      store("lastConsole", c.id);
      buildTabs();
      var saved = cfg(c).folder;
      R.loading("Lendo pendrive…", null);
      /* a saved folder that no longer has games (or is a system folder) is looked up again */
      var check = saved && !sysDir(saved.split("/").pop())
         ? scanFolder(c, saved).then(function (f) { return f.length ? saved : null; }, function () { return null; })
         : Promise.resolve(null);
      check.then(function (ok) {
         return ok || autoFolder(c).then(function (auto) { return auto || null; });
      }).then(function (folder) {
         if (!folder) { R.loading(null); showNoFolder(c); return; }
         cfg(c, { folder: folder });
         return loadLibrary(c, folder);
      }).catch(function (e) { R.fail("Não consegui abrir a biblioteca", e); });
   }

   /* console with no games folder on the drive: say where it is expected */
   function showNoFolder(c) {
      if (cfg(c).folder) cfg(c, { folder: null });
      lib.folder = null;
      lib.all = [];
      lib.items = [];
      showLibrary();
      buildTabs();
      updateCoreButton();
      setLibFocus("flow");
      render();
   }

   function loadLibrary(c, folder) {
      lib.folder = folder;
      R.loading("Lendo " + folder + "…", null);
      return Promise.all([scanFolder(c, folder), loadMeta(c), usbRoot()]).then(function (r) {
         var files = r[0], meta = r[1];
         freeUrls();
         lib.all = files.map(function (x) {
            var m = meta.files[x.file.name] || {};
            return { file: x.file, folder: x.folder, meta: m, title: m.t || baseOf(x.file.name) };
         }).sort(function (a, b) { return a.title.localeCompare(b.title); });
         applyFilter(cfg(c).last);
         R.loading(null);
         showLibrary();
         buildTabs();
         updateCoreButton();
         setLibFocus("flow");
         render();
      });
   }

   /* go to the library screen without stacking it twice */
   function showLibrary() {
      var cur = R.currentScreen();
      if (cur === "screen-library") return;
      if (R.backTo("screen-library")) return;
      R.showScreen("screen-library", false);   /* main screen: bottom of the history */
   }

   function freeUrls() {
      for (var k in lib.urls) { if (lib.urls[k] && lib.urls[k].indexOf("blob:") === 0) URL.revokeObjectURL(lib.urls[k]); }
      lib.urls = {};
   }

   function updateCoreButton() {
      var core = currentCore(lib.c, lib.items[lib.sel]);
      $("lib-core").innerHTML = icon("pad") + "<span>" + R.esc(core ? core.emu.split(" ·")[0] : "?") + "</span>";
   }

   /* cover image URL for an item: cached file on USB (blob), else remote */
   function coverFor(it) {
      var key = it.file.name;
      if (key in lib.urls) return lib.urls[key];
      lib.urls[key] = null;
      if (it.meta.cv) {
         readUsbData(it.meta.cv).then(function (d) {
            if (!d) return;
            if (lib.urls[key] && lib.urls[key].indexOf("blob:") === 0) URL.revokeObjectURL(lib.urls[key]);
            lib.urls[key] = URL.createObjectURL(new Blob([d], { type: "image/png" }));
            render();
         });
      } else if (it.meta.t && it.meta.sys) {
         lib.urls[key] = it.meta.cu || coverUrls(it.meta.sys, it.meta.t)[0];
      }
      return lib.urls[key];
   }

   var VISIBLE = 7;

   function render() {
      var track = $("cf-track");
      var n = lib.items.length;
      var favs = lib.all.filter(function (it) { return it.meta.fav; }).length;
      $("lib-count").textContent = n ? (lib.sel + 1) + " / " + n + " jogos" + (lib.favOnly ? " favoritos" : "") + (favs && !lib.favOnly ? " · ★ " + favs : "") : "";
      $("tb-fav").classList.toggle("on", lib.favOnly);
      if (!n && !lib.folder && lib.c) {
         track.innerHTML = '<div class="cf-empty">Nenhum jogo de <b>' + R.esc(lib.c.name) + '</b> no pendrive.<br>Esperado em <b>roms/' + R.esc(lib.c.id) +
            '</b>. Use o botão <b>Pasta</b> para escolher outra pasta.</div>';
         $("lib-info").innerHTML = "";
         return;
      }
      if (!n) {
         track.innerHTML = '<div class="cf-empty">' + (lib.favOnly ? "Nenhum favorito neste console.<br>Marque com ★ ou desligue o filtro ★ no topo." : "Nenhum jogo nesta pasta.<br>Use o botão Pasta para escolher outra.") + "</div>";
         $("lib-info").innerHTML = "";
         return;
      }
      var html = "";
      for (var d = -VISIBLE; d <= VISIBLE; d++) {
         var i = lib.sel + d;
         if (i < 0 || i >= n) continue;
         var it = lib.items[i];
         var url = coverFor(it);
         var ad = Math.abs(d), sg = d < 0 ? -1 : 1;
         /* arc: covers turned towards the centre, lower and smaller at the edges */
         var x = d === 0 ? 0 : sg * (235 + (ad - 1) * 165);
         var rot = d === 0 ? 0 : -sg * (22 + Math.min(ad, 4) * 3);
         var z = d === 0 ? 120 : -60 - ad * 45;
         var y = ad * ad * 5;
         var st = it.meta.st;
         html += '<div class="cf-item' + (d === 0 ? " center" : "") + (it.meta.fav ? " fav" : "") + '" style="z-index:' + (100 - ad) +
            ';transform:translate3d(' + x + 'px,' + y + 'px,' + z + 'px) rotateY(' + rot + 'deg);opacity:' + (ad > 5 ? 0.3 : 1) + '">' +
            (url ? '<img src="' + R.esc(url) + '" alt="" onerror="this.parentNode.classList.add(\'noimg\');this.remove()">' : "") +
            '<div class="cf-ph"><span>' + R.esc(it.title) + '</span></div>' +
            (st === "unknown" || st === "suggest" ? '<div class="cf-badge">?</div>' : "") +
            (it.meta.fav ? '<div class="cf-fav">' + icon("star") + "</div>" : "") +
            "</div>";
      }
      track.innerHTML = html;
      var cur = lib.items[lib.sel];
      var core = currentCore(lib.c);
      var info = '<div class="li-title">' + (cur.meta.fav ? '<span class="li-fav">' + icon("star") + "</span>" : "") + R.esc(cur.title) + "</div>" +
         '<div class="muted li-sub">' + R.esc(lib.c.name) + " · " + R.esc(cur.file.name) + " · " + R.fmtSize(cur.file.fileSize) + "</div>";
      if (cur.meta.st === "suggest") info += '<div class="warn">Não identificado · sugestão: ' + R.esc(cur.meta.sg) + " (Identificar)</div>";
      else if (cur.meta.st === "unknown") info += '<div class="warn">Não identificado (Identificar)</div>';
      else if (!cur.meta.st) info += '<div class="muted">Sem capa ainda · Atualizar capas</div>';
      $("lib-info").innerHTML = info;
      $("lib-fav").classList.toggle("on", !!cur.meta.fav);
      updateCoreButton();
   }

   function move(delta) {
      var n = lib.items.length;
      if (!n) return;
      var s = Math.max(0, Math.min(n - 1, lib.sel + delta));
      if (s === lib.sel) return;
      lib.sel = s;
      tick();
      render();
   }

   function setLibFocus(where) {
      lib.focus = where;
      $("coverflow").classList.toggle("active", where === "flow");
      if (where === "flow") R.setFocus(null);
      else if (where === "top") R.setFocus($("sys-tabs").querySelector(".tab.current") || $("topbar").querySelector(".btn"));
      else if (where === "dock") R.setFocus($("lib-play"));
   }

   function play() {
      var it = lib.items[lib.sel];
      if (!it) return;
      var core = currentCore(lib.c, it);
      if (!core) { R.fail("Nenhum emulador para " + lib.c.name); return; }
      cfg(lib.c, { last: it.file.name });
      chime();
      R.playUsbFile(core, it.file, it.folder);
   }

   /* write failed: keep the remote URL in meta and show the image now */
   function applyRemote(c, it, m, res) {
      m.cu = res.remote;
      var key = it.file.name;
      if (lib.c !== c || lib.items.indexOf(it) < 0) return;
      if (lib.urls[key] && lib.urls[key].indexOf("blob:") === 0) URL.revokeObjectURL(lib.urls[key]);
      lib.urls[key] = res.bytes ? URL.createObjectURL(new Blob([res.bytes], { type: "image/png" })) : res.remote;
   }

   /* ---- Update covers (whole folder) ---- */

   var updating = false;

   function updateCovers(onlyMissing) {
      if (updating) return;
      var c = lib.c;
      var todo = lib.all.filter(function (it) { return !onlyMissing || !it.meta.cv; });
      if (!todo.length) { R.loading("Todas as capas já foram baixadas.", 1); setTimeout(function () { R.loading(null); }, 1200); return; }
      updating = true;
      var meta = metaMem[c.id];
      var stats = { ok: 0, cover: 0, unk: 0, wfail: 0, werr: "" };
      var i = 0;
      function step() {
         if (i >= todo.length) return Promise.resolve();
         var it = todo[i++];
         R.loading("Identificando " + i + " / " + todo.length + ": " + it.file.name, i / todo.length);
         return identify(c, it).then(function (r) {
            var m = meta.files[it.file.name] || {};
            if (m.manual) r = { t: m.t, st: "ok", sys: m.sys || r.sys };
            m.st = r.st; m.sys = r.sys; m.sg = r.sg || null;
            if (r.t) { if (m.t !== r.t) delete m.cu; m.t = r.t; it.title = r.t; stats.ok++; } else stats.unk++;
            meta.files[it.file.name] = m;
            it.meta = m;
            if (!r.t || !r.sys) return;
            return fetchCover(c, it, r.sys, r.t).then(function (res) {
               if (res && res.saved) { m.cv = res.saved; delete m.cu; stats.cover++; delete lib.urls[it.file.name]; }
               else if (res && res.remote) {
                  applyRemote(c, it, m, res);
                  stats.cover++; stats.wfail++;
                  if (res.err) stats.werr = res.err;
                  if (lib.c === c && lib.items.indexOf(it) >= 0) render();
               } else if (res) stats.cover++;
               else delete m.cu;
            });
         }).catch(function (e) { R.log("identify failed", it.file.name, e); stats.unk++; })
           .then(function () { return sleep(5); }).then(step);
      }
      step().then(function () {
         return saveMeta(c);
      }).then(function () {
         updating = false;
         lib.all.sort(function (a, b) { return a.title.localeCompare(b.title); });
         var cur = lib.items[lib.sel];
         applyFilter(cur && cur.file.name);
         var msg = "Pronto: " + stats.ok + " identificados, " + stats.cover + " capas, " + stats.unk + " sem identificação.";
         if (stats.wfail > 0) msg += " · " + stats.wfail + " capas não gravadas no pendrive (" + String(stats.werr || "erro").slice(0, 120) + ")";
         R.loading(msg, 1);
         setTimeout(function () { R.loading(null); render(); }, stats.wfail > 0 ? 6000 : 2500);
      }, function (e) { updating = false; R.fail("Falha ao atualizar capas", e); });
   }

   /* ------------------------------------------------------------------ */
   /* Picker screen (folders, search, identify, emulator)                  */
   /* ------------------------------------------------------------------ */

   var pick = { onInput: null, onEnterInput: null };

   function showPick(title, sub, withInput, placeholder) {
      $("pick-title").textContent = title;
      $("pick-sub").textContent = sub || "";
      var inp = $("pick-input");
      inp.style.display = withInput ? "" : "none";
      inp.value = "";
      inp.placeholder = placeholder || "";
      inp.oninput = function () { if (pick.onInput) pick.onInput(inp.value); };
      $("pick-list").innerHTML = "";
      R.showScreen("screen-pick", R.currentScreen() !== "screen-pick");
   }

   function pickItem(label, meta, fn, cls) {
      var b = R.el("button", "item" + (cls ? " " + cls : ""),
         "<span>" + R.esc(label) + "</span><span class=\"meta\">" + R.esc(meta || "") + "</span>");
      b.onclick = fn;
      $("pick-list").appendChild(b);
      return b;
   }

   /* ---- folder picker ---- */

   function pickFolder(c, first) {
      usbRoot().then(function (root) {
         if (!root) { R.fail("Nenhum pendrive encontrado"); return; }
         browseFolder(c, cfg(c).folder || root, root, first);
      });
   }

   function browseFolder(c, path, root, first) {
      pick.onInput = null;
      showPick("Pasta dos jogos: " + c.name, path, false);
      if (first) $("pick-sub").textContent = path + "  ·  escolha a pasta onde estão os jogos de " + c.name;
      R.listUsb(path).then(function (list) {
         var dirs = list.filter(function (f) { return f.isDirectory && !sysDir(f.name); })
            .sort(function (a, b) { return a.name.localeCompare(b.name); });
         var compatible = list.filter(function (f) { return !f.isDirectory && c.ext.concat(c.disc ? [] : ["zip", "7z"]).indexOf(extOf(f.name)) >= 0; }).length;
         pickItem("✔ Usar esta pasta", compatible + " arquivo(s) compatível(is)", function () {
            cfg(c, { folder: path });
            metaMem[c.id] = null;
            loadLibrary(c, path);
         }, "accent");
         if (path !== root) pickItem("⬆ Pasta acima", "", function () { browseFolder(c, path.slice(0, path.lastIndexOf("/")), root); });
         dirs.forEach(function (d) {
            pickItem("📁 " + d.name, "", function () { browseFolder(c, path + "/" + d.name, root); });
         });
         R.focusFirst();
      });
   }

   /* ---- search inside the library ---- */

   function openSearch() {
      showPick("Buscar em " + lib.c.name, lib.items.length + " jogos · digite parte do nome", true, "Nome do jogo…");
      function fill(q) {
         var list = $("pick-list");
         list.innerHTML = "";
         var nq = norm(q);
         var res = lib.items.map(function (it, i) { return { it: it, i: i }; }).filter(function (x) {
            if (!nq) return true;
            return norm(x.it.title).indexOf(nq) >= 0 || norm(x.it.file.name).indexOf(nq) >= 0;
         }).slice(0, 60);
         res.forEach(function (x) {
            pickItem(x.it.title, x.it.file.name, function () { lib.sel = x.i; backToFlow(); });
         });
         if (!res.length) list.appendChild(R.el("div", "muted", "Nada encontrado."));
      }
      pick.onInput = fill;
      fill("");
   }

   /* ---- manual identification ---- */

   function openIdentify() {
      var it = lib.items[lib.sel];
      if (!it) return;
      var c = lib.c;
      var sys = it.meta.sys || sysFor(c, it.file.name);
      if (!sys) { R.fail("Sem banco de dados para " + c.name); return; }
      R.loading("Carregando banco de dados…", null);
      loadDb(c, sys).then(function (idx) {
         R.loading(null);
         showPick("Identificar jogo", it.file.name + " · digite o nome para buscar no banco de dados", true, "Nome do jogo…");
         function fill(q) {
            var list = $("pick-list");
            list.innerHTML = "";
            var res = fuzzy(idx, q || (it.meta.st === "ok" && it.meta.t) || it.meta.sg || baseOf(it.file.name), 25);
            if (!q && it.meta.st === "ok" && it.meta.t) {
               pickItem("✔ Manter: " + it.meta.t, "atual", function () { choose(it.meta.t); }, "accent");
            } else if (!q && it.meta.sg) {
               pickItem("✔ Usar sugestão: " + it.meta.sg, "", function () { choose(it.meta.sg); }, "accent");
            }
            res.forEach(function (r) {
               if (!q && (idx.names[r.i] === it.meta.t || idx.names[r.i] === it.meta.sg)) return;
               pickItem(idx.names[r.i], Math.round(r.score * 100) + "%", function () { choose(idx.names[r.i]); });
            });
         }
         function choose(title) {
            var meta = metaMem[c.id];
            var m = meta.files[it.file.name] || {};
            if (m.t !== title) delete m.cu;
            m.t = title; m.st = "ok"; m.sys = sys; m.sg = null; m.manual = true;
            meta.files[it.file.name] = m;
            it.meta = m; it.title = title;
            R.loading("Baixando capa…", null);
            fetchCover(c, it, sys, title).then(function (res) {
               var failed = false;
               if (res && res.saved) { m.cv = res.saved; delete m.cu; delete lib.urls[it.file.name]; }
               else if (res && res.remote) {
                  applyRemote(c, it, m, res);
                  failed = true;
                  R.loading("Capa não gravada no pendrive: " + String(res.err || "erro").slice(0, 120), 1);
               } else delete m.cu;
               return saveMeta(c).then(function () { return failed ? sleep(4000) : null; });
            }).then(function () {
               R.loading(null);
               offerRename(it, title);
            });
         }
         pick.onInput = fill;
         fill("");
      }, function (e) { R.fail("Não consegui baixar o banco de dados", e); });
   }

   function offerRename(it, title) {
      var c = lib.c;
      var e = extOf(it.file.name);
      var newName = safeFile(title) + "." + e;
      var canRename = !c.arcade && ["cue", "m3u", "ccd", "gdi", "toc"].indexOf(e) < 0 && newName !== it.file.name;
      pick.onInput = null;
      showPick("Jogo identificado", title, false);
      if (canRename) {
         pickItem("Renomear arquivo para: " + newName, "", function () { renameItem(it, newName); }, "accent");
      } else if (c.arcade) {
         $("pick-sub").textContent = title + " · arquivos de arcade não podem ser renomeados (o emulador usa o nome curto).";
      }
      pickItem(canRename ? "Manter o nome atual" : "OK", "", backToFlow);
      R.focusFirst();
   }

   function backToFlow() {
      showLibrary();
      setLibFocus("flow");
      render();
   }

   function renameItem(it, newName) {
      var c = lib.c;
      var from = it.folder + "/" + it.file.name;
      var to = it.folder + "/" + newName;
      R.loading("Renomeando…", null);
      moveUsb(from, to).then(function () {
         var meta = metaMem[c.id];
         var m = meta.files[it.file.name];
         delete meta.files[it.file.name];
         var oldCover = m && m.cv;
         return usbRoot().then(function (root) {
            if (oldCover && root) {
               var newCover = coverPath(root, c, newName);
               return moveUsb(oldCover, newCover).then(function () { m.cv = newCover; }, function () { /* keep old */ });
            }
         }).then(function () {
            meta.files[newName] = m;
            return saveMeta(c);
         });
      }).then(function () {
         R.loading(null);
         return loadLibrary(c, lib.folder);
      }).then(function () {
         lib.items.forEach(function (x, i) { if (x.file.name === newName) lib.sel = i; });
         setLibFocus("flow");
         render();
      }).catch(function (e) {
         R.fail("Não consegui renomear (o pendrive está protegido contra escrita?)", e);
      });
   }

   /* ---- emulator choice ---- */

   function openCoreChoice() {
      var c = lib.c;
      pick.onInput = null;
      showPick("Emulador para " + c.name, "o mais leve fica primeiro", false);
      c.cores.map(coreById).filter(Boolean).forEach(function (core, i) {
         var cur = currentCore(c, lib.items[lib.sel]) === core;
         pickItem((cur ? "● " : "○ ") + core.emu, core.name + (i === 0 ? " · recomendado" : ""), function () {
            cfg(c, { core: core.id });
            updateCoreButton();
            backToFlow();
         }, cur ? "accent" : "");
      });
      R.focusFirst();
   }

   /* ------------------------------------------------------------------ */
   /* Keys                                                                 */
   /* ------------------------------------------------------------------ */

   var K_CH_UP = 427, K_CH_DOWN = 428, K_REW = 412, K_FF = 417;
   /* launcher-only codes sent by app.js for gamepad L2 / R2 / Share */
   var K_PREV_SYS = 90001, K_NEXT_SYS = 90002, K_FAV = 90003;

   function handleKey(screen, e, focused, inInput) {
      var K = R.KEY;
      var code = e.keyCode;
      if (screen === "screen-library") {
         if (code === K.YELLOW) { openSearch(); return true; }
         if (code === K.BLUE) { updateCovers(false); return true; }
         if (code === K.GREEN) { openIdentify(); return true; }
         if (code === K_FAV) { toggleFav(); return true; }
         if (code === K_PREV_SYS || code === K_NEXT_SYS) { cycleConsole(code === K_NEXT_SYS ? 1 : -1); return true; }
         if (code === K_CH_UP || code === K_FF) { move(10); return true; }
         if (code === K_CH_DOWN || code === K_REW) { move(-10); return true; }
         if (code === K.BACK || code === R.KEY.ESC) {
            if (lib.focus === "flow") openSetup(); else setLibFocus("flow");
            return true;
         }
         if (lib.focus === "flow") {
            if (code === K.LEFT) { move(-1); return true; }
            if (code === K.RIGHT) { move(1); return true; }
            if (code === K.ENTER) { play(); return true; }
            if (code === K.DOWN) { setLibFocus("dock"); return true; }
            if (code === K.UP) { setLibFocus("top"); return true; }
            return false;
         }
         /* top bar / dock: left/right/enter use the normal focus navigation */
         if (code === K.DOWN && lib.focus === "top") { setLibFocus("flow"); return true; }
         if (code === K.UP && lib.focus === "dock") { setLibFocus("flow"); return true; }
         if (code === K.UP || code === K.DOWN) return true;
         return false;
      }
      if (screen === "screen-pick") {
         if (inInput && code === K.ENTER) {
            var first = $("pick-list").querySelector(".item");
            if (first) R.setFocus(first);
            return true;
         }
         if (inInput && code === K.DOWN) {
            var f2 = $("pick-list").querySelector(".item");
            if (f2) R.setFocus(f2);
            return true;
         }
         if (code === K_CH_UP || code === K_CH_DOWN) {
            var items = [].slice.call($("pick-list").querySelectorAll(".item"));
            var at = items.indexOf(focused);
            var to = items[Math.max(0, Math.min(items.length - 1, (at < 0 ? 0 : at) + (code === K_CH_UP ? 10 : -10)))];
            if (to) R.setFocus(to);
            return true;
         }
         return false;
      }
      if (screen === "screen-home") {
         if (code === K.LEFT || code === K.RIGHT || code === K.UP || code === K.DOWN) tick();
      }
      return false;
   }

   /* ------------------------------------------------------------------ */
   /* Init                                                                 */
   /* ------------------------------------------------------------------ */

   function init() {
      R = window.RAPlus;
      buildChannels();
      clock();
      setInterval(clock, 15000);
      $("btn-allcores").onclick = function () { R.showScreen("screen-cores"); };
      var dock = [["lib-play", "play", "Jogar", play], ["lib-fav", "star", "Favorito", toggleFav], ["lib-cover", "image", "Trocar capa", openCoverChoice],
         ["lib-update", "refresh", "Atualizar capas", function () { updateCovers(false); }], ["lib-fix", "edit", "Identificar", openIdentify],
         ["lib-core", "pad", "Emulador", openCoreChoice], ["lib-folder", "folder", "Pasta", function () { if (lib.c) pickFolder(lib.c, false); }]];
      dock.forEach(function (d) {
         $(d[0]).innerHTML = icon(d[1]) + "<span>" + d[2] + "</span>";
         $(d[0]).onclick = function () { if (lib.c || d[0] === "lib-folder") d[3](); };
      });
      $("lib-setup").innerHTML = icon("gear");
      $("lib-setup").onclick = openSetup;
      $("lib-exit").innerHTML = icon("power");
      $("lib-exit").onclick = R.exitApp;
      $("tb-search").innerHTML = icon("search");
      $("tb-search").onclick = function () { if (lib.c) openSearch(); };
      $("tb-fav").innerHTML = icon("star");
      $("tb-fav").onclick = toggleFavOnly;
      $("tb-all").innerHTML = icon("grid");
      $("tb-all").onclick = function () { R.showScreen("screen-home"); };
      $("coverflow").onclick = function () { setLibFocus("flow"); };
   }

   window.RAPlusUI = {
      init: init,
      start: start,
      handleKey: handleKey,
      /* exposed for tests */
      _t: { parseDat: parseDat, fuzzy: fuzzy, prepareFuzzy: prepareFuzzy, norm: norm, crc32: crc32, zipMain: zipMain,
            thumbName: thumbName, CONSOLES: CONSOLES, identify: identify, dbMem: dbMem, lib: lib, metaMem: metaMem, cfg: cfg }
   };
})();
