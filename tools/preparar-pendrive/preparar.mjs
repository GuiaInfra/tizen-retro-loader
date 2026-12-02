#!/usr/bin/env node
/*
 * Prepara uma pasta do PC para virar a raiz do pendrive do Tizen Retro Loader.
 *
 *   node preparar.mjs <pasta> [--simular] [--vigiar] [--sem-capas] [--7z=<7z.exe>]
 *
 * Tudo o que estiver na pasta fora de roms/, bios/, retroarchplus/ e _revisar/
 * (inclusive _entrada/) é tratado como entrada:
 *  - pacotes .zip/.7z/.rar de console são extraídos; zips de arcade ficam intactos;
 *  - cada ROM é identificada por CRC nas DATs da libretro (as mesmas do app) e
 *    renomeada para o nome No-Intro/Redump; arcade mantém o nome curto do FBNeo;
 *  - BIOS são validadas por MD5 (System.dat da libretro) e renomeadas como o
 *    emulador exige; neogeo.zip vai para bios/;
 *  - capas do libretro-thumbnails e o cache das DATs vão para retroarchplus/,
 *    no formato que o app lê (library/<console>.json, covers/, db/);
 *  - originais já aproveitados vão para a Lixeira do Windows (ou, se o disco
 *    não tiver Lixeira, para "<pasta>_originais"); o que não foi reconhecido
 *    não roda no app (extensão sem console, arcade fora da DAT do FBNeo, pacote
 *    corrompido) também vai para a Lixeira; _revisar/ fica só para o que não deu
 *    para decidir (ex.: CRC desconhecido com extensão de mais de um console).
 * --simular não altera nada na pasta: só gera relatorio-simulacao.txt.
 * --vigiar fica observando <pasta>/_entrada e processa o que chegar.
 * Downloads em andamento (.crdownload, .part…) e arquivos alterados há menos de
 * 2 minutos (--espera=<segundos>) ficam para a próxima rodada.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import vm from "node:vm";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(HERE, "..", "..", "app");
const DATA_DIR = "retroarchplus";
const MANAGED = new Set(["roms", "bios", DATA_DIR, "_revisar", "_tmp-preparar"]);
const INBOX = "_entrada";
const RAW = "https://raw.githubusercontent.com/";
const DB_BASE = RAW + "libretro/libretro-database/master/metadat/";
const SYSTEM_DAT = RAW + "libretro/libretro-database/master/dat/System.dat";
const ARCHIVES = ["zip", "7z", "rar"];
/* download ainda em andamento: arquivo temporário do navegador ou alterado há pouco */
const PARTIAL = ["crdownload", "part", "partial", "download", "opdownload", "tmp", "!ut", "aria2"];
let waiting = 0;
const JUNK = ["torrent", "xml", "sqlite", "jpg", "jpeg", "png", "gif", "txt", "nfo", "url", "db", "ini", "html", "htm", "sfv", "md5", "sha1", "log", "lnk"];
/* BIOS que cada sistema realmente usa (System.dat -> nome exigido pelo core) */
const BIOS_SECTIONS = {
   "Sony - PlayStation": ["scph1001.bin", "scph5501.bin", "scph7001.bin"],   /* PCSX ReARMed */
   "Sega - Mega CD - Sega CD": null,                                          /* null = todos */
   "NEC - PC Engine - TurboGrafx 16 - SuperGrafx": null,
   "Nintendo - Game Boy Advance": null,
   "Atari - Lynx": null,
   "Nintendo - Famicom Disk System": ["disksys.rom"],   /* FCEUmm / Nestopia (.fds) */
   "Nintendo - Satellaview": ["bs-x.bin"],             /* Snes9x (.bs) */
};

