// Teste da ferramenta tools/preparar-pendrive: monta uma pasta parecida com a do
// usuário (zips de console, pacote 7z, arcade, BIOS soltas, CD com faixas, lixo),
// roda em simulação e de verdade, e confere a estrutura final do pendrive.
// Precisa do 7-Zip no PATH (7z). DATs e capas vêm de tests/fixtures (sem rede).
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, "fixtures");
const TOOL = path.join(HERE, "..", "tools", "preparar-pendrive", "preparar.mjs");
let fails = 0;
const check = (label, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + label + (extra !== undefined ? "  -> " + JSON.stringify(extra) : "")); if (!cond) fails++; };

const work = fs.mkdtempSync(path.join(os.tmpdir(), "test-preparar-"));
const dest = path.join(work, "Emuladores");
const dats = path.join(work, "dats");
const put = (rel, data) => { const p = path.join(dest, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); return p; };
const bytes = (n, seed) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 31 + seed) & 255));
const crcOf = b => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; } return ((~c) >>> 0).toString(16).toUpperCase().padStart(8, "0"); };
const md5 = b => crypto.createHash("md5").update(b).digest("hex");
function pack(archiveRel, files) {   /* files: { nome: Buffer } */
  const tmp = fs.mkdtempSync(path.join(work, "p"));
  for (const [n, b] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(tmp, n)), { recursive: true }); fs.writeFileSync(path.join(tmp, n), b); }
  const out = path.join(dest, archiveRel);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const r = spawnSync("7z", ["a", "-bd", "-y", out, "."], { cwd: tmp });
  if (r.status !== 0) throw new Error("7z falhou");
}

// ---------- DATs ----------
fs.mkdirSync(dats);
for (const f of ["Sega - Master System - Mark III.dat", "FBNeo - Arcade Games.dat"]) fs.copyFileSync(path.join(FIX, f), path.join(dats, f));
const ken = bytes(4000, 20);   /* jogo de teste com CRC conhecido na DAT do Master System */
fs.appendFileSync(path.join(dats, "Sega - Master System - Mark III.dat"), `\ngame (\n\tname "Kenseiden (Brazil) (Teste)"\n\trom ( name "Kenseiden (Brazil) (Teste).sms" size 4000 crc ${crcOf(ken)} )\n)\n`);
const t1 = bytes(4096, 1), t2 = bytes(2048, 2);
fs.writeFileSync(path.join(dats, "Sony - PlayStation.dat"), `clrmamepro (\n\tname "Sony - PlayStation"\n)\n\ngame (\n\tname "Castle Test (USA)"\n\trom ( name "Castle Test (USA).cue" size 10 crc 00000000 )\n\trom ( name "Castle Test (USA) (Track 1).bin" size 4096 crc ${crcOf(t1)} )\n\trom ( name "Castle Test (USA) (Track 2).bin" size 2048 crc ${crcOf(t2)} )\n)\n\ngame (\n\tname "Constructor (Europe)"\n\trom ( name "Constructor (Europe).cue" size 10 crc 11111111 )\n)\n`);
fs.writeFileSync(path.join(dats, "Sega - Mega-CD - Sega CD.dat"), `clrmamepro (\n\tname "Sega - Mega-CD - Sega CD"\n)\n\ngame (\n\tname "Sonic Test CD (USA)"\n\trom ( name "Sonic Test CD (USA).cue" size 10 crc 22222222 )\n\trom ( name "Sonic Test CD (USA).bin" size 3000 crc ${crcOf(bytes(3000, 21))} )\n)\n`);
const biosA = bytes(1024, 3), biosB = bytes(1024, 4), fds = bytes(8192, 24);
fs.writeFileSync(path.join(dats, "System.dat"), `clrmamepro (\n\tname "System"\n)\ngame (\n\tname "System"\n\tcomment "Sony - PlayStation"\n\trom ( name scph1001.bin size 1024 crc ${crcOf(biosA)} md5 ${md5(biosA)} )\n\trom ( name scph5000.bin size 1024 crc ${crcOf(biosB)} md5 ${md5(biosB)} )\n\tcomment "Nintendo - Famicom Disk System"\n\trom ( name disksys.rom size 8192 crc ${crcOf(fds)} md5 ${md5(fds)} )\n)\n`);

