// Graba al vita 3D saludando, cuadro por cuadro, desde /dev/grabar-vita.
// Uso: con `npm run dev` corriendo,
//   node scripts/grabar-saludo.mjs <carpeta-de-salida>
// Abre Chrome sin ventana, controla el reloj (performance.now y rAF) y guarda
// PNG con transparencia y arma public/vita/saludo.webp (animado, el saludo de
// entrada del 3D) y public/vita/saludo-quieto.webp (para reducir movimiento).
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const salida = process.argv[2];
if (!salida) throw new Error("Falta la carpeta de salida");
mkdirSync(salida, { recursive: true });

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const URL_PAGINA = process.env.URL_GRABAR ?? "http://localhost:3000/dev/grabar-vita";
const FPS = 30;
const SEGUNDOS = Number(process.env.SEGUNDOS ?? 3.2);

const chrome = spawn(CHROME, [
  "--headless=new",
  "--host-resolver-rules=MAP localhost [::1]",
  "--remote-debugging-port=9333",
  "--user-data-dir=" + join(salida, ".perfil"),
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--force-device-scale-factor=2",
  "--window-size=300,300",
  "about:blank",
]);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
await esperar(1500);

const objetivo = await (await fetch("http://127.0.0.1:9333/json/new?about:blank", { method: "PUT" })).json();
const ws = new WebSocket(objetivo.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pendientes = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pendientes.has(m.id)) {
    pendientes.get(m.id)(m);
    pendientes.delete(m.id);
  }
});
const cdp = (method, params = {}) =>
  new Promise((r) => {
    const n = ++id;
    pendientes.set(n, r);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evaluar = async (expr) => {
  const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
  return r.result?.result?.value;
};

await cdp("Page.enable");
await cdp("Page.navigate", { url: URL_PAGINA });
for (let k = 0; k < 60; k++) {
  await esperar(500);
  if (await evaluar("typeof window.__montar === 'function'")) break;
}

// Reloj controlado: desde acá el tiempo solo avanza cuando el script lo pide.
await evaluar(`(() => {
  window.__t = 0; window.__q = [];
  performance.now = () => window.__t;
  window.requestAnimationFrame = (cb) => { window.__q.push(cb); return window.__q.length; };
  window.cancelAnimationFrame = () => {};
  window.__paso = (ms) => { window.__t += ms; const c = window.__q.splice(0); c.forEach((f) => f(window.__t)); };
  window.__montar();
})()`);
// Esperar a que cargue three.js y haya canvas dibujable.
for (let k = 0; k < 60; k++) {
  await esperar(500);
  await evaluar("window.__paso(1)");
  if (await evaluar("!!document.querySelector('canvas') && document.querySelector('canvas').width > 0 && window.__q.length > 0")) break;
}

const total = Math.round(SEGUNDOS * FPS);
for (let f = 0; f < total; f++) {
  const url = await evaluar(`(() => { window.__paso(${1000 / FPS}); return document.querySelector('canvas').toDataURL('image/png'); })()`);
  writeFileSync(join(salida, `f${String(f).padStart(3, "0")}.png`), Buffer.from(url.split(",")[1], "base64"));
}
ws.close();
chrome.kill();

// Del saltito de entrada al final del saludo, a 15 cuadros por segundo, con
// una pausa en el último cuadro antes de repetir.
const sharp = createRequire(import.meta.url)("sharp");
const LADO = 300;
const cuadro = (n) => join(salida, `f${String(n).padStart(3, "0")}.png`);
const elegidos = [];
for (let n = 12; n <= 62; n += 2) elegidos.push(cuadro(n));
const bufs = await Promise.all(elegidos.map((f) => sharp(f).resize(LADO, LADO).png().toBuffer()));
const delay = bufs.map(() => 67);
delay[delay.length - 1] = 900;
const publico = new URL("../public/vita/", import.meta.url).pathname;
mkdirSync(publico, { recursive: true });
await sharp(bufs, { join: { animated: true } })
  .webp({ quality: 65, alphaQuality: 80, effort: 6, loop: 0, delay })
  .toFile(join(publico, "saludo.webp"));
await sharp(bufs[bufs.length - 1]).webp({ quality: 75, alphaQuality: 80 }).toFile(join(publico, "saludo-quieto.webp"));
console.log(`listo: ${bufs.length} cuadros -> public/vita/saludo.webp`);