/* ------------------------------------------------------------------ */
/* Lógica do app (mesmo parseDat/fuzzy/nomes): carregada do library.js */
/* ------------------------------------------------------------------ */
function loadLib() {
   const src = fs.readFileSync(path.join(APP, "library.js"), "utf8");
   const win = {};
   const ctx = { window: win, document: { getElementById: () => null }, setTimeout, clearTimeout, console, navigator: {} };
   vm.createContext(ctx);
   vm.runInContext(src, ctx);
   return win.RAPlusUI._t;
}
const L = loadLib();
const lower = s => String(s).toLowerCase();
const extOf = n => { const i = n.lastIndexOf("."); return i < 0 ? "" : lower(n.slice(i + 1)); };
const baseOf = n => { const i = n.lastIndexOf("."); return i < 0 ? n : n.slice(0, i); };
const safeFile = s => s.replace(/[\\/:*?"<>|]/g, "_").trim();
const repoOf = sys => sys.replace(/ /g, "_");
const consoleById = id => L.CONSOLES.find(c => c.id === id);

/* ------------------------------------------------------------------ */
/* Opções                                                               */
/* ------------------------------------------------------------------ */
function parseArgs(argv) {
   const o = { dest: null, simular: false, vigiar: false, capas: true, sevenZip: null, datDir: null, thumbBase: RAW + "libretro-thumbnails/", lixeira: "auto", esperaMs: 2 * 60 * 1000 };
   for (const a of argv) {
      if (a === "--simular") o.simular = true;
      else if (a === "--vigiar") o.vigiar = true;
      else if (a === "--sem-capas") o.capas = false;
      else if (a.startsWith("--7z=")) o.sevenZip = a.slice(5);
      else if (a.startsWith("--dat-dir=")) o.datDir = a.slice(10);          /* testes: DATs locais */
      else if (a.startsWith("--thumb-base=")) o.thumbBase = a.slice(13);    /* testes: capas locais */
      else if (a.startsWith("--lixeira=")) o.lixeira = a.slice(10);         /* auto | mover */
      else if (a.startsWith("--espera=")) o.esperaMs = (+a.slice(9) || 0) * 1000;   /* segundos sem alteração antes de processar */
      else if (!a.startsWith("--") && !o.dest) o.dest = path.resolve(a);
      else throw new Error("opção desconhecida: " + a);
   }
   if (!o.dest) throw new Error("uso: node preparar.mjs <pasta> [--simular] [--vigiar] [--sem-capas] [--7z=<caminho do 7z.exe>]");
   return o;
}

/* ------------------------------------------------------------------ */
/* Hash                                                                 */
/* ------------------------------------------------------------------ */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
async function hashFile(p, skip = 0) {
   let c = 0xFFFFFFFF;
   const md5 = crypto.createHash("md5");
   const st = fs.createReadStream(p, { start: skip, highWaterMark: 1 << 20 });
   for await (const b of st) {
      for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 0xFF] ^ (c >>> 8);
      md5.update(b);
   }
   return { crc: ((c ^ 0xFFFFFFFF) >>> 0).toString(16).toUpperCase().padStart(8, "0"), md5: md5.digest("hex") };
}
function isoSystemId(p) {
   try {
      const fd = fs.openSync(p, "r");
      const b = Buffer.alloc(40);
      fs.readSync(fd, b, 0, 40, 32768);
      fs.closeSync(fd);
      return b.toString("latin1", 8, 40).trim();
   } catch (e) { return ""; }
}
/* CRC usado pelo app (dumps de SNES com cabeçalho de 512 bytes) */
async function romCrc(p) {
   const e = extOf(p);
   const size = fs.statSync(p).size;
   const skip = (e === "smc" || e === "swc" || e === "fig") && size % 1024 === 512 ? 512 : 0;
   return (await hashFile(p, skip)).crc;
}

/* ------------------------------------------------------------------ */
/* 7-Zip                                                                */
/* ------------------------------------------------------------------ */
function find7z(o) {
   const tries = [o.sevenZip, "C:\\Program Files\\7-Zip\\7z.exe", "C:\\Program Files (x86)\\7-Zip\\7z.exe", "7z", "7zz", "7za"].filter(Boolean);
   for (const t of tries) {
      const r = spawnSync(t, ["i"], { encoding: "utf8" });
      if (!r.error && r.status === 0) return t;
   }
   throw new Error("7-Zip não encontrado. Informe com --7z=\"C:\\Program Files\\7-Zip\\7z.exe\"");
}
function list7z(bin, file) {
   const r = spawnSync(bin, ["l", "-ba", "-slt", "-sccUTF-8", "--", file], { encoding: "utf8", maxBuffer: 64 << 20 });
   if (r.status !== 0) return null;
   const out = [];
   let cur = null;
   for (const line of r.stdout.split(/\r?\n/)) {
      const m = /^(\w[\w ]*?) = (.*)$/.exec(line);
      if (!m) continue;
      if (m[1] === "Path") { cur = { name: m[2], dir: false, size: 0, crc: "" }; out.push(cur); }
      else if (!cur) continue;
      else if (m[1] === "Folder") cur.dir = m[2] === "+";
      else if (m[1] === "Attributes" && /^D/.test(m[2])) cur.dir = true;
      else if (m[1] === "Size") cur.size = +m[2] || 0;
      else if (m[1] === "CRC") cur.crc = m[2].toUpperCase();
   }
   return out.filter(x => !x.dir);
}
function extract7z(bin, file, outDir) {
   fs.mkdirSync(outDir, { recursive: true });
   const r = spawnSync(bin, ["x", "-y", "-sccUTF-8", "-o" + outDir, "--", file], { encoding: "utf8", maxBuffer: 64 << 20 });
   return r.status === 0;
}

/* ------------------------------------------------------------------ */
/* DATs                                                                 */
/* ------------------------------------------------------------------ */
const CACHE = path.join(os.tmpdir(), "tizen-retro-loader-dats");
const datText = {};
async function getText(name, url, o) {
   if (datText[name] !== undefined) return datText[name];
   let t = null;
   if (o.datDir) {
      const p = path.join(o.datDir, name);
      t = fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null;
   } else {
      fs.mkdirSync(CACHE, { recursive: true });
      const p = path.join(CACHE, safeFile(name));
      const fresh = fs.existsSync(p) && Date.now() - fs.statSync(p).mtimeMs < 7 * 864e5;
      if (fresh) t = fs.readFileSync(p, "utf8");
      else {
         try {
            const r = await fetch(url);
            if (!r.ok) throw new Error("HTTP " + r.status);
            t = await r.text();
            fs.writeFileSync(p, t);
         } catch (e) {
            if (fs.existsSync(p)) t = fs.readFileSync(p, "utf8");
            else log.aviso("Não consegui baixar " + url + " (" + e.message + ")");
         }
      }
   }
   datText[name] = t;
   return t;
}
/* jogos da DAT: [{ name, roms: [{ name, size, crc, md5 }] }] */
function rawDat(text) {
   const games = [];
   for (const blk of text.split(/\n\s*game \(/).slice(1)) {
      const nm = /^\s*name (?:"([^"]+)"|(\S+))/m.exec(blk);
      if (!nm) continue;
      const roms = [];
      const re = /rom \( name (?:"([^"]+)"|(\S+)) size (\d+) crc ([0-9A-Fa-f]{8})(?: md5 ([0-9A-Fa-f]{32}))?/g;
      let r;
      while ((r = re.exec(blk))) roms.push({ name: r[1] || r[2], size: +r[3], crc: r[4].toUpperCase(), md5: (r[5] || "").toLowerCase() });
      games.push({ name: nm[1] || nm[2], roms });
   }
   return games;
}
const dbs = {};
/* { idx (formato do app), games, byCrc: CRC -> { game, rom } } */
async function loadDb(c, sys, o) {
   if (!sys) return null;
   if (dbs[sys] !== undefined) return dbs[sys];
   const text = await getText(sys + ".dat", DB_BASE + c.dat + "/" + encodeURIComponent(sys) + ".dat", o);
   if (!text) return (dbs[sys] = null);
   const idx = L.parseDat(text, !!c.arcade);
   const json = JSON.stringify(idx);       /* cache do app: retroarchplus/db/<sys>.json */
   L.prepareFuzzy(idx);
   const games = rawDat(text);
   const byCrc = {};
   for (const g of games) for (const r of g.roms) if (!(r.crc in byCrc)) byCrc[r.crc] = { game: g, rom: r };
   return (dbs[sys] = { idx, json, games, byCrc, c, sys });
}
/* título pelo nome do arquivo, mesma regra do app (exato ou fuzzy >= 0.9) */
function titleByName(db, fileName) {
   const base = baseOf(fileName);
   const ex = db.idx._byNorm[L.norm(base)];
   if (ex && ex.length) return db.idx.names[ex[0]];
   const f = L.fuzzy(db.idx, base, 1)[0];
   return f && f.score >= 0.9 ? db.idx.names[f.i] : null;
}
let systemBios = null;
async function loadSystemBios(o) {
   if (systemBios) return systemBios;
   const text = await getText("System.dat", SYSTEM_DAT, o);
   systemBios = { byMd5: {}, sizes: new Set() };
   if (!text) return systemBios;
   let section = "";
   for (const line of text.split(/\r?\n/)) {
      const cm = /^\s*comment "([^"]+)"/.exec(line);
      if (cm) { section = cm[1]; continue; }
      const r = /rom \( name (?:"([^"]+)"|(\S+)) size (\d+) crc \w+ md5 ([0-9a-fA-F]{32})/.exec(line);
      if (!r || !(section in BIOS_SECTIONS)) continue;
      const md5 = r[4].toLowerCase();
      (systemBios.byMd5[md5] = systemBios.byMd5[md5] || []).push({ name: r[1] || r[2], section });
      systemBios.sizes.add(+r[3]);
   }
   return systemBios;
}

