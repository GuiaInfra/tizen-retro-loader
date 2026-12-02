// Diagnóstico de um núcleo no Chromium sem tela: abre o site, escolhe o emulador em
// "Todos os emuladores", carrega uma ROM de uma pasta de rede e registra o que o
// núcleo escreve no console. Linhas importantes viram anotações do GitHub Actions.
//
// Uso: node core-probe.mjs <site url> <pasta de ROMs url> <texto do emulador> <arquivo ROM> [segundos]
import { chromium } from "playwright";

const [siteUrl, romUrl, coreText, romName, secs = "20"] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on("console", (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}\n${e.stack || ""}`));
const tag = romName.replace(/\W+/g, "_");
let result = "ok";
try {
   await page.goto(siteUrl);
   await page.waitForSelector("#screen-home.active");
   await page.click("#btn-allcores");
   await page.click(`#screen-cores .tile:has-text("${coreText}")`);
   await page.waitForSelector("#screen-source.active");
   await page.click('#source-list .item:has-text("rede"), #source-list .item:has-text("Network")');
   await page.waitForSelector("#screen-url.active");
   await page.fill("#url-input", romUrl);
   await page.keyboard.press("Enter");
   await page.waitForSelector("#screen-browser.active .item");
   await page.click(`#browser-list .item:has-text("${romName}")`);
   await page.waitForSelector("body.playing", { timeout: 180000 });
   await page.waitForTimeout(+secs * 1000);
   await page.screenshot({ path: `probe-${tag}.png` });
   const errors = await page.$eval("#errors", (e) => e.textContent);
   if (errors.trim()) { result = "erro na tela: " + errors.trim().split("\n")[0]; }
} catch (e) {
   result = "falhou: " + String(e.message || e).split("\n")[0];
   await page.screenshot({ path: `probe-${tag}.png` }).catch(() => {});
}
const errors = await page.$eval("#errors", (e) => e.textContent).catch(() => "");
console.log(`=== ${romName} (${coreText}): ${result}`);
console.log(errors);
console.log(logs.slice(-120).join("\n"));
const key = logs.filter((l) => /unreachable|RuntimeError|abort|wasm-function|at .*\(wasm|Could not|ERROR|error|32X|mmap|Pico/i.test(l));
const esc = (s) => s.replace(/%/g, "%25").replace(/\r/g, "").replace(/\n/g, "%0A");
console.log(`::notice title=${romName}::${esc(result + "\n" + errors.trim())}`);
if (key.length) console.log(`::warning title=${romName} log::${esc(key.slice(-40).join("\n").slice(0, 3500))}`);
await browser.close();
process.exit(0);
