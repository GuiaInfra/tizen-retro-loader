/*
 * RetroArch for Tizen - launcher and web player glue.
 *
 * Based on RetroArch's pkg/emscripten/libretro/libretro.js (GPLv3), reworked
 * for TV use: remote-control navigation, ROM loading from USB storage or an
 * HTTP folder, remote keys translated into keyboard events for RetroArch.
 *
 * Deliberately written without optional chaining, arrow functions in hot
 * paths or other syntax newer than what Tizen 6.5's Chromium 85 supports.
 */
(function () {
   "use strict";

   var REMOTE_BASE = "https://sype0.github.io/retroarch-tizen/";
   var RA_HOME = "/home/web_user/retroarch";
   var CFG_PATH = RA_HOME + "/userdata/retroarch.cfg";
   var ROM_DIR = RA_HOME + "/roms";
   /* [plus] BIOS / system files live in memory, copied from the USB drive's
      /bios folder (or the network folder's bios/) on every start. */
   var SYS_DIR = RA_HOME + "/system";
   var OVERRIDE_CFG = "/tmp/tizen-plus.cfg";
   var BIOS_DIRS = ["bios", "system"];
   var BIOS_MAX_BYTES = 64 * 1024 * 1024;
   /* [plus] Game files from the USB drive above this size are read on demand
      (usbfs.js) instead of being copied into memory: big CD images closed the
      app or restarted the TV. They live in a plain in-memory dir of the core. */
   var USB_STREAM_MIN = 16 * 1024 * 1024;
   var CONTENT_DIR = "/content";

   /* Inside the .wgt (file://) and inside TizenBrew (served by its local
      proxy on 127.0.0.1) the big files come from GitHub Pages. */
   var ASSET_BASE = (function () {
      var m = /[?&]base=([^&]+)/.exec(location.search);
      if (m) return decodeURIComponent(m[1]);
      if (location.protocol === "file:" || location.hostname === "127.0.0.1")
         return REMOTE_BASE;
      return "./";
   })();

   /* [plus] Cores built from source by this project (extra-cores.yml), served by
      its GitHub Pages: the buildbot's web PicoDrive traps on any ROM. Inside the
      .wgt the other cores still come from ASSET_BASE. */
   var OWN_BASE = "https://guiainfra.github.io/tizen-retro-loader/";
   var OWN_CORES = ["picodrive"];
   function coreBase(id) {
      if (OWN_CORES.indexOf(id) < 0 || ASSET_BASE === "./" || /[?&]base=/.test(location.search)) return ASSET_BASE;
      return OWN_BASE;
   }

   var hasTizen = typeof tizen !== "undefined";
   var $ = function (id) { return document.getElementById(id); };
   var canvas = $("canvas");

   (window.__raEarlyErrors || []).forEach(window.raShowError);

   function log() {
      console.log.apply(console, ["[ra-tizen]"].concat([].slice.call(arguments)));
   }

   /* ------------------------------------------------------------------ */
   /* Remote keys                                                          */
   /* ------------------------------------------------------------------ */

   var TV_KEYS = ["ColorF0Red", "ColorF1Green", "ColorF2Yellow", "ColorF3Blue",
      "MediaPlayPause", "MediaPlay", "MediaPause", "MediaStop",
      "MediaRewind", "MediaFastForward", "ChannelUp", "ChannelDown",
      "0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

   if (hasTizen && tizen.tvinputdevice) {
      TV_KEYS.forEach(function (k) {
         try { tizen.tvinputdevice.registerKey(k); } catch (e) { /* not on this model */ }
      });
   }

   var KEY = {
      LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13,
      BACK: 10009, ESC: 27, BACKSPACE: 8,
      RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406
   };

   function k(code, key, keyCode) { return { code: code, key: key, keyCode: keyCode }; }
   function cmd(name) { return { cmd: name }; }

   /* Remote key -> keyboard key understood by RetroArch's default binds
      (x = A, z = B, s = X, a = Y, q/w = L/R, Enter = Start, RShift = Select),
      or a RetroArch command for the hotkey-like functions. */
   var REMOTE_MAP = {
      37: k("ArrowLeft", "ArrowLeft", 37),
      38: k("ArrowUp", "ArrowUp", 38),
      39: k("ArrowRight", "ArrowRight", 39),
      40: k("ArrowDown", "ArrowDown", 40),
      13: k("KeyX", "x", 88),
      10009: k("KeyZ", "z", 90),
      404: k("Enter", "Enter", 13),
      405: k("ShiftRight", "Shift", 16),
      406: k("KeyS", "s", 83),
      50: k("KeyA", "a", 65),
      49: k("KeyQ", "q", 81),
      51: k("KeyW", "w", 87),
      403: cmd("MENU_TOGGLE"),
      48: cmd("MENU_TOGGLE"),
      427: cmd("SAVE_STATE"),
      428: cmd("LOAD_STATE"),
      10252: cmd("PAUSE_TOGGLE"),
      415: cmd("PAUSE_TOGGLE"),
      19: cmd("PAUSE_TOGGLE")
   };

   function sendKey(type, m) {
      var ev = new KeyboardEvent(type, { key: m.key, code: m.code, bubbles: true, cancelable: true });
      try {
         Object.defineProperty(ev, "keyCode", { get: function () { return m.keyCode; } });
         Object.defineProperty(ev, "which", { get: function () { return m.keyCode; } });
      } catch (e) { /* ignore */ }
      ev.__ra = true;
      canvas.dispatchEvent(ev);
   }

   /* RetroArch samples key state once per frame, so a release arriving in
      the same frame as the press would be lost. Hold keys for a minimum time. */
   var MIN_HOLD_MS = 60;
   var downAt = {};

   var playing = false;

   function onKey(e) {
      if (e.__ra) return;
      if (playing) {
         /* RetroArch listens on #canvas and keys off event.code, which TV
            remotes don't provide; re-dispatch a proper keyboard event. */
         var m = REMOTE_MAP[e.keyCode];
         if (!m && e.code) m = { code: e.code, key: e.key, keyCode: e.keyCode };
         if (!m) return;
         e.preventDefault();
         e.stopImmediatePropagation();
         if (m.cmd) {
            if (e.type === "keydown" && !e.repeat && Module) Module.retroArchSend(m.cmd);
            return;
         }
         if (e.type === "keydown") {
            downAt[m.code] = Date.now();
            sendKey("keydown", m);
         } else {
            var held = Date.now() - (downAt[m.code] || 0);
            setTimeout(function () { sendKey("keyup", m); }, Math.max(0, MIN_HOLD_MS - held));
         }
         return;
      }
      if (e.type !== "keydown") return;
      if (loadingActive) { e.preventDefault(); return; }
      navKey(e);
   }

   window.addEventListener("keydown", onKey, true);
   window.addEventListener("keyup", onKey, true);

   /* ------------------------------------------------------------------ */
   /* Launcher navigation                                                  */
   /* ------------------------------------------------------------------ */

   var screenStack = [];
   var currentScreen = null;

   function showScreen(id, push) {
      if (push !== false && currentScreen) screenStack.push(currentScreen);
      var screens = document.querySelectorAll(".screen");
      for (var i = 0; i < screens.length; i++) screens[i].classList.remove("active");
      currentScreen = id;
      $(id).classList.add("active");
      focusFirst();
   }

   function goBack() {
      if (!screenStack.length) {
         exitApp();
         return;
      }
      showScreen(screenStack.pop(), false);
   }

   /* [plus] return to a screen already in the history (drops what is above it) */
   function backTo(id) {
      var i = screenStack.lastIndexOf(id);
      if (i < 0) return false;
      screenStack.length = i;
      showScreen(id, false);
      return true;
   }

   function exitApp() {
      if (hasTizen && tizen.application) {
         try { tizen.application.getCurrentApplication().exit(); return; } catch (e) { /* ignore */ }
      }
      history.back();
   }

   function focusables() {
      return [].slice.call($(currentScreen).querySelectorAll(".btn, .item, .tile, input.focusable"))
         .filter(function (el) { return el.style.display !== "none"; });   /* e.g. hidden search box */
   }

   function setFocus(el) {
      var old = document.querySelector(".focused");
      if (old) old.classList.remove("focused");
      if (!el) return;
      el.classList.add("focused");
      el.scrollIntoView({ block: "nearest" });
      if (el.tagName === "INPUT") el.focus();
      else if (document.activeElement && document.activeElement.tagName === "INPUT") document.activeElement.blur();
   }

   function focusFirst() {
      setFocus(focusables()[0]);
   }

   /* Spatial navigation: pick the closest element in the pressed direction. */
   function moveFocus(dir) {
      var cur = document.querySelector(".focused");
      var els = focusables();
      if (!cur || els.indexOf(cur) < 0) { setFocus(els[0]); return; }
      var a = cur.getBoundingClientRect();
      var ax = a.left + a.width / 2, ay = a.top + a.height / 2;
      var best = null, bestScore = Infinity;
      els.forEach(function (el) {
         if (el === cur) return;
         var b = el.getBoundingClientRect();
         var dx = b.left + b.width / 2 - ax, dy = b.top + b.height / 2 - ay;
         var main, cross;
         if (dir === "left") { main = -dx; cross = dy; }
         else if (dir === "right") { main = dx; cross = dy; }
         else if (dir === "up") { main = -dy; cross = dx; }
         else { main = dy; cross = dx; }
         if (main <= 1) return;
         var score = main + Math.abs(cross) * 2;
         if (score < bestScore) { bestScore = score; best = el; }
      });
      if (best) setFocus(best);
   }

   function navKey(e) {
      var focused = document.querySelector(".focused");
      var inInput = focused && focused.tagName === "INPUT";
      /* [plus] library / cover-flow screens handle their own keys */
      if (window.RAPlusUI && RAPlusUI.handleKey && RAPlusUI.handleKey(currentScreen, e, focused, inInput)) {
         if (e.preventDefault) e.preventDefault();
         return;
      }
      switch (e.keyCode) {
         case KEY.LEFT: if (inInput) return; moveFocus("left"); break;
         case KEY.RIGHT: if (inInput) return; moveFocus("right"); break;
         case KEY.UP: moveFocus("up"); break;
         case KEY.DOWN: moveFocus("down"); break;
         case KEY.ENTER:
            if (inInput) { $("btn-url-ok").click(); break; }
            if (focused) focused.click();
            break;
         case KEY.BACK:
         case KEY.ESC:
            goBack();
            break;
         case KEY.BACKSPACE:
            if (inInput) return;
            goBack();
            break;
         default:
            return;
      }
      e.preventDefault();
   }

   /* Gamepad support in the launcher (RetroArch handles pads itself). */
   var padPrev = {};
   function pollPads() {
      if (!playing && navigator.getGamepads) {
         var pads = navigator.getGamepads();
         for (var i = 0; i < pads.length; i++) {
            var p = pads[i];
            if (!p) continue;
            /* [plus] L1/R1 = page (like CH -/+), Square = yellow, Triangle =
               blue, Options = green, L2/R2 = previous/next console, Share =
               favourite: used by the game library */
            var map = { 12: KEY.UP, 13: KEY.DOWN, 14: KEY.LEFT, 15: KEY.RIGHT, 0: KEY.ENTER, 1: KEY.BACK,
               4: 428, 5: 427, 2: KEY.YELLOW, 3: KEY.BLUE, 9: KEY.GREEN, 6: 90001, 7: 90002, 8: 90003 };
            var ax = p.axes || [];
            var btn = function (n) { return !!(p.buttons[n] && p.buttons[n].pressed); };
            var state = {
               12: btn(12) || ax[1] < -0.6,
               13: btn(13) || ax[1] > 0.6,
               14: btn(14) || ax[0] < -0.6,
               15: btn(15) || ax[0] > 0.6,
               0: btn(0), 1: btn(1), 2: btn(2), 3: btn(3), 4: btn(4), 5: btn(5), 6: btn(6), 7: btn(7), 8: btn(8), 9: btn(9)
            };
            Object.keys(map).forEach(function (b) {
               var id = i + ":" + b;
               if (state[b] && !padPrev[id] && !loadingActive)
                  navKey({ keyCode: map[b], preventDefault: function () {} });
               padPrev[id] = state[b];
            });
         }
      }
      requestAnimationFrame(pollPads);
   }
   requestAnimationFrame(pollPads);

   function el(tag, cls, html) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (html !== undefined) e.innerHTML = html;
      return e;
   }

   function esc(s) {
      return String(s).replace(/[&<>"]/g, function (c) {
         return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c];
      });
   }

   function fmtSize(n) {
      if (n == null || isNaN(n)) return "";
      if (n > 1048576) return (n / 1048576).toFixed(1) + " MB";
      return Math.max(1, Math.round(n / 1024)) + " KB";
   }

   /* ------------------------------------------------------------------ */
   /* Loading overlay                                                      */
   /* ------------------------------------------------------------------ */

   var loadingActive = false;

   function loading(text, frac) {
      loadingActive = text !== null;
      $("loading").classList.toggle("active", loadingActive);
      if (text) $("loading-text").textContent = text;
      $("loading-bar").style.width = (frac == null ? 0 : Math.round(frac * 100)) + "%";
   }

   function fail(msg, err) {
      loading(null);
      window.raShowError(msg + (err ? ": " + (err.message || err) : ""));
      log(msg, err);
   }

   /* ------------------------------------------------------------------ */
   /* Downloads                                                            */
   /* ------------------------------------------------------------------ */

   function download(url, label) {
      return new Promise(function (resolve, reject) {
         var xhr = new XMLHttpRequest();
         xhr.open("GET", url, true);
         xhr.responseType = "arraybuffer";
         xhr.onprogress = function (e) {
            if (label) loading(label + (e.total ? " (" + fmtSize(e.loaded) + " / " + fmtSize(e.total) + ")" : " (" + fmtSize(e.loaded) + ")"),
               e.total ? e.loaded / e.total : null);
         };
         xhr.onload = function () {
            /* status 0 is what file:// URLs report */
            if ((xhr.status >= 200 && xhr.status < 300) || (xhr.status === 0 && xhr.response && xhr.response.byteLength))
               resolve(xhr.response);
            else reject(new Error("HTTP " + xhr.status + " " + url));
         };
         xhr.onerror = function () { reject(new Error("Network error: " + url)); };
         xhr.send();
      });
   }

   function downloadText(url) {
      return new Promise(function (resolve, reject) {
         var xhr = new XMLHttpRequest();
         xhr.open("GET", url, true);
         xhr.onload = function () {
            if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.responseText);
            else reject(new Error("HTTP " + xhr.status));
         };
         xhr.onerror = function () { reject(new Error("Could not connect")); };
         xhr.send();
      });
   }

   function loadScript(url) {
      return new Promise(function (resolve, reject) {
         var s = document.createElement("script");
         s.src = url;
         s.onload = resolve;
         s.onerror = function () { reject(new Error("Could not load script: " + url)); };
         document.body.appendChild(s);
      });
   }

   /* ------------------------------------------------------------------ */
   /* Filesystem (BrowserFS, same layout as the upstream web player)       */
   /* ------------------------------------------------------------------ */

   var fsReady = null;

   function initUserFS() {
      return new Promise(function (resolve) {
         var BFS = BrowserFS.FileSystem;
         if (!BFS.IndexedDB.isAvailable()) {
            log("IndexedDB unavailable, settings will not persist");
            resolve(new BFS.InMemory());
            return;
         }
         BFS.IndexedDB.Create({ storeName: "RetroArch" }, function (e, idbfs) {
            if (e) { log("idbfs", e); resolve(new BFS.InMemory()); return; }
            BFS.AsyncMirror.Create({ sync: new BFS.InMemory(), async: idbfs }, function (e2, fs) {
               if (e2) { log("afs", e2); resolve(new BFS.InMemory()); return; }
               resolve(fs);
            });
         });
      });
   }

   function initBundleFS() {
      return download(ASSET_BASE + "assets/frontend/bundle.zip", "Downloading RetroArch files").then(function (buf) {
         return new Promise(function (resolve, reject) {
            var Buffer = BrowserFS.BFSRequire("buffer").Buffer;
            var u8 = new Uint8Array(buf);
            BrowserFS.FileSystem.ZipFS.Create({ zipData: Buffer.from ? Buffer.from(u8) : Buffer(u8) }, function (e, fs) {
               if (e) reject(e); else resolve(fs);
            });
         });
      });
   }

   function initFS() {
      if (!fsReady) {
         fsReady = Promise.all([initUserFS(), initBundleFS()]).then(function (r) {
            var mfs = new BrowserFS.FileSystem.MountableFileSystem();
            mfs.mount(RA_HOME, r[1]);
            mfs.mount(RA_HOME + "/cores", new BrowserFS.FileSystem.InMemory());
            mfs.mount(RA_HOME + "/roms", new BrowserFS.FileSystem.InMemory());
            mfs.mount(SYS_DIR, new BrowserFS.FileSystem.InMemory());
            mfs.mount(RA_HOME + "/userdata", r[0]);
            BrowserFS.initialize(mfs);
         });
      }
      return fsReady;
   }

   /* Settings written on first start only; RetroArch saves over them. */
   var DEFAULT_CFG = [
      'menu_driver = "rgui"',
      'rgui_browser_directory = "' + ROM_DIR + '"',
      'rgui_show_start_screen = "false"',
      'video_smooth = "false"',
      'video_font_size = "24.000000"',
      'audio_latency = "256"',
      'audio_resampler = "cc"',
      'audio_rate_control_delta = "0.010000"',
      'input_menu_toggle_gamepad_combo = "2"',
      'input_exit_emulator = "nul"',
      'input_autodetect_enable = "true"',
      'menu_show_core_updater = "false"',
      'menu_show_online_updater = "false"',
      'config_save_on_exit = "true"',
      'core_info_cache_enable = "false"',
      'savestate_thumbnail_enable = "false"',
      ""
   ].join("\n");

   function mkdirp(FS, path) {
      var parts = path.split("/"), cur = "";
      for (var i = 1; i < parts.length; i++) {
         cur += "/" + parts[i];
         try { FS.mkdir(cur); } catch (e) { /* exists */ }
      }
   }

   /* ------------------------------------------------------------------ */
   /* Starting RetroArch                                                   */
   /* ------------------------------------------------------------------ */

   var Module = null;
   var pendingRom = null; /* { main, files: [{ name, data: Uint8Array }] } */

   function relaunch(core) {
      /* Loading another wasm module in the same page leaks the old one; a
         reload is the cheap and reliable way on memory-constrained TVs. */
      if (core) {
         var id = core.split("/").pop().replace(/_libretro\.core$/, "");
         try { sessionStorage.setItem("ra_boot_core", id); } catch (e) { /* ignore */ }
      }
      location.reload();
   }

   /* [plus] RetroArch's web gamepad driver (rwebpad) only enables a pad when
      it receives a "gamepadconnected" event after it started. The browser
      fires that event once per page, usually while the launcher is still on
      screen, so a pad already in use never reached the game (the "turn the
      controller off and on again" bug). Re-announce every known pad once
      RetroArch is running. */
   var announcedPads = {};
   window.addEventListener("gamepadconnected", function (e) {
      if (playing && e.gamepad && !e.__raPlus) announcedPads[e.gamepad.index] = true;
   });
   window.addEventListener("gamepaddisconnected", function (e) {
      if (e.gamepad) delete announcedPads[e.gamepad.index];
   });

   function announcePads() {
      [400, 1500, 4000].forEach(function (ms) {
         setTimeout(function () {
            if (!playing || !navigator.getGamepads) return;
            var pads = navigator.getGamepads();
            for (var i = 0; i < pads.length; i++) {
               var p = pads[i];
               if (!p || !p.connected || announcedPads[p.index]) continue;
               try {
                  var ev = new GamepadEvent("gamepadconnected", { gamepad: p });
                  ev.__raPlus = true;
                  window.dispatchEvent(ev);
                  announcedPads[p.index] = true;
                  log("re-announced gamepad", p.index, p.id);
               } catch (e) { log("could not re-announce gamepad", e); }
            }
         }, ms);
      });
   }

   function vsyncEnabled() {
      try { return localStorage.getItem("ra_plus_vsync") === "1"; } catch (e) { return false; }
   }

   function fpsEnabled() {
      try { return localStorage.getItem("ra_plus_fps") === "1"; } catch (e) { return false; }
   }

   function startCore(core) {
      loading("Preparing RetroArch…", null);
      var factoryName = "libretro_" + core.id;

      initFS().then(function () {
         return download(coreBase(core.id) + "cores/" + core.id + "_libretro.wasm", "Downloading " + core.emu);
      }).then(function (wasm) {
         loading("Starting…", 1);
         window.__RA_SCRIPT_URL = coreBase(core.id) + "cores/" + core.id + "_libretro.js";
         var p = window[factoryName] ? Promise.resolve() : loadScript(window.__RA_SCRIPT_URL);
         return p.then(function () {
            if (!window[factoryName]) throw new Error(factoryName + " not found");
            return window[factoryName]({
               noInitialRun: true,
               canvas: canvas,
               wasmBinary: wasm,
               locateFile: function (path) { return coreBase(core.id) + "cores/" + path; },
               preRun: [function (mod) { mod.ENV.LIBRARY_PATH = RA_HOME + "/cores/" + core.id + "_libretro.core"; }],
               print: function (t) { console.log("stdout:", t); },
               printErr: function (t) { console.log("stderr:", t); },
               retroArchSend: function (msg) { this.EmscriptenSendCommand(msg); },
               retroArchRecv: function () { return this.EmscriptenReceiveCommandReply(); },
               /* [plus] Quit always returns to the launcher. Booting straight
                  into a core without a game left users stuck in "Load Core"
                  (and crashed some cores, e.g. PicoDrive). */
               retroArchExit: function () { relaunch(null); }
            });
         });
      }).then(function (mod) {
         Module = mod;
         window.Module = mod;
         var FS = mod.FS;
         var bfs = new BrowserFS.EmscriptenFS(FS, mod.PATH, mod.ERRNO_CODES);
         mkdirp(FS, "/home");
         FS.mount(bfs, { root: "/home" }, "/home");

         /* RetroArch expects core files to exist; the real code is the
            already loaded wasm module. */
         RA_CORES.forEach(function (c) {
            FS.writeFile(RA_HOME + "/cores/" + c.id + "_libretro.core", new Uint8Array());
         });

         mkdirp(FS, RA_HOME + "/userdata");
         var hasCfg = true;
         try { FS.stat(CFG_PATH); } catch (e) { hasCfg = false; }
         if (!hasCfg) FS.writeFile(CFG_PATH, DEFAULT_CFG);

         mkdirp(FS, SYS_DIR);
         mkdirp(FS, RA_HOME + "/userdata/saves");
         mkdirp(FS, RA_HOME + "/userdata/states");

         var content = "--menu";
         if (pendingRom) {
            /* streamed files can't live in the BrowserFS mount: the whole game
               (and the BIOS zips meant for the ROM dir) goes to CONTENT_DIR */
            var streamed = pendingRom.files.some(function (f) { return f.usb; });
            var romDir = streamed ? CONTENT_DIR : ROM_DIR;
            pendingRom.files.forEach(function (f) {
               (f.dirs || [ROM_DIR]).forEach(function (d) {
                  if (d === ROM_DIR) d = romDir;
                  mkdirp(FS, d);
                  if (f.usb) RAUsbFS.create(FS, d, f.name, f.usb.size, RAUsbFS.tizenReader(f.usb.path), mod.ERRNO_CODES);
                  else FS.writeFile(d + "/" + f.name, f.data);
               });
            });
            content = romDir + "/" + pendingRom.main;
            pendingRom = null;
         }

         /* [plus] Settings forced on every start (also for configs saved by
            older versions): BIOS folder, persistent saves, FPS counter. */
         var override = [
            'system_directory = "' + SYS_DIR + '"',
            'systemfiles_in_content_dir = "false"',
            'savefile_directory = "' + RA_HOME + '/userdata/saves"',
            'savestate_directory = "' + RA_HOME + '/userdata/states"'
         ];
         /* V-Sync off by default: on the TV it held 8/16-bit games and arcade below 60 fps */
         override.push('video_vsync = "' + (vsyncEnabled() ? "true" : "false") + '"');
         if (fpsEnabled() || /[?&]fps=1/.test(location.search))
            override.push('fps_show = "true"', 'framecount_show = "false"');
         FS.writeFile(OVERRIDE_CFG, override.join("\n") + "\n");

         loading(null);
         playing = true;
         document.body.classList.add("playing");
         canvas.focus();
         var args = ["-v", content, "-c", CFG_PATH, "--appendconfig", OVERRIDE_CFG];
         mod.callMain(args);
         announcePads();
      }).catch(function (err) {
         playing = false;
         document.body.classList.remove("playing");
         fail("Could not start " + core.emu, err);
      });
   }

   /* ------------------------------------------------------------------ */
   /* Screens                                                              */
   /* ------------------------------------------------------------------ */

   var selectedCore = null;

   function buildHome() {
      var grid = $("core-grid");
      RA_CORES.forEach(function (c) {
         var t = el("button", "tile", '<div class="sys">' + esc(c.name) + '</div><div class="emu">' + esc(c.emu) + "</div>");
         t.onclick = function () { openSource(c); };
         grid.appendChild(t);
      });
      $("btn-help").onclick = function () { showScreen("screen-help"); };
      $("btn-reset").onclick = resetSettings;
      var fpsBtn = $("btn-fps");
      function paintFps() { fpsBtn.textContent = "FPS counter: " + (fpsEnabled() ? "ON" : "OFF"); }
      fpsBtn.onclick = function () {
         try { localStorage.setItem("ra_plus_fps", fpsEnabled() ? "0" : "1"); } catch (e) { /* ignore */ }
         paintFps();
      };
      paintFps();
   }

   function resetSettings() {
      try { localStorage.removeItem("ra_net_url"); } catch (e) { /* ignore */ }
      if (!window.indexedDB) return;
      var req = indexedDB.deleteDatabase("RetroArch");
      req.onsuccess = function () { alert("Settings and saves deleted."); };
      req.onerror = function () { alert("Could not delete."); };
   }

   function openSource(core) {
      selectedCore = core;
      $("source-title").textContent = core.name + " — " + core.emu;
      var list = $("source-list");
      list.innerHTML = "";

      function add(label, meta, fn) {
         var b = el("button", "item", "<span>" + esc(label) + "</span><span class=\"meta\">" + esc(meta || "") + "</span>");
         b.onclick = fn;
         list.appendChild(b);
      }

      if (usbAvailable()) add("Load ROM from USB drive", "", browseUsbRoot);
      var net = savedNetUrl();
      if (net) add("Load ROM from network folder", net, function () { browseHttp(net); });
      add(net ? "Change network folder address" : "Load ROM from network folder", "HTTP", function () {
         $("url-input").value = net || "http://";
         showScreen("screen-url");
      });
      add("Open RetroArch menu", "without a ROM", function () { startCore(core); });
      showScreen("screen-source");
   }

   /* ---- File browser (shared by USB and HTTP) ---- */

   function matchesCore(name) {
      var ext = name.split(".").pop().toLowerCase();
      return ext === "zip" || ext === "7z" || selectedCore.ext.indexOf(ext) >= 0;
   }

   /* entries: [{ name, dir: bool, size, open: fn }] */
   function showBrowser(title, path, entries, push) {
      $("browser-title").textContent = title;
      $("browser-path").textContent = path;
      var list = $("browser-list");
      list.innerHTML = "";
      entries.sort(function (a, b) {
         if (a.dir !== b.dir) return a.dir ? -1 : 1;
         return a.name.localeCompare(b.name);
      });
      var shown = 0;
      entries.forEach(function (en) {
         if (!en.dir && !matchesCore(en.name)) return;
         shown++;
         var b = el("button", "item", "<span>" + (en.dir ? "📁 " : "") + esc(en.name) + "</span><span class=\"meta\">" + (en.dir ? "" : fmtSize(en.size)) + "</span>");
         b.onclick = en.open;
         list.appendChild(b);
      });
      if (!shown) list.appendChild(el("div", "muted", "No " + esc(selectedCore.name) + " files in this folder."));
      showScreen("screen-browser", push);
   }

   /* extras: [{ name, data, dirs }] - BIOS files and multi-file companions */
   function playRom(name, data, extras, usb) {
      var files = [{ name: name, data: data, usb: usb || null }].concat(extras || []);
      pendingRom = { main: name, files: files };
      startCore(selectedCore);
   }

   /* ---- [plus] BIOS and multi-file games ---- */

   function lower(s) { return String(s).toLowerCase(); }
   function extOf(name) { return lower(name.split(".").pop()); }

   /* Where a BIOS file must be visible: zips (neogeo.zip, parent ROM sets)
      next to the game for the arcade cores, everything else in system/. */
   function biosDirs(name) {
      var e = extOf(name);
      if (e === "zip" || e === "7z")
         return [SYS_DIR, SYS_DIR + "/fbneo", SYS_DIR + "/mame2003-plus", ROM_DIR];
      return [SYS_DIR];
   }

   /* Names of the other files a disc image needs (cue -> bin, m3u -> cue...). */
   function companionNames(name, data, siblings) {
      var e = extOf(name);
      var out = [];
      var text = "";
      if (e === "cue" || e === "m3u" || e === "gdi") {
         try { text = new TextDecoder("utf-8").decode(data); } catch (err) { text = ""; }
      }
      if (e === "cue") {
         text.replace(/FILE\s+"([^"]+)"/gi, function (m, f) { out.push(f); return m; });
         text.replace(/FILE\s+([^\s"]+)\s+(BINARY|MOTOROLA|WAVE|MP3|AIFF)/gi, function (m, f) { out.push(f); return m; });
      } else if (e === "m3u") {
         text.split(/\r?\n/).forEach(function (l) {
            l = l.trim();
            if (l && l.charAt(0) !== "#") out.push(l);
         });
      } else if (e === "ccd") {
         var base = lower(name.replace(/\.[^.]+$/, ""));
         siblings.forEach(function (s) {
            var sb = lower(s.replace(/\.[^.]+$/, ""));
            if (sb === base && s !== name && /^(img|sub)$/.test(extOf(s))) out.push(s);
         });
      }
      /* keep only plain file names that exist in the same folder */
      var byLower = {};
      siblings.forEach(function (s) { byLower[lower(s)] = s; });
      var seen = {};
      return out.map(function (n) { return n.split(/[\\/]/).pop(); })
         .map(function (n) { return byLower[lower(n)]; })
         .filter(function (n) { if (!n || n === name || seen[n]) return false; seen[n] = true; return true; });
   }

   function isTextList(name) { return /^(cue|m3u|gdi)$/.test(extOf(name)); }

   /* ---- USB (Tizen filesystem API, only inside the .wgt) ---- */

   function usbAvailable() {
      return hasTizen && !!tizen.filesystem;
   }

   function browseUsbRoot() {
      tizen.filesystem.listStorages(function (storages) {
         var usb = storages.filter(function (s) { return s.type === "EXTERNAL" && s.state === "MOUNTED"; });
         if (!usb.length) { fail("No USB drive found"); return; }
         if (usb.length === 1) { browseUsb(usb[0].label, true); return; }
         showBrowser("USB", "", usb.map(function (s) {
            return { name: s.label, dir: true, open: function () { browseUsb(s.label, true); } };
         }), true);
      }, function (e) { fail("Could not list USB drives", e); });
   }

   function browseUsb(path, push) {
      tizen.filesystem.resolve(path, function (dir) {
         dir.listFiles(function (files) {
            var entries = files.filter(function (f) { return f.name.charAt(0) !== "."; }).map(function (f) {
               return {
                  name: f.name,
                  dir: f.isDirectory,
                  size: f.fileSize,
                  open: f.isDirectory
                     ? function () { browseUsb(path + "/" + f.name); }
                     : function () { readUsbFile(f, path); }
               };
            });
            showBrowser("USB", path, entries, push);
         }, function (e) { fail("Could not read folder", e); });
      }, function (e) { fail("Could not open folder: " + path, e); }, "r");
   }

   function readUsbBytes(f) {
      return new Promise(function (resolve, reject) {
         setTimeout(function () {
            try {
               /* Tizen 5+ API: returns a Uint8Array directly. */
               if (tizen.filesystem.openFile) {
                  var h = tizen.filesystem.openFile(f.fullPath, "r");
                  var data = h.readData();
                  h.close();
                  resolve(data);
                  return;
               }
            } catch (e) { log("openFile failed, falling back", e); }
            f.openStream("r", function (stream) {
               try {
                  var bytes = stream.readBytes(f.fileSize);
                  stream.close();
                  resolve(new Uint8Array(bytes));
               } catch (e) { reject(e); }
            }, reject);
         }, 30);
      });
   }

   /* Lists a folder; resolves to [] when it doesn't exist. */
   function listUsb(path) {
      return new Promise(function (resolve) {
         tizen.filesystem.resolve(path, function (dir) {
            dir.listFiles(function (files) { resolve(files || []); }, function () { resolve([]); });
         }, function () { resolve([]); }, "r");
      });
   }

   /* Every file of /bios (or /system) at the root of the drive, plus one
      level of sub-folders (e.g. bios/fbneo/), sizes capped. */
   function collectUsbBios(root) {
      var out = [];
      var total = 0;
      function take(f, sub) {
         if (f.isDirectory || f.name.charAt(0) === "." || f.fileSize > BIOS_MAX_BYTES) return Promise.resolve();
         if (total + f.fileSize > 3 * BIOS_MAX_BYTES) return Promise.resolve();
         total += f.fileSize;
         loading("Loading BIOS " + f.name + "…", null);
         return readUsbBytes(f).then(function (data) {
            var dirs = sub ? [SYS_DIR + "/" + sub] : biosDirs(f.name);
            if (sub && /^(zip|7z)$/.test(extOf(f.name))) dirs.push(ROM_DIR);
            out.push({ name: f.name, data: data, dirs: dirs });
         }, function (e) { log("BIOS read failed", f.name, e); });
      }
      return listUsb(root).then(function (top) {
         var biosFolders = top.filter(function (f) {
            return f.isDirectory && BIOS_DIRS.indexOf(lower(f.name)) >= 0;
         });
         return biosFolders.reduce(function (chain, folder) {
            return chain.then(function () {
               var base = root + "/" + folder.name;
               return listUsb(base).then(function (files) {
                  return files.reduce(function (c2, f) {
                     return c2.then(function () {
                        if (!f.isDirectory) return take(f, "");
                        return listUsb(base + "/" + f.name).then(function (inner) {
                           return inner.reduce(function (c3, g) {
                              return c3.then(function () { return take(g, f.name); });
                           }, Promise.resolve());
                        });
                     });
                  }, Promise.resolve());
               });
            });
         }, Promise.resolve());
      }).then(function () { return out; });
   }

   /* big, non-text game files are read on demand from the drive */
   function streamable(f) {
      return f.fileSize >= USB_STREAM_MIN && !isTextList(f.name) && window.RAUsbFS &&
         hasTizen && tizen.filesystem && typeof tizen.filesystem.openFile === "function";
   }

   function readUsbFile(f, folder) {
      loading("Reading " + f.name + "…", null);
      var root = (folder || "").split("/")[0] || folder;
      var extras = [];
      var mainUsb = streamable(f) ? { path: f.fullPath, size: f.fileSize } : null;
      (mainUsb ? Promise.resolve(new Uint8Array(0)) : readUsbBytes(f)).then(function (data) {
         return listUsb(folder).then(function (siblings) {
            var sibNames = siblings.map(function (s) { return s.name; });
            var names = companionNames(f.name, data, sibNames);
            /* queue, so that m3u -> cue -> bin is followed too */
            function next(i) {
               if (i >= names.length) return Promise.resolve();
               var n = names[i];
               var sf = siblings.filter(function (s) { return s.name === n; })[0];
               if (!sf) return next(i + 1);
               if (streamable(sf)) {
                  extras.push({ name: n, usb: { path: sf.fullPath, size: sf.fileSize } });
                  return next(i + 1);
               }
               loading("Reading " + n + "…", null);
               return readUsbBytes(sf).then(function (d) {
                  extras.push({ name: n, data: d });
                  if (isTextList(n)) {
                     companionNames(n, d, sibNames).forEach(function (n2) {
                        if (n2 !== f.name && names.indexOf(n2) < 0) names.push(n2);
                     });
                  }
                  return next(i + 1);
               });
            }
            return next(0);
         }).then(function () {
            return collectUsbBios(root);
         }).then(function (bios) {
            playRom(f.name, data, extras.concat(bios), mainUsb);
         });
      }).catch(function (e) { fail("Could not read file", e); });
   }

   /* ---- HTTP folder (directory listing of any static web server) ---- */

   function savedNetUrl() {
      try { return localStorage.getItem("ra_net_url") || ""; } catch (e) { return ""; }
   }

   $("btn-url-ok").onclick = function () {
      var url = $("url-input").value.trim();
      if (!/^https?:\/\//.test(url)) url = "http://" + url;
      if (url.charAt(url.length - 1) !== "/") url += "/";
      try { localStorage.setItem("ra_net_url", url); } catch (e) { /* ignore */ }
      browseHttp(url);
   };

   /* Directory listing -> [{ name, dir, abs }] */
   function parseListing(html, url) {
      var doc = new DOMParser().parseFromString(html, "text/html");
      var seen = {};
      var out = [];
      [].forEach.call(doc.querySelectorAll("a[href]"), function (a) {
         var href = a.getAttribute("href");
         if (!href || href.charAt(0) === "?" || href.charAt(0) === "#" || /^(\.\.\/?|\/)$/.test(href)) return;
         var abs;
         try { abs = new URL(href, url).href; } catch (e) { return; }
         if (abs.indexOf(url) !== 0 || abs === url || seen[abs]) return;
         seen[abs] = true;
         var dir = abs.charAt(abs.length - 1) === "/";
         var name = decodeURIComponent(abs.slice(url.length).replace(/\/$/, ""));
         if (name.indexOf("/") >= 0) return;
         out.push({ name: name, dir: dir, abs: abs });
      });
      return out;
   }

   function listHttp(url) {
      return downloadText(url).then(function (html) { return parseListing(html, url); }, function () { return []; });
   }

   /* bios/ (or system/) at the root of the network folder, one sub-level. */
   function collectHttpBios(root) {
      var out = [];
      function take(en, sub) {
         return download(en.abs, "Loading BIOS " + en.name).then(function (buf) {
            if (buf.byteLength > BIOS_MAX_BYTES) return;
            var dirs = sub ? [SYS_DIR + "/" + sub] : biosDirs(en.name);
            if (sub && /^(zip|7z)$/.test(extOf(en.name))) dirs.push(ROM_DIR);
            out.push({ name: en.name, data: new Uint8Array(buf), dirs: dirs });
         }, function (e) { log("BIOS download failed", en.name, e); });
      }
      return listHttp(root).then(function (top) {
         return top.filter(function (t) { return t.dir && BIOS_DIRS.indexOf(lower(t.name)) >= 0; })
            .reduce(function (chain, folder) {
               return chain.then(function () {
                  return listHttp(folder.abs).then(function (files) {
                     return files.reduce(function (c2, en) {
                        return c2.then(function () {
                           if (!en.dir) return take(en, "");
                           return listHttp(en.abs).then(function (inner) {
                              return inner.filter(function (g) { return !g.dir; }).reduce(function (c3, g) {
                                 return c3.then(function () { return take(g, en.name); });
                              }, Promise.resolve());
                           });
                        });
                     }, Promise.resolve());
                  });
               });
            }, Promise.resolve());
      }).then(function () { return out; });
   }

   function playHttpFile(en, listing) {
      var extras = [];
      download(en.abs, "Downloading " + en.name).then(function (buf) {
         var data = new Uint8Array(buf);
         var sibNames = listing.filter(function (s) { return !s.dir; }).map(function (s) { return s.name; });
         var names = companionNames(en.name, data, sibNames);
         function next(i) {
            if (i >= names.length) return Promise.resolve();
            var s = listing.filter(function (x) { return x.name === names[i]; })[0];
            if (!s) return next(i + 1);
            return download(s.abs, "Downloading " + s.name).then(function (b) {
               var d = new Uint8Array(b);
               extras.push({ name: s.name, data: d });
               if (isTextList(s.name)) {
                  companionNames(s.name, d, sibNames).forEach(function (n2) {
                     if (n2 !== en.name && names.indexOf(n2) < 0) names.push(n2);
                  });
               }
               return next(i + 1);
            });
         }
         return next(0).then(function () {
            return collectHttpBios(savedNetUrl() || en.abs.replace(/[^/]*$/, ""));
         }).then(function (bios) {
            playRom(en.name, data, extras.concat(bios));
         });
      }).catch(function (e) { fail("Download failed", e); });
   }

   function browseHttp(url, push) {
      loading("Connecting…", null);
      downloadText(url).then(function (html) {
         loading(null);
         var listing = parseListing(html, url);
         var entries = listing.map(function (en) {
            return {
               name: en.name,
               dir: en.dir,
               open: en.dir
                  ? function () { browseHttp(en.abs); }
                  : function () { playHttpFile(en, listing); }
            };
         });
         showBrowser("Network folder", url, entries, push);
      }).catch(function (e) {
         fail("Could not connect to network folder (" + url + ")", e);
      });
   }

   /* ---- Phone link (TizenBrew service in tizenbrew/service.js) ---- */

   var SERVICE = "http://127.0.0.1:8085/";

   function getJSON(url) {
      return downloadText(url).then(function (t) { return JSON.parse(t); });
   }

   function showQr(url) {
      var qr = qrcode(0, "M");
      qr.addData(url);
      qr.make();
      $("qr").innerHTML = qr.createSvgTag({ cellSize: 5, margin: 3, scalable: true });
      $("phone-url").textContent = url;
      $("phone-panel").style.display = "flex";
   }

   function receiveFromPhone(p) {
      var done = function () { return downloadText(SERVICE + "api/done/" + p.id); };
      var core = RA_CORES.filter(function (c) { return c.id === p.core; })[0];
      if (!core) { fail("Unknown system: " + p.core); return done().catch(function () {}); }
      selectedCore = core;
      var files = [];
      return p.files.reduce(function (chain, f, i) {
         return chain.then(function () {
            return download(SERVICE + "api/rom/" + p.id + "/" + i, "Receiving from phone: " + f.name).then(function (buf) {
               files.push({ name: f.name, data: new Uint8Array(buf) });
            });
         });
      }, Promise.resolve()).then(done).then(function () {
         pendingRom = { main: p.main, files: files };
         startCore(core);
      }).catch(function (e) {
         fail("Could not receive from phone", e);
         return done().catch(function () {}); /* don't retry the same upload forever */
      });
   }

   /* The service only exists when running as a TizenBrew module; elsewhere
      the first request fails and the QR panel just stays hidden. */
   function pollPhone(delay) {
      setTimeout(function () {
         getJSON(SERVICE + "api/pending").then(function (p) {
            if (!p || loadingActive) { pollPhone(1000); return; }
            if (playing) {
               /* A new game while one is running: restart the page, the
                  pending game is picked up again after the reload. */
               location.reload();
               return;
            }
            receiveFromPhone(p).then(function () { pollPhone(1000); });
         }, function () { pollPhone(5000); });
      }, delay);
   }

   function initPhoneLink() {
      if (location.protocol === "https:") return; /* mixed content */
      getJSON(SERVICE + "api/info").then(function (info) {
         showQr(info.url);
         pollPhone(0);
      }, function () {
         /* TizenBrew starts the service asynchronously; retry a few times */
         initPhoneLink.tries = (initPhoneLink.tries || 0) + 1;
         if (initPhoneLink.tries < 6) setTimeout(initPhoneLink, 2000);
      });
   }

   /* ------------------------------------------------------------------ */
   /* Boot                                                                 */
   /* ------------------------------------------------------------------ */

   /* Desktop: "... Chrome/120.0.0.0 ...". Samsung TVs omit "Chrome/":
      "... Tizen 9.0) AppleWebKit/537.36 (KHTML, like Gecko) 120.0.6099.5/9.0 TV Safari/537.36" */
   (function () {
      var ua = navigator.userAgent;
      var tizenVer = (/Tizen ([\d.]+)/.exec(ua) || [])[1];
      var chromium = (/Chrome\/(\d+)/.exec(ua) || /\) (\d+)\.\d+\.\d+\.\d+\//.exec(ua) || [])[1];
      $("subtitle").textContent = "Samsung Tizen TV · " +
         (tizenVer ? "Tizen " + tizenVer : (hasTizen ? "Tizen" : "browser")) +
         " · " + (chromium ? "Chromium " + chromium : ua);
   })();

   /* [plus] API for library.js (console channels, cover flow, covers) */
   window.RAPlus = {
      KEY: KEY,
      cores: RA_CORES,
      el: el, esc: esc, fmtSize: fmtSize, log: log,
      loading: loading, fail: fail,
      download: download, downloadText: downloadText,
      showScreen: showScreen, goBack: goBack, backTo: backTo, setFocus: setFocus, focusFirst: focusFirst,
      moveFocus: moveFocus,
      currentScreen: function () { return currentScreen; },
      usbAvailable: usbAvailable, listUsb: listUsb, readUsbBytes: readUsbBytes,
      isPlaying: function () { return playing; },
      openSource: function (core) { openSource(core); },
      exitApp: exitApp,
      resetSettings: resetSettings,
      vsync: function (on) {
         if (on === undefined) return vsyncEnabled();
         try { localStorage.setItem("ra_plus_vsync", on ? "1" : "0"); } catch (e) { /* ignore */ }
         return on;
      },
      fps: function (on) {
         if (on === undefined) return fpsEnabled();
         try { localStorage.setItem("ra_plus_fps", on ? "1" : "0"); } catch (e) { /* ignore */ }
         return on;
      },
      playUsbFile: function (core, file, folder) { selectedCore = core; readUsbFile(file, folder); }
   };

   buildHome();
   if (window.RAPlusUI && RAPlusUI.init) {
      try { RAPlusUI.init(); } catch (e) { log("library init failed", e); }
   }
   initPhoneLink();
   /* [plus] main screen: game library of the last console (Arcade the first time) */
   if (window.RAPlusUI && RAPlusUI.start) {
      try { RAPlusUI.start(); } catch (e) { log("library start failed", e); showScreen("screen-home", false); }
   } else showScreen("screen-home", false);

   /* A core switch from RetroArch's own menu reloads the page into it. */
   var bootCore = null;
   try { bootCore = sessionStorage.getItem("ra_boot_core"); sessionStorage.removeItem("ra_boot_core"); } catch (e) { /* ignore */ }
   if (bootCore) {
      var c = RA_CORES.filter(function (x) { return x.id === bootCore; })[0];
      if (c) { selectedCore = c; startCore(c); }
   }
})();