/* ------------------------------------------------------------------ */
/* Relatório                                                            */
/* ------------------------------------------------------------------ */
const log = {
   lines: [], n: { ok: 0, renom: 0, arcade: 0, bios: 0, capas: 0, semCapa: 0, dup: 0, revisar: 0, incompat: 0, lixeira: 0, aviso: 0 },
   add(tag, msg) { const l = tag.padEnd(10) + msg; this.lines.push(l); console.log(l); },
   aviso(msg) { this.n.aviso++; this.add("AVISO", msg); },
};

/* ------------------------------------------------------------------ */
/* Operações (respeitam --simular)                                      */
/* ------------------------------------------------------------------ */
class Ops {
   constructor(o) { this.o = o; this.planned = new Map(); this.trash = []; this.placed = []; }
   rel(p) { return path.relative(this.o.dest, p) || "."; }
   exists(p) { return this.planned.has(lower(p)) || fs.existsSync(p); }
   /* destino livre: mesmo conteúdo -> null (duplicata); conteúdo diferente -> "Nome (2).ext" */
   async freeTarget(target, crc) {
      for (let n = 1; ; n++) {
         const t = n === 1 ? target : path.join(path.dirname(target), baseOf(path.basename(target)) + " (" + n + ")" + path.extname(target));
         if (!this.exists(t)) return t;
         const other = this.planned.get(lower(t)) || (fs.existsSync(t) ? (await hashFile(t)).crc : null);
         if (other === crc) return null;
      }
   }
   async move(src, target, crc) {
      this.planned.set(lower(target), crc);
      if (this.o.simular) return;
      await fsp.mkdir(path.dirname(target), { recursive: true });
      try { await fsp.rename(src, target); }
      catch (e) {
         if (e.code !== "EXDEV") throw e;
         await fsp.copyFile(src, target); await fsp.unlink(src);
      }
   }
   async writeText(target, text) {
      this.planned.set(lower(target), "txt");
      if (this.o.simular) return;
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.writeFile(target, text);
   }
   toTrash(p, why) { this.trash.push({ p, why }); }
}

/* ------------------------------------------------------------------ */
/* Classificação                                                        */
/* ------------------------------------------------------------------ */
/* console sugerido pelos nomes de pasta/arquivo de origem ("Master System", "PS1"...) */
function hintOf(parts) {
   /* nome de pasta mais longo que aparece como palavra inteira ("nintendo 64" vence "nintendo") */
   const words = parts.map(p => " " + lower(baseOf(p) || p).replace(/[^a-z0-9]+/g, " ").trim() + " ");
   for (let i = words.length - 1; i >= 0; i--) {
      let best = null, len = 0;
      for (const c of L.CONSOLES) for (const f of c.folders) {
         if (f.length > len && words[i].includes(" " + f.replace(/[^a-z0-9]+/g, " ") + " ")) { best = c; len = f.length; }
      }
      if (best) return best;
   }
   return null;
}
const romExts = new Set(L.CONSOLES.filter(c => !c.arcade).flatMap(c => c.ext));
const discExts = ["cue", "chd", "pbp", "m3u", "iso", "img", "ccd"];
const isNeoBiosSet = names => { const b = names.map(n => lower(path.basename(n))); return b.includes("000-lo.lo") && b.includes("sfix.sfix"); };
const isNeoGame = names => names.some(n => /\.(p1|c1|s1|m1|v1)$/i.test(n) || /^\d{3}-[pcsmv]\d/i.test(path.basename(n)));