// ---------- pasta de entrada ----------
fs.mkdirSync(dest);
pack("Master System/Kenseiden.zip", { "kenseidn.sms": ken });
pack("Master System/Golden Axe Warrior.zip", { "gaw.sms": bytes(3000, 5) });
pack("Master System #ROMS.7z", { "Alex Kidd.sms": bytes(2000, 6), "leia.txt": Buffer.from("x") });
pack("NeoGeo/mslug.zip", { "201-p1.p1": bytes(100, 7), "201-c1.c1": bytes(100, 8) });
/* como o download do archive.org: neogeo_bios.zip > neogeo_bios.zip > neogeo.zip */
pack("x/neogeo.zip", { "000-lo.lo": bytes(64, 9), "sfix.sfix": bytes(64, 10), "sp-s2.sp1": bytes(64, 11) });
pack("x/neogeo_bios.zip", { "neogeo.zip": fs.readFileSync(path.join(dest, "x/neogeo.zip")) });
pack("NeoGeo/neogeo_bios.zip", { "neogeo_bios.zip": fs.readFileSync(path.join(dest, "x/neogeo_bios.zip")), "neogeo_bios_files.xml": Buffer.from("<x/>") });
fs.rmSync(path.join(dest, "x"), { recursive: true });
pack("NeoGeo/mslug6.zip", { "ax3001f01.bin": bytes(4, 16), "ax3001m01.mrom1": bytes(300, 17) });   /* Atomiswave */
pack("Mega Drive/columns.zip", { "columns.bin": bytes(1500, 18) });                                  /* nome curto de arcade, mas é MD */
pack("PS1/Castle.7z", { "Castle.cue": Buffer.from('FILE "Castle 1.bin" BINARY\r\n  TRACK 01 MODE2/2352\r\nFILE "Castle 2.bin" BINARY\r\n  TRACK 02 AUDIO\r\n'), "Castle 1.bin": t1, "Castle 2.bin": t2 });
put("PS1/biosdl/SCPH-1001.bin", biosA);
put("PS1/biosdl/SCPH-5000.bin", biosB);
put("PS1/biosdl/x_archive.torrent", Buffer.from("t"));
put("Sega 32X/Bios/[BIOS] 32X M68000 (USA).bin", bytes(256, 12));
const fz = bytes(5000, 13);
put("Nintendo 64/F-Zero X/F-Zero X (USA).z64", fz);
pack("Nintendo 64/F-Zero X.zip", { "F-Zero X (USA).z64": fz });
pack("Nintendo 64-DD #ROMS.7z", { "jogo.ndd": bytes(500, 14) });
put("_entrada/qwzx.gg", bytes(700, 15));
put("estranho.xyz", Buffer.from("?"));
{ const iso = Buffer.alloc(40000); iso.write("\x01CD001\x01\x00PSP GAME", 32768, "latin1"); put("PS1/God of War.iso", iso); }   /* PSP em pasta de PS1 */
/* CD do Sega CD sem pista no nome: achado pelo CRC na DAT do Sega CD */
const sc = bytes(3000, 21);
pack("_entrada/Sonic.7z", { "sonic.cue": Buffer.from('FILE "sonic.bin" BINARY\r\n  TRACK 01 MODE1/2352\r\n'), "sonic.bin": sc });
put("_entrada/sem-console.bin", bytes(900, 19));
pack("_entrada/OpenEmu BIOS Pack.zip", { "DISKSYS.ROM": fds, "exec.bin": bytes(8192, 25) });   /* FDS útil + Intellivision */
pack("_entrada/Misto.zip", { "x.bin": bytes(901, 26) });                                         /* indeciso dentro de pacote */   /* .bin com CRC desconhecido e sem pista: indeciso */

