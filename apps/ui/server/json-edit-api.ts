import fs from "fs";
import path from "path";
import { spawn as nodeSpawn } from "child_process";
import type { IncomingMessage, ServerResponse } from "http";
import type { Plugin } from "vite";

export interface JsonEditApiOptions {
  /** Explicit repository root so paths do not depend on the process cwd. */
  repoRoot: string;
  /** Injectable process spawner for tests. */
  spawn?: typeof nodeSpawn;
  /** Environment used when launching Python helpers. Defaults to process.env. */
  env?: NodeJS.ProcessEnv;
  /** Timeout for each population queue wait and helper execution. */
  populationTimeoutMs?: number;
  /** Timeout for one generate request. */
  generateTimeoutMs?: number;
  /** Maximum captured stdout/stderr characters per child process. */
  maxOutputChars?: number;
  /** Maximum concurrent population helper processes (extra requests queue). */
  maxPopulationConcurrent?: number;
}

export type JsonEditApiMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void
) => void;

export function createJsonEditApiMiddleware(options: JsonEditApiOptions): JsonEditApiMiddleware {
  const { repoRoot } = options;
  const spawn = options.spawn ?? nodeSpawn;
  const env = options.env ?? process.env;
  const populationTimeoutMs = options.populationTimeoutMs ?? 30_000;
  const generateTimeoutMs = options.generateTimeoutMs ?? 180_000;
  const maxOutputChars = options.maxOutputChars ?? 2_000_000;
  const maxPopulationConcurrent = options.maxPopulationConcurrent ?? 2;
  if (!Number.isInteger(maxPopulationConcurrent) || maxPopulationConcurrent < 1) {
    throw new Error("maxPopulationConcurrent must be a positive integer");
  }
  const storesPath = path.join(repoRoot, "json-edit", "stores.json");
  const configsDir = path.join(repoRoot, "json-edit", "configs");
  let generateRunning = false;
  let populationActive = 0;
  const populationWaiters: Array<() => void> = [];
  const acquirePopulationSlot = (res: ServerResponse) =>
    new Promise<"acquired" | "closed" | "timeout">((resolve) => {
      if (res.destroyed) {
        resolve("closed");
        return;
      }
      if (populationActive < maxPopulationConcurrent) {
        populationActive += 1;
        resolve("acquired");
      } else {
        const finish = (result: "acquired" | "closed" | "timeout") => {
          clearTimeout(timer);
          res.off("close", onClose);
          const index = populationWaiters.indexOf(start);
          if (index !== -1) populationWaiters.splice(index, 1);
          if (result === "acquired") populationActive += 1;
          resolve(result);
        };
        const start = () => finish(res.destroyed ? "closed" : "acquired");
        const onClose = () => finish("closed");
        const timer = setTimeout(() => finish("timeout"), populationTimeoutMs);
        res.once("close", onClose);
        populationWaiters.push(start);
      }
    });
  const releasePopulationSlot = () => {
    populationActive = Math.max(0, populationActive - 1);
    while (populationActive < maxPopulationConcurrent && populationWaiters.length) {
      populationWaiters.shift()?.();
    }
  };
  const writeJsonAtomic = (filePath: string, value: unknown) => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tempPath = path.join(
      path.dirname(filePath),
      `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`
    );
    try {
      fs.writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`, "utf-8");
      fs.renameSync(tempPath, filePath);
    } finally {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    }
  };
  const ensureNoCaseCollision = (name: string) => {
    if (!fs.existsSync(configsDir)) return;
    const expected = `${name}.json`;
    const collision = fs
      .readdirSync(configsDir)
      .find((file) => file.toLowerCase() === expected.toLowerCase() && file !== expected);
    if (collision) {
      throw new Error(`同名のプリセットが既に存在します: ${collision.slice(0, -5)}`);
    }
  };
  const normalizePresetName = (raw: unknown) => {
    let name = String(raw ?? "").trim();
    if (name.toLowerCase().endsWith(".json")) name = name.slice(0, -5).trim();
    if (!name) throw new Error("プリセット名を入力してください");
    if (name.length > 80) throw new Error("プリセット名は80文字以内にしてください");
    const hasControlCharacter = [...name].some((ch) => ch.charCodeAt(0) < 32);
    if (name === "." || name === ".." || hasControlCharacter || /[\\/:*?"<>|]/.test(name)) {
      throw new Error("プリセット名に使えない文字が含まれています");
    }
    if (/[. ]$/.test(name)) {
      throw new Error("プリセット名の末尾にドットや空白は使えません");
    }
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) {
      throw new Error("Windowsの予約名はプリセット名に使えません");
    }
    return name;
  };
  const presetFilePath = (raw: unknown) => {
    const name = normalizePresetName(raw);
    const filePath = path.resolve(configsDir, `${name}.json`);
    if (!filePath.startsWith(configsDir + path.sep)) {
      throw new Error("invalid preset name");
    }
    return { name, filePath };
  };
  const sendJson = (res: ServerResponse, status: number, body: unknown) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(body));
  };
  const readBody = (req: IncomingMessage) =>
    new Promise<string>((resolve, reject) => {
      let body = "";
      req.on("data", (chunk: Buffer) => {
        body += chunk.toString();
        if (body.length > 5 * 1024 * 1024) {
          reject(new Error("request body is too large"));
          req.destroy();
        }
      });
      req.on("end", () => resolve(body));
      req.on("error", reject);
    });

  return (req, res, next) => {
    const pathname = (req.url ?? "").split("?")[0];
    if (pathname === "/json-edit/api/configs" || pathname.startsWith("/json-edit/api/configs/")) {
      void (async () => {
        try {
          if (pathname === "/json-edit/api/configs") {
            if (req.method === "GET") {
              fs.mkdirSync(configsDir, { recursive: true });
              const configs = fs
                .readdirSync(configsDir)
                .filter((file) => file.toLowerCase().endsWith(".json"))
                .map((file) => {
                  const stat = fs.statSync(path.join(configsDir, file));
                  return {
                    name: file.slice(0, -5),
                    file,
                    savedAt: stat.mtime.toISOString(),
                  };
                })
                .sort((a, b) => b.savedAt.localeCompare(a.savedAt) || a.name.localeCompare(b.name));
              sendJson(res, 200, { ok: true, configs });
              return;
            }
            if (req.method === "POST") {
              const parsed = JSON.parse(await readBody(req));
              const config = parsed?.config;
              if (!config || typeof config !== "object" || Array.isArray(config)) {
                throw new Error("config は JSON オブジェクトにしてください");
              }
              const { name, filePath } = presetFilePath(parsed?.name);
              ensureNoCaseCollision(name);
              writeJsonAtomic(filePath, config);
              sendJson(res, 200, { ok: true, name });
              return;
            }
            sendJson(res, 405, { ok: false, error: "method not allowed" });
            return;
          }
          const rawName = decodeURIComponent(pathname.slice("/json-edit/api/configs/".length));
          const { name, filePath } = presetFilePath(rawName);
          if (req.method === "GET") {
            if (!fs.existsSync(filePath)) {
              throw new Error(`プリセットが見つかりません: ${name}`);
            }
            const config = JSON.parse(fs.readFileSync(filePath, "utf-8"));
            sendJson(res, 200, { ok: true, name, config });
            return;
          }
          if (req.method === "PUT" || req.method === "POST") {
            const parsed = JSON.parse(await readBody(req));
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
              throw new Error("プリセットの内容は JSON オブジェクトにしてください");
            }
            ensureNoCaseCollision(name);
            writeJsonAtomic(filePath, parsed);
            sendJson(res, 200, { ok: true, name });
            return;
          }
          if (req.method === "DELETE") {
            if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
            sendJson(res, 200, { ok: true, name });
            return;
          }
          sendJson(res, 405, { ok: false, error: "method not allowed" });
        } catch (error) {
          sendJson(res, 400, {
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      })();
      return;
    }
    if (pathname === "/json-edit/api/config") {
      void (async () => {
        try {
          if (req.method === "GET") {
            const config = JSON.parse(fs.readFileSync(storesPath, "utf-8"));
            sendJson(res, 200, { ok: true, path: "json-edit/stores.json", config });
            return;
          }
          if (req.method === "PUT" || req.method === "POST") {
            const parsed = JSON.parse(await readBody(req));
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
              throw new Error("stores.json の内容は JSON オブジェクトにしてください");
            }
            writeJsonAtomic(storesPath, parsed);
            sendJson(res, 200, { ok: true, path: "json-edit/stores.json" });
            return;
          }
          sendJson(res, 405, { error: "method not allowed" });
        } catch (error) {
          sendJson(res, 400, {
            error: error instanceof Error ? error.message : String(error),
          });
        }
      })();
      return;
    }
    if (pathname === "/json-edit/api/geojson" && req.method === "GET") {
      void (async () => {
        try {
          const url = new URL(req.url ?? "", "http://localhost");
          const relativePath = url.searchParams.get("path") ?? "";
          const jsonEditDir = path.join(repoRoot, "json-edit");
          const filePath = path.resolve(jsonEditDir, relativePath);
          if (!filePath.startsWith(jsonEditDir + path.sep)) {
            throw new Error("path must stay inside json-edit/");
          }
          if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
            throw new Error(`GeoJSON file not found: ${relativePath}`);
          }
          const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
          sendJson(res, 200, { ok: true, data });
        } catch (error) {
          sendJson(res, 400, {
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      })();
      return;
    }
    if (pathname === "/json-edit/api/population" && req.method === "POST") {
      void (async () => {
        let releaseSlot: (() => void) | null = null;
        try {
          const body = await readBody(req);
          JSON.parse(body);
          const slot = await acquirePopulationSlot(res);
          if (slot === "closed") return;
          if (slot === "timeout") {
            sendJson(res, 504, { ok: false, error: "population queue timed out" });
            return;
          }
          let released = false;
          releaseSlot = () => {
            if (released) return;
            released = true;
            releasePopulationSlot();
          };
          if (res.destroyed) {
            releaseSlot();
            return;
          }
          const python = env.PYTHON || "python3";
          const child = spawn(python, ["json-edit/mesh_population.py"], {
            cwd: repoRoot,
            env: { ...env, PYTHONUTF8: "1" },
          });
          let stdout = "";
          let stderr = "";
          let responded = false;
          let timedOut = false;
          let overflow = false;
          const respond = (status: number, response: unknown) => {
            if (responded) return;
            responded = true;
            clearTimeout(timer);
            releaseSlot?.();
            if (!res.destroyed) sendJson(res, status, response);
          };
          const timer = setTimeout(() => {
            timedOut = true;
            child.kill?.();
            respond(504, { ok: false, error: "population helper timed out" });
          }, populationTimeoutMs);
          const collect = (target: "stdout" | "stderr") => (chunk: Buffer) => {
            const next = (target === "stdout" ? stdout : stderr) + chunk.toString();
            if (next.length > maxOutputChars) {
              overflow = true;
              child.kill?.();
              return;
            }
            if (target === "stdout") stdout = next;
            else stderr = next;
          };
          child.stdout?.on("data", collect("stdout"));
          child.stderr?.on("data", collect("stderr"));
          child.stdin?.on?.("error", (error: Error) => {
            respond(500, { ok: false, error: error.message });
          });
          child.stdin?.write(body);
          child.stdin?.end();
          res.on("close", () => {
            if (!responded) {
              responded = true;
              clearTimeout(timer);
              releaseSlot?.();
              child.kill?.();
            }
          });
          child.on("error", (error) => {
            respond(500, { ok: false, error: error.message });
          });
          child.on("close", (code) => {
            if (timedOut) return;
            if (overflow) {
              respond(500, { ok: false, error: "population helper output too large" });
              return;
            }
            if (code !== 0 && !stdout.trim()) {
              respond(400, {
                ok: false,
                error: stderr.trim() || `population helper exited ${code}`,
              });
              return;
            }
            try {
              const output = JSON.parse(stdout.trim().split("\n").pop() || "{}");
              respond(output.ok ? 200 : 400, output);
            } catch (error) {
              respond(500, {
                ok: false,
                error: error instanceof Error ? error.message : stderr.trim(),
              });
            }
          });
        } catch (error) {
          releaseSlot?.();
          if (!res.destroyed)
            sendJson(res, 400, {
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            });
        }
      })();
      return;
    }
    if (pathname === "/json-edit/api/generate" && req.method === "POST") {
      void (async () => {
        try {
          if (generateRunning) {
            sendJson(res, 409, { ok: false, error: "generate is already running" });
            return;
          }
          const requestBody = await readBody(req);
          let snapshotPath: string | null = null;
          let generateArgs = ["json-edit/generate.py"];
          if (requestBody.trim()) {
            const payload = JSON.parse(requestBody);
            const config = payload?.config;
            if (!config || typeof config !== "object" || Array.isArray(config)) {
              sendJson(res, 400, { ok: false, error: "config must be an object" });
              return;
            }
            const requested = String(payload?.stores ?? "json-edit/stores.json");
            const requestedPath = path.resolve(repoRoot, requested);
            const allowed =
              requestedPath === storesPath || requestedPath.startsWith(configsDir + path.sep);
            if (!allowed) {
              sendJson(res, 400, {
                ok: false,
                error: "stores path must stay inside json-edit/",
              });
              return;
            }
            snapshotPath = path.join(
              path.dirname(requestedPath),
              `.${path.basename(requestedPath)}.${process.pid}.${Date.now()}.snapshot.json`
            );
            writeJsonAtomic(snapshotPath, config);
            generateArgs = [
              "json-edit/generate.py",
              "--stores",
              path.relative(repoRoot, snapshotPath),
            ];
          }
          generateRunning = true;
          const python = env.PYTHON || "python3";
          const child = spawn(python, generateArgs, {
            cwd: repoRoot,
            env: { ...env, PYTHONUTF8: "1" },
          });
          let output = "";
          let responded = false;
          let timedOut = false;
          let overflow = false;
          const respond = (status: number, body: unknown) => {
            if (responded) return;
            responded = true;
            generateRunning = false;
            clearTimeout(timer);
            if (snapshotPath) {
              try {
                if (fs.existsSync(snapshotPath)) fs.unlinkSync(snapshotPath);
              } catch {
                // The next run can ignore a leftover snapshot; never hide the result.
              }
            }
            sendJson(res, status, body);
          };
          const timer = setTimeout(() => {
            timedOut = true;
            child.kill?.();
            respond(504, { ok: false, error: "generate timed out", output });
          }, generateTimeoutMs);
          const collect = (chunk: Buffer) => {
            const next = output + chunk.toString();
            if (next.length > maxOutputChars) {
              overflow = true;
              child.kill?.();
              return;
            }
            output = next;
          };
          child.stdout?.on("data", collect);
          child.stderr?.on("data", collect);
          res.on("close", () => {
            if (!responded) {
              clearTimeout(timer);
              generateRunning = false;
              child.kill?.();
            }
          });
          child.on("error", (error) => {
            respond(500, { ok: false, error: error.message, output });
          });
          child.on("close", (code) => {
            if (timedOut) return;
            if (overflow) {
              generateRunning = false;
              respond(500, { ok: false, error: "generate output too large", output });
              return;
            }
            generateRunning = false;
            respond(code === 0 ? 200 : 400, {
              ok: code === 0,
              exitCode: code,
              output,
            });
          });
        } catch (error) {
          generateRunning = false;
          sendJson(res, 500, {
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      })();
      return;
    }
    if (pathname === "/json-edit" || pathname === "/json-edit/") {
      req.url = "/json-edit/index.html";
    }
    next();
  };
}

export function jsonEditApiPlugin(options: JsonEditApiOptions): Plugin {
  return {
    name: "moveet:experiment-launcher",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(createJsonEditApiMiddleware(options));
    },
  };
}