async function processRoot(o) {
   const bin = find7z(o);
   const ops = new Ops(o);
   const tmpRoot = o.simular ? fs.mkdtempSync(path.join(os.tmpdir(), "preparar-")) : path.join(o.dest, "_tmp-preparar");
   let tmpN = 0;
   const arcadeC = consoleById("arcade");
   const arcadeDb = await loadDb(arcadeC, arcadeC.sys, o);
   const arcadeByZip = {};   /* CRC do zip -> { game, rom } e nome curto -> game */
   const arcadeShort = {};
   if (arcadeDb) for (const g of arcadeDb.games) for (const r of g.roms) { arcadeByZip[r.crc] = { game: g, rom: r }; arcadeShort[lower(baseOf(r.name))] = g; }
   const bios = await loadSystemBios(o);

   /* --- entrada: tudo fora das pastas gerenciadas --- */
   const inputs = [];
   function walk(dir, parts) {
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
         if (!parts.length && (MANAGED.has(lower(d.name)) || /^relatorio-/.test(d.name))) continue;
         const p = path.join(dir, d.name);
         if (d.isDirectory()) { walk(p, parts.concat(d.name)); continue; }
         if (!d.isFile()) continue;
         const st = fs.statSync(p);
         if (PARTIAL.includes(extOf(d.name)) || st.size === 0 || Date.now() - st.mtimeMs < o.esperaMs) {
            waiting++;
            log.add("AGUARDA", parts.concat(d.name).join("/") + " (download em andamento ou recém-copiado: fica para a próxima rodada)");
            continue;
         }
         inputs.push({ p, parts: parts.concat(d.name), original: true });
      }
   }
   waiting = 0;
   walk(o.dest, []);
   if (!inputs.length) {
      await reconcile();
      log.add("INFO", "Nada novo para processar.");
      ops.empty = !ops.placed.length;
      return ops;
   }

   /* item: { p, parts, original, archive? } — archive: o pacote de onde saiu (vai para a Lixeira se tudo der certo) */
   const archives = new Map();   /* p -> { ok: bool, parts } */
   const queue = inputs.slice();
   const done = new Set();

   async function toRevisar(it, why) {
      log.n.revisar++;
      log.add("REVISAR", it.parts.join("/") + " — " + why);
      if (it.archive) archives.get(it.archive).ok = false;   /* o pacote original fica guardado */
      if (!it.original) return;
      const t = path.join(o.dest, "_revisar", ...it.parts);
      if (path.resolve(it.p) !== path.resolve(t)) await ops.move(it.p, (await ops.freeTarget(t, "?")) || t, "?");
   }
   /* não roda no app: Lixeira (se veio de um pacote, o pacote vai junto no fim) */
   function toIncompat(it, why) {
      log.n.incompat++;
      log.add("INCOMPAT", it.parts.join("/") + " — " + why + ": Lixeira");
      trashOriginal(it, "incompatível: " + why);
   }
   function trashOriginal(it, why) {
      if (it.original) { ops.toTrash(it.p, why); log.n.lixeira++; }
   }
   async function placeRom(it, c, targetName, title, sys, crc, subdir) {
      const target = path.join(o.dest, "roms", c.id, ...(subdir ? [subdir] : []), targetName);
      const free = await ops.freeTarget(target, crc);
      if (!free) {
         log.n.dup++; log.add("DUPLICADO", it.parts.join("/") + " = " + ops.rel(target));
         trashOriginal(it, "duplicado de " + ops.rel(target));
         return null;
      }
      await ops.move(it.p, free, crc);
      return free;
   }

   /* jogos em CD: .cue com as faixas */
   async function processCue(it, siblings) {
      const text = fs.readFileSync(it.p, "utf8");
      const refs = [];
      text.replace(/FILE\s+"([^"]+)"/gi, (m, f) => refs.push(f));
      text.replace(/FILE\s+([^\s"]+)\s+(BINARY|MOTOROLA|WAVE|MP3|AIFF)/gi, (m, f) => refs.push(f));
      const dir = path.dirname(it.p);
      const files = refs.map(r => siblings.find(s => lower(path.basename(s.p)) === lower(path.basename(r))));
      if (!refs.length || files.some(f => !f)) return toRevisar(it, "o .cue cita faixas que não estão na mesma pasta");
      files.forEach(f => done.add(f.p));
      const hint = hintOf(it.parts);
      const crcs = [];
      for (const f of files) crcs.push((await hashFile(f.p)).crc);
      /* sem pista no nome: procura o CRC da 1ª faixa em todos os consoles de CD (PS1, Sega CD) */
      const discCs = hint && hint.disc ? [hint] : L.CONSOLES.filter(x => x.disc && x.sys);
      let c = null, hit = null;
      for (const dc of discCs) {
         const db = await loadDb(dc, dc.sys, o);
         if (db && db.byCrc[crcs[0]]) { c = dc; hit = db.byCrc[crcs[0]]; break; }
      }
      if (!c) {
         if (discCs.length > 1) { files.forEach(f => done.delete(f.p)); return toRevisar(it, "jogo de CD fora das DATs e sem o nome do console na pasta (ponha em _entrada/PS1 ou _entrada/Sega CD)"); }
         c = discCs[0];
      }
      const game = hit ? hit.game : null;
      const folder = safeFile(game ? game.name : baseOf(path.basename(it.p)));
      let newCue = text;
      const moves = [];
      files.forEach((f, i) => {
         const rom = game && game.roms.find(r => r.crc === crcs[i]);
         const nn = rom ? rom.name : path.basename(f.p);
         if (nn !== refs[i]) newCue = newCue.split(refs[i]).join(nn);
         moves.push({ f, nn, crc: crcs[i] });
      });
      const cueRom = game && game.roms.find(r => extOf(r.name) === "cue");
      const cueName = cueRom ? cueRom.name : path.basename(it.p);
      const base = path.join(o.dest, "roms", c.id, folder);
      if (ops.exists(path.join(base, cueName))) {
         log.n.dup++; log.add("DUPLICADO", it.parts.join("/") + " (já existe " + ops.rel(path.join(base, cueName)) + ")");
         trashOriginal(it, "duplicado"); files.forEach(f => trashOriginal(f, "duplicado"));
         return;
      }
      for (const m of moves) await ops.move(m.f.p, path.join(base, m.nn), m.crc);
      await ops.writeText(path.join(base, cueName), newCue);
      if (!o.simular && it.original) ops.toTrash(it.p, "substituído pelo .cue renomeado");
      const rel = ops.rel(path.join(base, cueName));
      if (game) { log.n.renom++; log.add("OK", it.parts.join("/") + " -> " + rel); }
      else { log.n.ok++; log.add("SEM ID", it.parts.join("/") + " -> " + rel + " (não está na DAT Redump: nomes mantidos)"); }
      ops.placed.push({ c, name: cueName, title: game ? game.name : null, sys: c.sys });
   }

   async function processArchive(it) {
      const e = extOf(it.p);
      const list = list7z(bin, it.p);
      if (!list) return toIncompat(it, "pacote corrompido ou protegido por senha");
      const names = list.map(x => x.name);
      const hint = hintOf(it.parts);
      /* .bin/.rom/.img também aparecem em romsets de arcade: não decidem sozinhos */
      const ambiguous = ["bin", "rom", "img"];
      const hasRom = names.some(n => !ambiguous.includes(extOf(n)) && (romExts.has(extOf(n)) || discExts.includes(extOf(n))));
      const nested = names.some(n => ARCHIVES.includes(extOf(n)));
      const lname = lower(path.basename(it.p));

      /* BIOS do Neo Geo */
      if (e === "zip" && (lname === "neogeo.zip" || (isNeoBiosSet(names) && !isNeoGame(names)))) {
         if (!isNeoBiosSet(names)) return toRevisar(it, "neogeo.zip sem 000-lo.lo/sfix.sfix");
         const crc = (await hashFile(it.p)).crc;
         const t = await ops.freeTarget(path.join(o.dest, "bios", "neogeo.zip"), crc);
         if (!t) { log.n.dup++; log.add("DUPLICADO", it.parts.join("/") + " = bios/neogeo.zip"); trashOriginal(it, "duplicado de bios/neogeo.zip"); return; }
         if (path.basename(t) !== "neogeo.zip") return toRevisar(it, "já existe outra bios/neogeo.zip diferente");
         await ops.move(it.p, t, crc);
         log.n.bios++; log.add("BIOS", it.parts.join("/") + " -> bios/neogeo.zip");
         return;
      }
      /* arcade: o zip inteiro é o romset, nunca extrair */
      if ((e === "zip" || e === "7z") && !nested) {
         const zcrc = (await hashFile(it.p)).crc;
         const hit = arcadeByZip[zcrc];
         const short = arcadeShort[lower(baseOf(path.basename(it.p)))];
         const arcadeHint = hint && hint.arcade;
         if (!hit && !short && arcadeHint && !hasRom) {
            return toIncompat(it, "romset de arcade fora da DAT do FBNeo (ex.: Atomiswave/Naomi), não roda neste app");
         }
         /* só o nome curto bate: um zip com um único .bin pode ser ROM de console (ex.: columns.zip do Mega Drive) */
         const shortOk = short && !hasRom && (names.length > 1 || arcadeHint);
         if (hit || shortOk) {
            const c = isNeoGame(names) || (hint && hint.id === "neogeo") ? consoleById("neogeo") : arcadeC;
            const name = hit ? hit.rom.name : path.basename(it.p);
            const game = hit ? hit.game : short;
            const t = await placeRom(it, c, name, game ? game.name : null, c.sys, zcrc);
            if (!t) return;
            log.n.arcade++;
            if (hit) log.add("ARCADE", it.parts.join("/") + " -> " + ops.rel(t) + " (romset confere com a DAT do FBNeo)");
            else log.aviso(it.parts.join("/") + " -> " + ops.rel(t) + ": romset diferente da DAT do FBNeo, pode não rodar");
            ops.placed.push({ c, name: path.basename(t), title: game ? game.name : null, sys: c.sys });
            return;
         }
      }
      /* pacote de console: extrair e processar o conteúdo */
      const useful = names.some(n => romExts.has(extOf(n)) || discExts.includes(extOf(n)) || ARCHIVES.includes(extOf(n)) || (bios.sizes.has(list.find(x => x.name === n).size)));
      if (!useful) return toIncompat(it, "pacote sem ROM que o app rode (" + [...new Set(names.map(extOf))].slice(0, 5).join(", ") + ")");
      const out = path.join(tmpRoot, String(++tmpN));
      if (!extract7z(bin, it.p, out)) return toRevisar(it, "falha ao extrair");
      /* valida a extração pelo CRC que o próprio pacote guarda */
      for (const x of list) {
         const p = path.join(out, x.name);
         if (!fs.existsSync(p) || fs.statSync(p).size !== x.size) return toRevisar(it, "extração incompleta: " + x.name);
         if (x.crc && x.size <= 256 << 20 && (await hashFile(p)).crc !== x.crc) return toIncompat(it, "pacote corrompido (CRC não confere em " + x.name + ")");
      }
      archives.set(it.p, { ok: true, it });
      const parent = it.archive || it.p;
      const kids = [];
      (function w(dir, parts) {
         for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, d.name);
            if (d.isDirectory()) w(p, parts.concat(d.name));
            else kids.push({ p, parts: parts.concat(d.name), original: false, archive: parent });
         }
      })(out, it.parts.slice(0, -1).concat(baseOf(path.basename(it.p))));
      await runItems(kids);
   }

   async function processFile(it, siblings) {
      const e = extOf(it.p);
      const name = path.basename(it.p);
      if (ARCHIVES.includes(e)) return processArchive(it);
      if (JUNK.includes(e)) {
         if (it.original) { trashOriginal(it, "arquivo que não é jogo"); log.add("LIXEIRA", it.parts.join("/") + " (não é jogo)"); }
         return;
      }
      const size = fs.statSync(it.p).size;
      /* BIOS (MD5 da System.dat) */
      if (size <= 64 << 20 && bios.sizes.has(size)) {
         const h = await hashFile(it.p);
         const hits = bios.byMd5[h.md5];
         if (hits) {
            const sec = hits[0].section;
            const want = BIOS_SECTIONS[sec];
            const pick = want ? hits.find(x => want.includes(lower(x.name))) : hits[0];
            if (!pick) {
               log.add("BIOS", it.parts.join("/") + " — válida (" + hits.map(x => x.name).join("/") + "), mas o emulador não usa: Lixeira");
               if (it.original) trashOriginal(it, "BIOS não usada"); return;
            }
            const t = await ops.freeTarget(path.join(o.dest, "bios", ...pick.name.split("/")), h.crc);
            if (!t) { log.n.dup++; log.add("DUPLICADO", it.parts.join("/") + " = bios/" + pick.name); trashOriginal(it, "duplicado"); return; }
            await ops.move(it.p, t, h.crc);
            log.n.bios++; log.add("BIOS", it.parts.join("/") + " -> " + ops.rel(t) + " (" + sec + ", MD5 ok)");
            return;
         }
      }
      const hint = hintOf(it.parts.slice(0, -1));
      /* veio de pasta/pacote de BIOS e não é uma BIOS que os emuladores do app usam */
      const biosCtx = /bios/i.test(it.parts.join("/"));
      if (biosCtx && !(hint && hint.disc && e === "cue")) {
         const crc0 = romExts.has(e) ? await romCrc(it.p) : null;
         const isGame = crc0 && L.CONSOLES.some(c => !c.arcade && c.ext.includes(e) && dbs[(c.bySubExt && c.bySubExt[e]) || c.sys] && dbs[(c.bySubExt && c.bySubExt[e]) || c.sys].byCrc[crc0]);
         if (!isGame) return toIncompat(it, "BIOS que nenhum emulador do app usa (ex.: 32X no PicoDrive, Intellivision, Coleco)");
      }
      if (hint && hint.id === "psx" && e === "bin" && size === 524288) return toIncompat(it, "BIOS de PS1 fora da System.dat (o PCSX ReARMed não usa)");
      if (e === "cue") return processCue(it, siblings);
      /* ISO de PSP: identificador do sistema no descritor do volume (setor 16) é "PSP GAME" */
      if (e === "iso" && /^PSP GAME/.test(isoSystemId(it.p))) return toRevisar(it, "jogo de PSP: não suportado pelo app");
      if (discExts.includes(e)) {
         const c = hint && hint.disc ? hint : consoleById("psx");
         const h = await hashFile(it.p);
         const db = await loadDb(c, c.sys, o);
         const t = await placeRom(it, c, name, null, c.sys, h.crc, safeFile(baseOf(name)));
         if (!t) return;
         const title = db ? titleByName(db, name) : null;
         log.n.ok++; log.add(title ? "OK" : "SEM ID", it.parts.join("/") + " -> " + ops.rel(t));
         ops.placed.push({ c, name, title, sys: c.sys });
         return;
      }
      if (!romExts.has(e)) return toIncompat(it, "extensão ." + e + " não é usada por nenhum console do app");
      /* ROM de console: identifica por CRC nas DATs dos consoles possíveis */
      let cands = L.CONSOLES.filter(c => !c.arcade && !c.disc && c.ext.includes(e));
      if (hint && cands.includes(hint)) cands = [hint].concat(cands.filter(c => c !== hint));
      const crc = await romCrc(it.p);
      let found = null;
      for (const c of cands) {
         const sys = (c.bySubExt && c.bySubExt[e]) || c.sys;
         const db = await loadDb(c, sys, o);
         if (db && db.byCrc[crc]) { found = { c, sys, game: db.byCrc[crc].game, rom: db.byCrc[crc].rom }; break; }
      }
      if (found) {
         const t = await placeRom(it, found.c, found.rom.name, found.game.name, found.sys, crc);
         if (!t) return;
         if (path.basename(t) !== name) log.n.renom++; else log.n.ok++;
         log.add("OK", it.parts.join("/") + " -> " + ops.rel(t));
         ops.placed.push({ c: found.c, name: path.basename(t), title: found.game.name, sys: found.sys });
         return;
      }
      const c = hint && cands.includes(hint) ? hint : cands.length === 1 ? cands[0] : null;
      if (!c) return toRevisar(it, "CRC " + crc + " não está nas DATs e a extensão serve a mais de um console");
      const sys = (c.bySubExt && c.bySubExt[e]) || c.sys;
      const db = await loadDb(c, sys, o);
      const title = db ? titleByName(db, name) : null;
      const t = await placeRom(it, c, name, title, sys, crc);
      if (!t) return;
      log.n.ok++;
      log.add("SEM ID", it.parts.join("/") + " -> " + ops.rel(t) + " (CRC " + crc + " fora da DAT: nome mantido" + (title ? ", capa por nome: " + title : "") + ")");
      ops.placed.push({ c, name: path.basename(t), title, sys });
   }

   /* jogo já em roms/<console> sem registro na biblioteca (ex.: rodada interrompida) */
   async function reconcile() {
      for (const c of L.CONSOLES) {
         const dir = path.join(o.dest, "roms", c.id);
         if (!fs.existsSync(dir)) continue;
         const mp = path.join(o.dest, DATA_DIR, "library", c.id + ".json");
         let known = {};
         try { known = JSON.parse(fs.readFileSync(mp, "utf8")).files || {}; } catch (e) { /* vazio */ }
         const files = [];
         (function w(d, depth) { for (const x of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, x.name); if (x.isDirectory() && depth < 1) w(p, depth + 1); else if (x.isFile()) files.push(p); } })(dir, 0);
         for (const p of files) {
            const name = path.basename(p), e = extOf(name);
            if (known[name] || ops.placed.some(x => x.c === c && x.name === name)) continue;
            if (c.disc ? !["cue", "m3u", "chd", "pbp", "iso"].includes(e) : !(c.ext.includes(e) || (c.arcade && e === "zip"))) continue;
            let title = null;
            const sys = (c.bySubExt && c.bySubExt[e]) || c.sys;
            const db = sys ? await loadDb(c, sys, o) : null;
            if (c.arcade) { const g = arcadeShort[lower(baseOf(name))]; title = g ? g.name : null; }
            else if (db && !c.disc) { const h = db.byCrc[await romCrc(p)]; title = h ? h.game.name : titleByName(db, name); }
            else if (db) title = titleByName(db, name);
            ops.placed.push({ c, name, title, sys });
            log.add("BIBLIOTECA", c.id + "/" + name + (title ? " (" + title + ")" : " (sem identificação)") + ": incluído na biblioteca");
         }
      }
   }

   async function runItems(items) {
      /* .cue primeiro em cada pasta, para reservar as faixas .bin */
      const order = items.slice().sort((a, b) => (extOf(a.p) === "cue" ? 0 : 1) - (extOf(b.p) === "cue" ? 0 : 1));
      for (const it of order) {
         if (done.has(it.p)) continue;
         done.add(it.p);
         const siblings = items.filter(x => path.dirname(x.p) === path.dirname(it.p));
         try { await processFile(it, siblings); }
         catch (err) { await toRevisar(it, "erro: " + err.message); }
      }
   }

   await runItems(queue);
   await reconcile();

   /* pacotes totalmente aproveitados -> Lixeira */
   for (const [p, a] of archives) {
      if (!a.it.original) continue;
      if (a.ok) { trashOriginal(a.it, "pacote já extraído e validado"); log.add("LIXEIRA", a.it.parts.join("/") + " (extraído e validado)"); }
      else {
         log.aviso(a.it.parts.join("/") + ": parte do conteúdo não foi decidida; o pacote original foi para _revisar");
         const t = path.join(o.dest, "_revisar", ...a.it.parts);
         await ops.move(a.it.p, (await ops.freeTarget(t, "?")) || t, "?");
      }
   }
   if (!o.simular) await fsp.rm(tmpRoot, { recursive: true, force: true });
   else fs.rmSync(tmpRoot, { recursive: true, force: true });
   return ops;
}