// ---------- capas: só existe a do Kenseiden ----------
const cover = fs.readFileSync(path.join(FIX, "cover.png"));
const srv = http.createServer((q, r) => {
  const ok = decodeURIComponent(q.url).includes("Sega_-_Master_System_-_Mark_III/master/Named_Boxarts/Kenseiden");
  r.writeHead(ok ? 200 : 404); r.end(ok && q.method !== "HEAD" ? cover : undefined);
});
await new Promise(r => srv.listen(0, r));
const base = `http://127.0.0.1:${srv.address().port}/`;
const tree = d => { const out = []; (function w(x, rel) { if (!fs.existsSync(x)) return; for (const e of fs.readdirSync(x, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) { const r = rel ? rel + "/" + e.name : e.name; if (e.isDirectory()) w(path.join(x, e.name), r); else out.push(r); } })(d, ""); return out; };
const runAsync = (...a) => new Promise(res => { const p = require_spawn(a); let out = ""; p.stdout.on("data", d => out += d); p.stderr.on("data", d => out += d); p.on("close", code => res({ status: code, stdout: out })); });
import { spawn } from "node:child_process";
function require_spawn(a) { return spawn(process.execPath, [TOOL, dest, `--dat-dir=${dats}`, `--thumb-base=${base}`, "--lixeira=mover", "--espera=0", ...a]); }

// ---------- 1) simulação: nada muda ----------
const before = tree(dest);
const sim = await runAsync("--simular");
check("simulação terminou", sim.status === 0, sim.stdout.slice(-400));
const afterSim = tree(dest).filter(f => f !== "relatorio-simulacao.txt");
check("simulação não alterou a pasta", JSON.stringify(before) === JSON.stringify(afterSim));
check("simulação previu a capa do Kenseiden", /Capas: 1/.test(sim.stdout), sim.stdout.match(/Capas.*/)?.[0]);

// ---------- 2) execução real ----------
const res = await runAsync();
check("execução terminou", res.status === 0, res.stdout.slice(-600));
const t = tree(dest);
const has = f => t.includes(f);
const sms = t.filter(f => f.startsWith("roms/sms/"));
check("Kenseiden identificado por CRC e renomeado", sms.some(f => /^roms\/sms\/Kenseiden \(.*\)\.sms$/.test(f)), sms);
check("SMS sem CRC na DAT mantém o nome", has("roms/sms/gaw.sms") && has("roms/sms/Alex Kidd.sms"), sms);
check("arcade Neo Geo intacto com nome curto", has("roms/neogeo/mslug.zip"));
check("neogeo_bios.zip aninhado -> bios/neogeo.zip", has("bios/neogeo.zip"), t.filter(f => /neogeo/i.test(f)));
check("Atomiswave (mslug6) incompatível: Lixeira", !t.some(f => /mslug6/.test(f)) && tree(dest + "_originais").includes("NeoGeo/mslug6.zip"));
check("zip de MD com nome de arcade é extraído", has("roms/md/columns.bin"), t.filter(f => /columns/.test(f)));
check("BIOS PS1 validada e renomeada", has("bios/scph1001.bin"));
check("BIOS PS1 não usada fora do pendrive", !t.some(f => /scph5000|SCPH-5000/i.test(f)));
const castle = t.filter(f => f.startsWith("roms/psx/"));
check("CD identificado pela Redump e renomeado", ["roms/psx/Castle Test (USA)/Castle Test (USA).cue", "roms/psx/Castle Test (USA)/Castle Test (USA) (Track 1).bin", "roms/psx/Castle Test (USA)/Castle Test (USA) (Track 2).bin"].every(has), castle);
const cue = fs.readFileSync(path.join(dest, "roms/psx/Castle Test (USA)/Castle Test (USA).cue"), "utf8");
check("CD do Sega CD sem pista identificado pelo CRC", has("roms/segacd/Sonic Test CD (USA)/Sonic Test CD (USA).bin"), t.filter(f => /segacd|sonic/i.test(f)));
check(".cue reescrito com os novos nomes", cue.includes('FILE "Castle Test (USA) (Track 1).bin"') && cue.includes('FILE "Castle Test (USA) (Track 2).bin"') && !cue.includes("Castle 1.bin"));
check("N64 duplicado vira um só", t.filter(f => f.startsWith("roms/n64/")).length === 1, t.filter(f => f.startsWith("roms/n64/")));
check("_entrada processada (gg)", has("roms/gg/qwzx.gg") && fs.readdirSync(path.join(dest, "_entrada")).length === 0);
check("pacote 64DD incompatível: Lixeira", !t.some(f => /64-DD/.test(f)) && tree(dest + "_originais").includes("Nintendo 64-DD #ROMS.7z"));
check("ISO de PSP vai para _revisar, não para roms/psx", has("_revisar/PS1/God of War.iso") && !t.some(f => /God of War/.test(f) && f.startsWith("roms/")));
check("indeciso vai para _revisar", has("_revisar/_entrada/sem-console.bin"));
check("BIOS do FDS validada e renomeada", has("bios/disksys.rom"));
check("BIOS de sistema não suportado: Lixeira, pacote não fica na _entrada", !t.some(f => /exec\.bin|OpenEmu/.test(f)) && tree(dest + "_originais").includes("_entrada/OpenEmu BIOS Pack.zip"), tree(dest + "_originais").filter(f => /OpenEmu/.test(f)));
check("pacote com item indeciso vai inteiro para _revisar", has("_revisar/_entrada/Misto.zip") && !has("_entrada/Misto.zip"));
check("extensão sem console incompatível: Lixeira", !has("_revisar/estranho.xyz") && tree(dest + "_originais").includes("estranho.xyz"));
check("capa do Kenseiden gravada", t.some(f => /^retroarchplus\/covers\/sms\/Kenseiden.*\.png$/.test(f)));
const meta = JSON.parse(fs.readFileSync(path.join(dest, "retroarchplus/library/sms.json"), "utf8"));
const kn = Object.keys(meta.files).find(k => k.startsWith("Kenseiden"));
check("library/sms.json no formato do app (cv relativo)", kn && meta.files[kn].st === "ok" && /^retroarchplus\/covers\/sms\//.test(meta.files[kn].cv), meta.files[kn]);
check("cache das DATs para a TV", has("retroarchplus/db/Sega - Master System - Mark III.json") && JSON.parse(fs.readFileSync(path.join(dest, "retroarchplus/db/Sega - Master System - Mark III.json"))).v === 2);
check("pastas de origem vazias removidas", !t.some(f => /^(Master System|PS1|NeoGeo|Sega 32X|Nintendo 64|Mega Drive)\//.test(f)), t.filter(f => !/^(roms|bios|retroarchplus|_revisar)\//.test(f)));
const orig = tree(dest + "_originais");
check("originais guardados (sem Lixeira)", orig.includes("Master System/Kenseiden.zip") && orig.includes("PS1/biosdl/SCPH-5000.bin") && orig.includes("Sega 32X/Bios/[BIOS] 32X M68000 (USA).bin"), orig);
check("relatório gravado", has("relatorio-preparacao.txt"));

// ---------- 3) download em andamento não é tocado ----------
put("_entrada/jogo.zip.crdownload", bytes(100, 22));
put("_entrada/recente.sms", bytes(100, 23));
const dl = await new Promise(res => { const p = spawn(process.execPath, [TOOL, dest, `--dat-dir=${dats}`, `--thumb-base=${base}`, "--lixeira=mover"]); let out = ""; p.stdout.on("data", d => out += d); p.on("close", c => res({ status: c, stdout: out })); });
check("download em andamento e arquivo recente ficam na _entrada", dl.status === 0 && /AGUARDA/.test(dl.stdout) && fs.existsSync(path.join(dest, "_entrada/jogo.zip.crdownload")) && fs.existsSync(path.join(dest, "_entrada/recente.sms")));
fs.rmSync(path.join(dest, "_entrada/jogo.zip.crdownload")); fs.rmSync(path.join(dest, "_entrada/recente.sms"));

// ---------- 4) jogo em roms/ fora da biblioteca é incluído ----------
fs.copyFileSync(path.join(dest, "roms/sms/gaw.sms"), path.join(dest, "roms/sms/solto.sms"));
const rec = await runAsync();
const meta2 = JSON.parse(fs.readFileSync(path.join(dest, "retroarchplus/library/sms.json"), "utf8"));
check("jogo solto em roms/ entra na biblioteca", rec.status === 0 && !!meta2.files["solto.sms"], rec.stdout.match(/BIBLIOTECA.*/)?.[0]);
fs.rmSync(path.join(dest, "roms/sms/solto.sms")); delete meta2.files["solto.sms"];
fs.writeFileSync(path.join(dest, "retroarchplus/library/sms.json"), JSON.stringify(meta2));

// ---------- 5) segunda execução: nada novo ----------
const again = await runAsync();
check("segunda execução não mexe em nada", again.status === 0 && /Nada novo/.test(again.stdout) && JSON.stringify(tree(dest).filter(f => !/^relatorio/.test(f))) === JSON.stringify(t.filter(f => !/^relatorio/.test(f))));

srv.close();
fs.rmSync(work, { recursive: true, force: true });
fs.rmSync(dest + "_originais", { recursive: true, force: true });
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
