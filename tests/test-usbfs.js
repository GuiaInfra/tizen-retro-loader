// Teste do app/usbfs.js com o sistema de arquivos real do Emscripten: o SQLite (C) do
// sql.js abre um banco que só existe "no pendrive" e é lido por partes, como um núcleo
// lê a faixa de um CD. Precisa do sql.js no NODE_PATH (npm install sql.js), igual ao jsdom.
//   NODE_PATH=".../node_modules" node tests/test-usbfs.js
const fs = require("fs");
const path = require("path");
const os = require("os");
// o build de depuração do sql.js tem o FS completo; só falta exportá-lo
const dist = path.dirname(require.resolve("sql.js/dist/sql-wasm-debug.js"));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "usbfs-"));
fs.copyFileSync(path.join(dist, "sql-wasm-debug.wasm"), path.join(tmp, "sql-wasm-debug.wasm"));
const src = fs.readFileSync(path.join(dist, "sql-wasm-debug.js"), "utf8");
if (!src.includes("FS.staticInit();")) throw new Error("versão do sql.js não reconhecida");
fs.writeFileSync(path.join(tmp, "sql.js"), src.replace("FS.staticInit();",
  'FS.staticInit(); Module["FS"] = FS; Module["ERRNO_CODES"] = ERRNO_CODES; Module["heap32"] = function () { return HEAP32; };'));
global.window = {};
require(path.join(__dirname, "..", "app", "usbfs.js"));
const U = window.RAUsbFS;
let fails = 0;
const check = (l, c, x) => { console.log((c ? "PASS " : "FAIL ") + l + (x !== undefined ? " -> " + JSON.stringify(x) : "")); if (!c) fails++; };
require(path.join(tmp, "sql.js"))({ locateFile: f => path.join(tmp, f) }).then(S => {
  const FS = S.FS;
  // banco de 3 MB criado em memória e "gravado no pendrive"
  const db0 = new S.Database();
  db0.run("CREATE TABLE t(i INTEGER, s TEXT)");
  const st = db0.prepare("INSERT INTO t VALUES (?, ?)");
  for (let i = 0; i < 30000; i++) st.run([i, "linha " + i + " " + "x".repeat(60)]);
  st.free();
  const usb = Buffer.from(db0.export());
  db0.close();
  let calls = 0, maxLen = 0, bytesRead = 0;
  const readAt = (pos, len) => { calls++; maxLen = Math.max(maxLen, len); const b = usb.subarray(pos, pos + len); bytesRead += b.length; return new Uint8Array(b); };
  FS.mkdir("/content");
  U.create(FS, "/content", "jogo.db", usb.length, readAt, S.ERRNO_CODES);
  check("tamanho pelo stat", FS.stat("/content/jogo.db").size === usb.length, FS.stat("/content/jogo.db").size);
  // leitura com seek em posições arbitrárias, como um núcleo de CD
  const fd = FS.open("/content/jogo.db", "r");
  const buf = new Uint8Array(2352);
  let ok = true;
  for (const pos of [0, 2352 * 100, usb.length - 1000, 777777, 3]) {
    const n = FS.read(fd, buf, 0, 2352, pos);
    const exp = usb.subarray(pos, pos + 2352);
    if (n !== exp.length || Buffer.compare(Buffer.from(buf.subarray(0, n)), exp) !== 0) ok = false;
  }
  check("leituras com seek batem byte a byte", ok);
  check("fim do arquivo devolve 0", FS.read(fd, buf, 0, 10, usb.length) === 0);
  let threw = false; try { FS.write(fd, buf, 0, 1, 0); } catch (e) { threw = true; }
  check("arquivo só de leitura", threw);
  FS.close(fd);
  // o próprio SQLite (código C) lendo o arquivo via read()/lseek()
  calls = 0; bytesRead = 0;
  const open = S.cwrap("sqlite3_open", "number", ["string", "number"]);
  const pp = S._malloc(4);
  const rc = open("/content/jogo.db", pp);
  const handle = S.heap32()[pp >> 2];
  check("sqlite3_open no arquivo do pendrive", rc === 0, rc);
  const db = Object.create(S.Database.prototype); db.db = handle; db.statements = {}; db.functions = {}; db.filename = "/content/jogo.db";
  const r = db.exec("SELECT count(*), sum(i), max(s) FROM t");
  check("consulta lê os dados certos", r[0].values[0][0] === 30000 && r[0].values[0][1] === 449985000, r[0].values[0].slice(0, 2));
  check("leitura por blocos (não o arquivo todo de uma vez)", maxLen <= U.BLOCK && calls > 1, { calls, maxLen, bytesRead, size: usb.length });
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  process.exit(fails ? 1 : 0);
});