/* ------------------------------------------------------------------ */
/* Capas, banco e library/<console>.json (formato do app)               */
/* ------------------------------------------------------------------ */
async function writeLibrary(o, ops) {
   const byC = {};
   for (const x of ops.placed) (byC[x.c.id] = byC[x.c.id] || []).push(x);
   /* também completa capas de jogos já organizados em execuções anteriores */
   const romsDir = path.join(o.dest, "roms");
   for (const c of L.CONSOLES) {
      const mp = path.join(o.dest, DATA_DIR, "library", c.id + ".json");
      if (!fs.existsSync(mp)) continue;
      try {
         const m = JSON.parse(fs.readFileSync(mp, "utf8"));
         for (const [n, f] of Object.entries(m.files || {})) if (f.t && f.sys && !f.cv) (byC[c.id] = byC[c.id] || []).push({ c, name: n, title: f.t, sys: f.sys, old: true });
      } catch (e) { /* refaz */ }
   }
   for (const id of Object.keys(byC)) {
      const c = consoleById(id);
      const mp = path.join(o.dest, DATA_DIR, "library", id + ".json");
      let meta = { files: {} };
      try { if (fs.existsSync(mp)) meta = JSON.parse(fs.readFileSync(mp, "utf8")); } catch (e) { /* novo */ }
      meta.files = meta.files || {};
      for (const x of byC[id]) {
         const m = meta.files[x.name] || {};
         if (x.title) { m.t = x.title; m.st = "ok"; m.sys = x.sys; }
         else if (!m.t) { m.st = "unknown"; m.sys = x.sys; }
         if (o.capas && x.title && x.sys && !m.cv) {
            const rel = DATA_DIR + "/covers/" + id + "/" + safeFile(baseOf(x.name)) + ".png";
            const got = fs.existsSync(path.join(o.dest, rel)) || await fetchCover(o, x.sys, x.title, path.join(o.dest, rel));
            if (got) { m.cv = rel; delete m.cu; log.n.capas++; }
            else { log.n.semCapa++; log.add("SEM CAPA", id + "/" + x.name + " (" + x.title + ")"); }
         }
         meta.files[x.name] = m;
      }
      if (!o.simular) {
         await fsp.mkdir(path.dirname(mp), { recursive: true });
         await fsp.writeFile(mp, JSON.stringify(meta));
      }
   }
   /* cache das DATs no formato do app: a TV não precisa baixar de novo */
   if (!o.simular) for (const db of Object.values(dbs)) {
      if (!db) continue;
      const p = path.join(o.dest, DATA_DIR, "db", safeFile(db.sys) + ".json");
      await fsp.mkdir(path.dirname(p), { recursive: true });
      await fsp.writeFile(p, db.json);
   }
}
async function fetchCover(o, sys, title, target) {
   const n = encodeURIComponent(L.thumbName(title));
   for (const kind of ["Named_Boxarts", "Named_Titles", "Named_Snaps"]) {
      const url = o.thumbBase + repoOf(sys) + "/master/" + kind + "/" + n + ".png";
      try {
         const r = await fetch(url, o.simular ? { method: "HEAD" } : undefined);
         if (!r.ok) continue;
         if (o.simular) return true;
         const b = Buffer.from(await r.arrayBuffer());
         if (b.length < 8 || b.readUInt32BE(0) !== 0x89504E47) continue;
         await fsp.mkdir(path.dirname(target), { recursive: true });
         await fsp.writeFile(target, b);
         return true;
      } catch (e) { /* próxima */ }
   }
   return false;
}

