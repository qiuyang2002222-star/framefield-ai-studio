import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createArk, models, ApiError } from "./lib/ark.mjs";
const root = fileURLToPath(new URL("./docs/", import.meta.url)),
  port = Number(process.env.PORT || 4173),
  host = process.env.HOST || "0.0.0.0";
const token =
    process.env.STUDIO_ACCESS_TOKEN || randomBytes(24).toString("base64url"),
  ark = createArk();
if (process.env.ARK_API_KEY && !process.env.STUDIO_ACCESS_TOKEN)
  console.log("本次工作台口令（仅在私有终端使用）：" + token);
const kinds = [
  "shot-prompts",
  "reel-observe",
  "reel-structure",
  "reel-script",
  "analyze",
  "script",
  "prompt",
];
const mime = {
  ".mjs": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".yml": "text/yaml; charset=utf-8",
};
const active = { count: 0 };
const recent = [];
http
  .createServer(async (req, res) => {
    const json = (status, v) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(v));
    };
    try {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
      res.setHeader("X-Frame-Options", "DENY");
      const path = decodeURIComponent(
        new URL(req.url, "http://localhost").pathname,
      );
      if (path === "/api/health" && req.method === "GET")
        return json(200, {
          service: "framefield",
          configured: !!process.env.ARK_API_KEY,
          models: models(),
        });
      if (path.startsWith("/api/")) {
        if (req.method !== "POST" || !kinds.includes(path.slice(5)))
          throw new ApiError("未知接口。", 404);
        if (!process.env.ARK_API_KEY)
          throw new ApiError("请先在服务端配置 ARK_API_KEY。", 503);
        if (
          req.headers.origin &&
          new URL(req.headers.origin).host !== req.headers.host &&
          new URL(req.headers.origin).host !==
            process.env.CODESPACE_NAME +
              "-" +
              port +
              "." +
              process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
        )
          throw new ApiError("仅允许同源工作台。", 403);
        const provided = Buffer.from(
            (req.headers.authorization || "").replace(/^Bearer /, ""),
          ),
          expected = Buffer.from(token);
        if (
          provided.length !== expected.length ||
          !timingSafeEqual(provided, expected)
        )
          throw new ApiError("工作台口令错误。", 401);
        if (!String(req.headers["content-type"]).startsWith("application/json"))
          throw new ApiError("仅接受 JSON。", 415);
        const now = Date.now();
        while (recent.length && recent[0] < now - 60000) recent.shift();
        if (active.count >= 4 || recent.length >= 45)
          throw new ApiError("任务较多，请稍后重试。", 429);
        const chunks = [];
        let n = 0;
        for await (const chunk of req) {
          n += chunk.length;
          if (n > 6200000)
            throw new ApiError("素材过大，请改用 HTTPS 直链。", 413);
          chunks.push(chunk);
        }
        let input;
        try {
          input = JSON.parse(Buffer.concat(chunks).toString());
        } catch {
          throw new ApiError("请求 JSON 无效。");
        }
        recent.push(now);
        active.count++;
        try {
          return json(200, await ark(path.slice(5), input));
        } finally {
          active.count--;
        }
      }
      if (!["GET", "HEAD"].includes(req.method))
        throw new ApiError("不支持此方法。", 405);
      let file = resolve(root, "." + path);
      if (file !== resolve(root) && !file.startsWith(resolve(root) + sep))
        throw new ApiError("文件不存在。", 404);
      if ((await stat(file)).isDirectory()) file = resolve(file, "index.html");
      if (extname(file) === ".mp4") {
        const { size } = await stat(file),
          h = {
            "Content-Type": "video/mp4",
            "Accept-Ranges": "bytes",
            "Cache-Control": "public,max-age=60",
          };
        let first = 0,
          last = size - 1,
          code = 200;
        if (req.headers.range) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
          if (!match || (!match[1] && !match[2])) {
            res.writeHead(416, { "Content-Range": "bytes */" + size });
            return res.end();
          }
          if (match[1]) {
            first = Number(match[1]);
            last = match[2] ? Math.min(last, Number(match[2])) : last;
          } else {
            first = Math.max(0, size - Number(match[2]));
          }
          if (first > last || first >= size) {
            res.writeHead(416, { "Content-Range": "bytes */" + size });
            return res.end();
          }
          code = 206;
          h["Content-Range"] = "bytes " + first + "-" + last + "/" + size;
        }
        h["Content-Length"] = last - first + 1;
        res.writeHead(code, h);
        if (req.method === "HEAD") return res.end();
        const stream = createReadStream(file, { start: first, end: last });
        res.on("close", () => stream.destroy());
        stream.on("error", () => res.destroy());
        stream.pipe(res);
        return;
      }
      const data = await readFile(file);
      res.writeHead(200, {
        "Content-Type": mime[extname(file)] || "application/octet-stream",
        "Cache-Control":
          extname(file) === ".html" ? "no-store" : "public,max-age=60",
        "Content-Length": data.length,
      });
      res.end(req.method === "HEAD" ? undefined : data);
    } catch (e) {
      json(e.status || (["ENOENT", "ENOTDIR"].includes(e.code) ? 404 : 500), {
        ...(e instanceof ApiError && e.routeSlot
          ? { routeSlot: e.routeSlot }
          : {}),
        error:
          e instanceof ApiError
            ? e.message
            : e.code === "ENOENT"
              ? "文件不存在。"
              : "请求处理失败。",
      });
    }
  })
  .listen(port, host, () =>
    console.log("Framefield Studio · http://localhost:" + port),
  );
