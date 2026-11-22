/**
 * 若 19528 已在跑则直接退出；否则后台拉起 write-server.mjs（无控制台窗）。
 * 供 bat / 协议 / 点开插件自动确保使用（非开机自启）。
 */
import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOST = "127.0.0.1";
const PORT = 19528;
const HEALTH = `http://${HOST}:${PORT}/health`;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function healthy() {
  try {
    const res = await fetch(HEALTH, { method: "GET", cache: "no-store" });
    if (!res.ok) return false;
    const j = await res.json().catch(() => ({}));
    return !!j?.ok;
  } catch {
    return false;
  }
}

async function main() {
  if (await healthy()) {
    process.exit(0);
  }
  const script = path.join(__dirname, "write-server.mjs");
  const child = spawn(process.execPath, [script], {
    cwd: __dirname,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();

  for (let i = 0; i < 25; i++) {
    await sleep(200);
    if (await healthy()) process.exit(0);
  }
  process.exit(1);
}

main().catch(() => process.exit(1));