/* ------------------------------------------------------------------ */
/* Lixeira                                                              */
/* ------------------------------------------------------------------ */
function hasRecycleBin(o) {
   if (process.platform !== "win32" || o.lixeira === "mover") return false;
   const letter = path.parse(o.dest).root.replace(/[:\\/]/g, "");
   const r = spawnSync("powershell", ["-NoProfile", "-Command", "(Get-Volume -DriveLetter " + letter + ").DriveType"], { encoding: "utf8" });
   return r.status === 0 && /Fixed/i.test(r.stdout);   /* pendrive/cartão (Removable) não tem Lixeira */
}
async function emptyTrash(o, ops) {
   if (o.simular) return;
   const recycle = ops.trash.length && hasRecycleBin(o);
   if (!ops.trash.length) { /* nada */ }
   else if (recycle) {
      const listFile = path.join(os.tmpdir(), "preparar-lixeira-" + process.pid + ".txt");
      fs.writeFileSync(listFile, ops.trash.map(t => t.p).join("\n"), "utf8");
      const ps = "Add-Type -AssemblyName Microsoft.VisualBasic; Get-Content -LiteralPath '" + listFile.replace(/'/g, "''") + "' -Encoding UTF8 | ForEach-Object { if (Test-Path -LiteralPath $_) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($_, 'OnlyErrorDialogs', 'SendToRecycleBin') } }";
      const r = spawnSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" });
      fs.unlinkSync(listFile);
      if (r.status !== 0) log.aviso("Lixeira falhou: " + (r.stderr || "").trim());
      else log.add("INFO", ops.trash.length + " originais enviados para a Lixeira do Windows");
   } else {
      const keep = o.dest.replace(/[\\/]+$/, "") + "_originais";
      for (const t of ops.trash) {
         if (!fs.existsSync(t.p)) continue;
         const to = path.join(keep, path.relative(o.dest, t.p));
         await fsp.mkdir(path.dirname(to), { recursive: true });
         await fsp.rename(t.p, to).catch(async () => { await fsp.copyFile(t.p, to); await fsp.unlink(t.p); });
      }
      log.add("INFO", ops.trash.length + " originais movidos para " + keep + " (este disco não tem Lixeira)");
   }
   /* pastas de origem que ficaram vazias (menos _entrada) */
   (function prune(dir, top) {
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
         if (!d.isDirectory() || (top && (MANAGED.has(lower(d.name)) || d.name === INBOX))) continue;
         const p = path.join(dir, d.name);
         prune(p, false);
         if (!fs.readdirSync(p).length) fs.rmdirSync(p);
      }
   })(o.dest, true);
}

