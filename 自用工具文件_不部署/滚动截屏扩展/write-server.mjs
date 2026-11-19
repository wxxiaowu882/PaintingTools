/**
 * 滚动截屏 · 本机写入服务（仅 127.0.0.1）
 * Chrome 直接写出的文件常带 Zone.Identifier（MotW），Win11 会禁止资源管理器预览。
 * 本服务用 Node fs 写盘并清除 MotW，保证可预览。
 *
 * 启动：双击「启动写入服务.bat」或 node write-server.mjs
 */
import http from "http";
import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOST = "127.0.0.1";
const PORT = 19528;
const STATE_FILE = path.join(__dirname, "write-server-state.json");

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return {};
  }
}

function writeState(partial) {
  const next = { ...readState(), ...partial, updatedAt: new Date().toISOString() };
  fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 2), "utf8");
  return next;
}

function assertSafeFileName(name) {
  const base = path.basename(String(name || ""));
  if (!base || base !== name.replace(/^.*[/\\]/, "")) {
    throw new Error("非法文件名");
  }
  if (!/^[-\w\u4e00-\u9fff.() \[\]（）【】\u3000]+\.(jpe?g|png|webp)$/i.test(base)) {
    // 放宽：时分秒.jpg 等
    if (!/^[^.\\/:*?"<>|]+\.(jpe?g|png|webp)$/i.test(base)) {
      throw new Error("文件名不安全: " + base);
    }
  }
  if (base.includes("..")) throw new Error("非法文件名");
  return base;
}

function assertAbsDir(dir) {
  const d = path.resolve(String(dir || ""));
  if (!path.isAbsolute(d)) throw new Error("目录必须是绝对路径");
  if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) {
    throw new Error("目录不存在: " + d);
  }
  return d;
}

function stripMotw(fullPath) {
  try {
    fs.unlinkSync(fullPath + ":Zone.Identifier");
  } catch (_) {}
  try {
    spawnSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", `Unblock-File -LiteralPath '${fullPath.replace(/'/g, "''")}'`],
      { windowsHide: true, timeout: 8000 }
    );
  } catch (_) {}
}

function isJpeg(buf) {
  return buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8;
}

function isPng(buf) {
  return (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  );
}

function isSupportedImage(buf) {
  return isJpeg(buf) || isPng(buf);
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, X-Save-Dir, X-Save-Name",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    sendJson(res, 204, {});
    return;
  }

  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);

  try {
    if (req.method === "GET" && url.pathname === "/health") {
      const st = readState();
      sendJson(res, 200, { ok: true, absDir: st.absDir || "", port: PORT });
      return;
    }

    if (req.method === "POST" && url.pathname === "/set-dir") {
      const raw = await readBody(req);
      const json = JSON.parse(raw.toString("utf8") || "{}");
      const absDir = assertAbsDir(json.absDir || json.dir);
      writeState({ absDir });
      sendJson(res, 200, { ok: true, absDir });
      return;
    }

    if (req.method === "POST" && url.pathname === "/clear-dir") {
      writeState({ absDir: "" });
      sendJson(res, 200, { ok: true, absDir: "" });
      return;
    }

    if (req.method === "POST" && url.pathname === "/delete-file") {
      const raw = await readBody(req);
      const json = JSON.parse(raw.toString("utf8") || "{}");
      const fullPath = path.resolve(String(json.path || ""));
      if (!path.isAbsolute(fullPath)) throw new Error("路径无效");
      if (!fs.existsSync(fullPath)) {
        sendJson(res, 200, { ok: true, missing: true });
        return;
      }
      const st = fs.statSync(fullPath);
      if (!st.isFile()) throw new Error("不是文件");
      fs.unlinkSync(fullPath);
      stripMotw(fullPath);
      sendJson(res, 200, { ok: true, path: fullPath });
      return;
    }

    if (req.method === "POST" && url.pathname === "/unblock") {
      const raw = await readBody(req);
      const json = JSON.parse(raw.toString("utf8") || "{}");
      const fullPath = path.resolve(String(json.path || ""));
      if (!fs.existsSync(fullPath)) throw new Error("文件不存在");
      stripMotw(fullPath);
      const hasZone = (() => {
        try {
          fs.accessSync(fullPath + ":Zone.Identifier");
          return true;
        } catch {
          return false;
        }
      })();
      sendJson(res, 200, { ok: true, path: fullPath, hasZone });
      return;
    }

    if (req.method === "POST" && url.pathname === "/save") {
      const buf = await readBody(req);
      if (!isSupportedImage(buf)) throw new Error("不是有效 PNG/JPEG");

      let absDir = req.headers["x-save-dir"] ? decodeURIComponent(String(req.headers["x-save-dir"])) : "";
      let name = req.headers["x-save-name"] ? decodeURIComponent(String(req.headers["x-save-name"])) : "";

      if (!absDir || !name) {
        throw new Error("缺少 X-Save-Dir / X-Save-Name");
      }

      absDir = assertAbsDir(absDir);
      name = assertSafeFileName(name);
      const wantPng = /\.png$/i.test(name);
      const wantJpg = /\.jpe?g$/i.test(name);
      if (wantPng && !isPng(buf)) throw new Error("文件名是 .png，但内容不是 PNG");
      if (wantJpg && !isJpeg(buf)) throw new Error("文件名是 .jpg，但内容不是 JPEG");

      const fullPath = path.join(absDir, name);
      fs.writeFileSync(fullPath, buf);
      stripMotw(fullPath);
      writeState({ absDir, lastFile: fullPath });

      let hasZone = false;
      try {
        fs.accessSync(fullPath + ":Zone.Identifier");
        hasZone = true;
      } catch (_) {
        hasZone = false;
      }

      sendJson(res, 200, {
        ok: true,
        path: fullPath,
        size: buf.length,
        hasZone,
        kind: isPng(buf) ? "png" : "jpeg",
        previewOk: !hasZone && isSupportedImage(buf),
      });
      return;
    }

    sendJson(res, 404, { ok: false, error: "not found" });
  } catch (err) {
    sendJson(res, 400, { ok: false, error: String(err?.message || err) });
  }
});

server.listen(PORT, HOST, () => {
  const st = readState();
  console.log(`[scrollshot-write] http://${HOST}:${PORT}  absDir=${st.absDir || "(未设置)"}`);
});
