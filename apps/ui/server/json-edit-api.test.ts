import { EventEmitter } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createJsonEditApiMiddleware } from "./json-edit-api";

type SpawnCall = {
  command: string;
  args: string[];
  options: Record<string, unknown>;
  input: string;
};

const STORES = {
  scale: 10,
  trade_area: { type: "radius", center_lat: 36.68, center_lon: 137.29, radius_km: 5 },
  audience: [{ age_min: 20, age_max: 59, sex: "all", daily_visit_rate: 0.1 }],
  mode: { car_share: 0.7 },
  target_store: { id: "target", name: "Target", lat: 36.68, lon: 137.29, attractiveness: 1 },
  competitors: [],
  huff: { decay_beta_per_km: 0.5 },
};

describe("json-edit API middleware", () => {
  let repoRoot: string;
  let server: http.Server;
  let baseUrl: string;
  const spawnCalls: SpawnCall[] = [];
  let generateExitCode = 0;
  let spawnErrorMessage: string | null = null;
  let populationMode: "ok" | "error-line" | "fail-empty" = "ok";
  let hangHelper = false;

  const fakeSpawn = ((command: string, args: string[], options: Record<string, unknown>) => {
    const child = new EventEmitter() as EventEmitter & {
      stdout: EventEmitter;
      stderr: EventEmitter;
      stdin: { write: (chunk: Buffer | string) => boolean; end: () => void };
    };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    let input = "";
    const finishPopulation = () => {
      spawnCalls.push({ command, args, options, input });
      if (hangHelper) return;
      if (spawnErrorMessage) {
        child.emit("error", new Error(spawnErrorMessage));
        return;
      }
      if (populationMode === "fail-empty") {
        child.stderr.emit("data", Buffer.from("helper failed\n"));
        child.emit("close", 2);
        return;
      }
      if (populationMode === "error-line") {
        child.stdout.emit(
          "data",
          Buffer.from(`${JSON.stringify({ ok: false, error: "bad input" })}\n`)
        );
        child.emit("close", 0);
        return;
      }
      const payload = JSON.parse(input);
      child.stdout.emit("data", Buffer.from(`${JSON.stringify({ ok: true, echo: payload })}\n`));
      child.emit("close", 0);
    };
    child.stdin = {
      write: (chunk: Buffer | string) => {
        input += chunk.toString();
        return true;
      },
      end: () => {
        setImmediate(finishPopulation);
      },
    };
    if (args[0] === "json-edit/generate.py") {
      spawnCalls.push({ command, args, options, input });
      setImmediate(() => {
        if (hangHelper) return;
        if (spawnErrorMessage) {
          child.emit("error", new Error(spawnErrorMessage));
          return;
        }
        child.stdout.emit("data", Buffer.from("generated output\n"));
        child.stderr.emit("data", Buffer.from("stderr line\n"));
        child.emit("close", generateExitCode);
      });
    }
    return child;
  }) as unknown as Parameters<typeof createJsonEditApiMiddleware>[0]["spawn"];

  beforeAll(async () => {
    repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "json-edit-api-"));
    fs.mkdirSync(path.join(repoRoot, "json-edit"), { recursive: true });
    fs.writeFileSync(
      path.join(repoRoot, "json-edit", "stores.json"),
      `${JSON.stringify(STORES, null, 2)}\n`,
      "utf-8"
    );
    fs.writeFileSync(
      path.join(repoRoot, "json-edit", "area.geojson"),
      JSON.stringify({ type: "Point", coordinates: [137.29, 36.68] }),
      "utf-8"
    );
    const middleware = createJsonEditApiMiddleware({
      repoRoot,
      spawn: fakeSpawn,
      env: { PYTHON: "fake-python" },
      populationTimeoutMs: 250,
      generateTimeoutMs: 250,
      maxOutputChars: 500,
    });
    server = http.createServer((req, res) => {
      middleware(req, res, () => {
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/plain");
        res.end(`next:${req.url}`);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
    fs.rmSync(repoRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    spawnCalls.length = 0;
    generateExitCode = 0;
    spawnErrorMessage = null;
    populationMode = "ok";
    hangHelper = false;
    fs.writeFileSync(
      path.join(repoRoot, "json-edit", "stores.json"),
      `${JSON.stringify(STORES, null, 2)}\n`,
      "utf-8"
    );
  });

  it("reads, posts, and rejects invalid stores config", async () => {
    const getRes = await fetch(`${baseUrl}/json-edit/api/config`);
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({
      ok: true,
      path: "json-edit/stores.json",
      config: STORES,
    });

    const nextConfig = { ...STORES, scale: 20 };
    const postRes = await fetch(`${baseUrl}/json-edit/api/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(nextConfig),
    });
    expect(postRes.status).toBe(200);
    expect(await postRes.json()).toEqual({ ok: true, path: "json-edit/stores.json" });
    expect(
      JSON.parse(fs.readFileSync(path.join(repoRoot, "json-edit", "stores.json"), "utf-8"))
    ).toEqual(nextConfig);

    const badRes = await fetch(`${baseUrl}/json-edit/api/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify([]),
    });
    expect(badRes.status).toBe(400);
    expect(await badRes.json()).toEqual({
      error: "stores.json の内容は JSON オブジェクトにしてください",
    });

    const methodRes = await fetch(`${baseUrl}/json-edit/api/config`, {
      method: "DELETE",
    });
    expect(methodRes.status).toBe(405);
    expect(await methodRes.json()).toEqual({ error: "method not allowed" });
  });

  it("manages named presets with exact path and method behavior", async () => {
    const listRes = await fetch(`${baseUrl}/json-edit/api/configs`);
    expect(listRes.status).toBe(200);
    expect(await listRes.json()).toEqual({ ok: true, configs: [] });

    const preset = { ...STORES, scale: 7 };
    const createRes = await fetch(`${baseUrl}/json-edit/api/configs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "設定A.json", config: preset }),
    });
    expect(createRes.status).toBe(200);
    expect(await createRes.json()).toEqual({ ok: true, name: "設定A" });
    expect(
      JSON.parse(
        fs.readFileSync(path.join(repoRoot, "json-edit", "configs", "設定A.json"), "utf-8")
      )
    ).toEqual(preset);

    const list2 = await (await fetch(`${baseUrl}/json-edit/api/configs`)).json();
    expect(list2.configs).toHaveLength(1);
    expect(list2.configs[0]).toMatchObject({ name: "設定A", file: "設定A.json" });
    expect(Number.isNaN(Date.parse(list2.configs[0].savedAt))).toBe(false);

    const getPreset = await fetch(
      `${baseUrl}/json-edit/api/configs/${encodeURIComponent("設定A")}`
    );
    expect(getPreset.status).toBe(200);
    expect(await getPreset.json()).toEqual({ ok: true, name: "設定A", config: preset });

    const updated = { ...preset, scale: 8 };
    const putRes = await fetch(`${baseUrl}/json-edit/api/configs/${encodeURIComponent("設定A")}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updated),
    });
    expect(putRes.status).toBe(200);
    const postDetailRes = await fetch(
      `${baseUrl}/json-edit/api/configs/${encodeURIComponent("設定A")}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(preset),
      }
    );
    expect(postDetailRes.status).toBe(200);
    expect(
      await (await fetch(`${baseUrl}/json-edit/api/configs/${encodeURIComponent("設定A")}`)).json()
    ).toEqual({ ok: true, name: "設定A", config: preset });

    const badNameRes = await fetch(`${baseUrl}/json-edit/api/configs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "../escape", config: preset }),
    });
    expect(badNameRes.status).toBe(400);
    expect(await badNameRes.json()).toEqual({
      ok: false,
      error: "プリセット名に使えない文字が含まれています",
    });

    const missingRes = await fetch(
      `${baseUrl}/json-edit/api/configs/${encodeURIComponent("missing")}`
    );
    expect(missingRes.status).toBe(400);
    expect(await missingRes.json()).toEqual({
      ok: false,
      error: "プリセットが見つかりません: missing",
    });

    const deleteRes = await fetch(
      `${baseUrl}/json-edit/api/configs/${encodeURIComponent("設定A")}`,
      { method: "DELETE" }
    );
    expect(deleteRes.status).toBe(200);
    expect(await deleteRes.json()).toEqual({ ok: true, name: "設定A" });
    expect(fs.existsSync(path.join(repoRoot, "json-edit", "configs", "設定A.json"))).toBe(false);

    const methodRes = await fetch(`${baseUrl}/json-edit/api/configs`, {
      method: "PUT",
    });
    expect(methodRes.status).toBe(405);
    expect(await methodRes.json()).toEqual({ ok: false, error: "method not allowed" });
  });

  it("reads geojson inside json-edit only", async () => {
    const okRes = await fetch(
      `${baseUrl}/json-edit/api/geojson?path=${encodeURIComponent("area.geojson")}`
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({
      ok: true,
      data: { type: "Point", coordinates: [137.29, 36.68] },
    });

    const outsideRes = await fetch(
      `${baseUrl}/json-edit/api/geojson?path=${encodeURIComponent("../outside.geojson")}`
    );
    expect(outsideRes.status).toBe(400);
    expect(await outsideRes.json()).toEqual({
      ok: false,
      error: "path must stay inside json-edit/",
    });

    const missingRes = await fetch(
      `${baseUrl}/json-edit/api/geojson?path=${encodeURIComponent("missing.geojson")}`
    );
    expect(missingRes.status).toBe(400);
    expect(await missingRes.json()).toEqual({
      ok: false,
      error: "GeoJSON file not found: missing.geojson",
    });
  });

  it("runs population helper with unchanged spawn contract and JSON responses", async () => {
    const payload = { trade_area: { type: "radius" }, audience: [] };
    const res = await fetch(`${baseUrl}/json-edit/api/population`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, echo: payload });
    expect(spawnCalls).toHaveLength(1);
    expect(spawnCalls[0]).toMatchObject({
      command: "fake-python",
      args: ["json-edit/mesh_population.py"],
      options: {
        cwd: repoRoot,
        env: { PYTHON: "fake-python", PYTHONUTF8: "1" },
      },
      input: JSON.stringify(payload),
    });

    populationMode = "error-line";
    const errorLineRes = await fetch(`${baseUrl}/json-edit/api/population`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    expect(errorLineRes.status).toBe(400);
    expect(await errorLineRes.json()).toEqual({ ok: false, error: "bad input" });

    populationMode = "fail-empty";
    const failRes = await fetch(`${baseUrl}/json-edit/api/population`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    expect(failRes.status).toBe(400);
    expect(await failRes.json()).toEqual({ ok: false, error: "helper failed" });

    const invalidJsonRes = await fetch(`${baseUrl}/json-edit/api/population`, {
      method: "POST",
      body: "{bad",
    });
    expect(invalidJsonRes.status).toBe(400);
    expect((await invalidJsonRes.json()).ok).toBe(false);
  });

  it("runs generate helper with unchanged spawn contract and exit handling", async () => {
    const okRes = await fetch(`${baseUrl}/json-edit/api/generate`, { method: "POST" });
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({
      ok: true,
      exitCode: 0,
      output: "generated output\nstderr line\n",
    });
    expect(spawnCalls[0]).toMatchObject({
      command: "fake-python",
      args: ["json-edit/generate.py"],
      options: {
        cwd: repoRoot,
        env: { PYTHON: "fake-python", PYTHONUTF8: "1" },
      },
    });

    generateExitCode = 2;
    const failRes = await fetch(`${baseUrl}/json-edit/api/generate`, { method: "POST" });
    expect(failRes.status).toBe(400);
    expect(await failRes.json()).toEqual({
      ok: false,
      exitCode: 2,
      output: "generated output\nstderr line\n",
    });

    spawnErrorMessage = "spawn failed";
    const spawnRes = await fetch(`${baseUrl}/json-edit/api/generate`, { method: "POST" });
    expect(spawnRes.status).toBe(500);
    expect(await spawnRes.json()).toEqual({
      ok: false,
      error: "spawn failed",
      output: "",
    });
  });

  it("rejects reserved, trailing-dot, and case-colliding preset names", async () => {
    const createRes = await fetch(`${baseUrl}/json-edit/api/configs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "CaseName", config: STORES }),
    });
    expect(createRes.status).toBe(200);

    const collision = await fetch(`${baseUrl}/json-edit/api/configs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "casename", config: STORES }),
    });
    expect(collision.status).toBe(400);
    expect(await collision.json()).toEqual({
      ok: false,
      error: "同名のプリセットが既に存在します: CaseName",
    });

    for (const [name, error] of [
      ["CON", "Windowsの予約名はプリセット名に使えません"],
      ["trailing.", "プリセット名の末尾にドットや空白は使えません"],
    ]) {
      const res = await fetch(`${baseUrl}/json-edit/api/configs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, config: STORES }),
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ ok: false, error });
    }
    expect(fs.readdirSync(path.join(repoRoot, "json-edit", "configs"))).not.toContain(
      expect.stringContaining(".tmp")
    );
    await fetch(`${baseUrl}/json-edit/api/configs/${encodeURIComponent("CaseName")}`, {
      method: "DELETE",
    });
  });

  it("binds generate to a config snapshot and cleans up the snapshot file", async () => {
    const config = { ...STORES, scale: 42 };
    const res = await fetch(`${baseUrl}/json-edit/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stores: "json-edit/stores.json", config }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      exitCode: 0,
      output: "generated output\nstderr line\n",
    });
    expect(spawnCalls).toHaveLength(1);
    expect(spawnCalls[0].args[0]).toBe("json-edit/generate.py");
    expect(spawnCalls[0].args[1]).toBe("--stores");
    expect(spawnCalls[0].args[2]).toMatch(/\.snapshot\.json$/);
    expect(fs.readdirSync(path.join(repoRoot, "json-edit"))).not.toContain(
      spawnCalls[0].args[2].split("/").pop()
    );

    const outside = await fetch(`${baseUrl}/json-edit/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stores: "package.json", config }),
    });
    expect(outside.status).toBe(400);
    expect(await outside.json()).toEqual({
      ok: false,
      error: "stores path must stay inside json-edit/",
    });

    const invalid = await fetch(`${baseUrl}/json-edit/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config: [] }),
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({
      ok: false,
      error: "config must be an object",
    });
  });

  it("times out hanging helpers and rejects concurrent generate calls", async () => {
    hangHelper = true;
    const popRes = await fetch(`${baseUrl}/json-edit/api/population`, {
      method: "POST",
      body: JSON.stringify({ trade_area: {} }),
    });
    expect(popRes.status).toBe(504);
    expect(await popRes.json()).toEqual({
      ok: false,
      error: "population helper timed out",
    });

    const first = fetch(`${baseUrl}/json-edit/api/generate`, { method: "POST" });
    for (let i = 0; i < 50; i++) {
      if (spawnCalls.some((call) => call.args[0] === "json-edit/generate.py")) break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const second = await fetch(`${baseUrl}/json-edit/api/generate`, { method: "POST" });
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({
      ok: false,
      error: "generate is already running",
    });
    const firstRes = await first;
    expect(firstRes.status).toBe(504);
    expect(await firstRes.json()).toEqual({
      ok: false,
      error: "generate timed out",
      output: "",
    });
  });

  it("queues population requests beyond the configured concurrency limit", async () => {
    const pending: Array<() => void> = [];
    let spawned = 0;
    const queuedSpawn = ((_command: string, args: string[]) => {
      const child = new EventEmitter() as EventEmitter & {
        stdout: EventEmitter;
        stderr: EventEmitter;
        stdin: { write: (chunk: Buffer | string) => boolean; end: () => void };
      };
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      let input = "";
      child.stdin = {
        write: (chunk: Buffer | string) => {
          input += chunk.toString();
          return true;
        },
        end: () => {
          if (args[0] !== "json-edit/mesh_population.py") return;
          spawned += 1;
          pending.push(() => {
            const payload = JSON.parse(input);
            child.stdout.emit(
              "data",
              Buffer.from(`${JSON.stringify({ ok: true, echo: payload })}\n`)
            );
            child.emit("close", 0);
          });
        },
      };
      return child;
    }) as unknown as Parameters<typeof createJsonEditApiMiddleware>[0]["spawn"];
    const middleware = createJsonEditApiMiddleware({
      repoRoot,
      spawn: queuedSpawn,
      env: { PYTHON: "fake-python" },
      maxPopulationConcurrent: 1,
    });
    const queueServer = http.createServer((req, res) => {
      middleware(req, res, () => {
        res.statusCode = 404;
        res.end();
      });
    });
    await new Promise<void>((resolve) => queueServer.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(queueServer.address() as AddressInfo).port}`;
    try {
      const first = fetch(`${url}/json-edit/api/population`, {
        method: "POST",
        body: JSON.stringify({ id: 1 }),
      });
      // Establish arrival order; concurrent fetch calls need not reach HTTP in order.
      await vi.waitFor(() => expect(pending).toHaveLength(1));
      const second = fetch(`${url}/json-edit/api/population`, {
        method: "POST",
        body: JSON.stringify({ id: 2 }),
      });
      for (let i = 0; i < 50 && pending.length < 1; i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(spawned).toBe(1);
      pending[0]();
      const firstRes = await first;
      expect(firstRes.status).toBe(200);
      expect(await firstRes.json()).toEqual({ ok: true, echo: { id: 1 } });
      for (let i = 0; i < 50 && pending.length < 2; i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      expect(spawned).toBe(2);
      pending[1]();
      const secondRes = await second;
      expect(secondRes.status).toBe(200);
      expect(await secondRes.json()).toEqual({ ok: true, echo: { id: 2 } });
      const third = fetch(`${url}/json-edit/api/population`, {
        method: "POST",
        body: JSON.stringify({ id: 3 }),
      });
      await vi.waitFor(() => expect(pending).toHaveLength(3));
      pending[2]();
      expect(await (await third).json()).toEqual({ ok: true, echo: { id: 3 } });
    } finally {
      queueServer.closeAllConnections?.();
      await new Promise<void>((resolve, reject) =>
        queueServer.close((error) => (error ? reject(error) : resolve()))
      );
    }
  });

  it("rewrites the launcher folder URL and passes other paths through", async () => {
    const res = await fetch(`${baseUrl}/json-edit/`);
    expect(await res.text()).toBe("next:/json-edit/index.html");
    const assetRes = await fetch(`${baseUrl}/json-edit/app.js`);
    expect(await assetRes.text()).toBe("next:/json-edit/app.js");
  });
});