/* ------------------------------------------------------------------ */
async function runOnce(o) {
   log.lines = []; for (const k in log.n) log.n[k] = 0;
   const t0 = Date.now();
   log.add("INFO", (o.simular ? "SIMULAÇÃO (nada será alterado): " : "Preparando: ") + o.dest);
   let ops = { empty: false };
   try {
      ops = await processRoot(o);
      await writeLibrary(o, ops);
      if (!o.simular) fs.mkdirSync(path.join(o.dest, INBOX), { recursive: true });
      await emptyTrash(o, ops);
   } catch (err) {
      log.add("ERRO", (err && err.stack) || String(err));
      log.n.aviso++;
   }
   const n = log.n;
   const resumo = [
      "", "RESUMO (" + Math.round((Date.now() - t0) / 1000) + " s)",
      "  ROMs organizadas: " + (n.ok + n.renom) + " (renomeadas pela DAT: " + n.renom + ")",
      "  Arcade/Neo Geo: " + n.arcade + "   BIOS: " + n.bios,
      "  Capas: " + n.capas + (n.semCapa ? "   sem capa: " + n.semCapa : ""),
      "  Incompatíveis: " + n.incompat + "   Duplicados: " + n.dup + "   Para a Lixeira: " + n.lixeira + "   Em _revisar: " + n.revisar + "   Avisos: " + n.aviso,
   ];
   resumo.forEach(l => { log.lines.push(l); console.log(l); });
   const rep = path.join(o.dest, o.simular ? "relatorio-simulacao.txt" : "relatorio-preparacao.txt");
   if (ops.empty && o.vigiar && fs.existsSync(rep)) return;   /* mantém o relatório da última rodada útil */
   fs.writeFileSync(rep, "\ufeff" + log.lines.join("\r\n") + "\r\n");
   console.log("Relatório: " + rep);
}

function watch(o) {
   const inbox = path.join(o.dest, INBOX);
   fs.mkdirSync(inbox, { recursive: true });
   let timer = null, busy = false, again = false;
   async function go() {
      if (busy) { again = true; return; }
      if (!fs.readdirSync(inbox).length) return;
      /* cada arquivo só entra depois de 2 min sem alteração (ver walk): um download
         grande em andamento não segura os outros */
      busy = true;
      try { await runOnce(o); } catch (e) { console.error("Falhou:", e); }
      busy = false;
      if (again) { again = false; schedule(); }
      else if (waiting) setTimeout(schedule, 60000);   /* tenta de novo em 1 min */
   }
   /* não reinicia a contagem a cada evento: um download gravando sem parar não pode adiar tudo */
   function schedule() { if (!timer) timer = setTimeout(() => { timer = null; go(); }, 5000); }
   fs.watch(inbox, { recursive: true }, schedule);
   console.log("Vigiando " + inbox + " (Ctrl+C para sair)");
   schedule();
}

const o = parseArgs(process.argv.slice(2));
if (!fs.existsSync(o.dest)) { console.error("Pasta não encontrada: " + o.dest); process.exit(1); }
if (o.vigiar) watch(o);
else runOnce(o).catch(e => { console.error("Falhou:", e); process.exit(1); });
