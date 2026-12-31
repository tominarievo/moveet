import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createJsonEditApiMiddleware } from "./json-edit-api";

class Response extends EventEmitter {
  destroyed = false;
  statusCode = 200;
  body: { ok?: boolean; error?: string } | undefined;
  setHeader() {}
  end(text: string) {
    this.body = JSON.parse(text);
    this.emit("close");
  }
  disconnect() {
    this.destroyed = true;
    this.emit("close");
  }
}

class Child extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  stdin = Object.assign(new EventEmitter(), { write() {}, end() {} });
  kill = vi.fn(() => true);
  finish() {
    this.stdout.emit("data", Buffer.from('{"ok":true}\n'));
    this.emit("close", 0);
  }
}

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

function harness() {
  const children: Child[] = [];
  const middleware = createJsonEditApiMiddleware({
    repoRoot: process.cwd(),
    maxPopulationConcurrent: 1,
    populationTimeoutMs: 100,
    spawn: (() => {
      const child = new Child();
      children.push(child);
      return child;
    }) as unknown as Parameters<typeof createJsonEditApiMiddleware>[0]["spawn"],
  });
  const request = async () => {
    const req = Object.assign(new EventEmitter(), {
      url: "/json-edit/api/population",
      method: "POST",
    });
    const res = new Response();
    middleware(req as IncomingMessage, res as unknown as ServerResponse, () => {});
    req.emit("data", Buffer.from("{}"));
    req.emit("end");
    await flush();
    return res;
  };
  return { children, request };
}

describe("population queue lifecycle", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("drains repeated queues and can start fresh requests after each batch", async () => {
    const { children, request } = harness();
    for (let batch = 0; batch < 3; batch++) {
      const offset = children.length;
      const responses = [await request(), await request(), await request()];
      expect(children).toHaveLength(offset + 1);
      for (let index = 0; index < 3; index++) {
        children[offset + index].finish();
        await flush();
        expect(responses[index].body).toEqual({ ok: true });
      }
      expect(children).toHaveLength(offset + 3);
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("removes disconnected waiters without ever spawning them", async () => {
    const { children, request } = harness();
    await request();
    const abandoned = await request();
    const next = await request();
    abandoned.disconnect();
    children[0].finish();
    await flush();
    expect(children).toHaveLength(2);
    children[1].finish();
    await flush();
    expect(abandoned.body).toBeUndefined();
    expect(next.body).toEqual({ ok: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("releases a disconnected active request only once when its child closes", async () => {
    const { children, request } = harness();
    const active = await request();
    const second = await request();
    const third = await request();
    active.disconnect();
    await flush();
    expect(children[0].kill).toHaveBeenCalledOnce();
    expect(children).toHaveLength(2);
    children[0].finish();
    await flush();
    expect(children).toHaveLength(2);
    expect(active.body).toBeUndefined();
    children[1].finish();
    await flush();
    children[2].finish();
    expect(second.body).toEqual({ ok: true });
    expect(third.body).toEqual({ ok: true });
  });

  it("bounds queue waits and recovers after a hung helper", async () => {
    const { children, request } = harness();
    const active = await request();
    const second = await request();
    const queued = await request();
    await vi.advanceTimersByTimeAsync(100);
    expect(active.statusCode).toBe(504);
    expect(children[0].kill).toHaveBeenCalledOnce();
    expect(queued.statusCode).toBe(504);
    expect(queued.body?.error).toBe("population queue timed out");
    expect(children).toHaveLength(2);
    children[1].finish();
    expect(second.body).toEqual({ ok: true });
    const fresh = await request();
    children[2].finish();
    expect(fresh.body).toEqual({ ok: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("releases a failed spawn without leaking its slot", async () => {
    const { children, request } = harness();
    const first = await request();
    const second = await request();
    children[0].emit("error", new Error("spawn failed"));
    await flush();
    expect(first.statusCode).toBe(500);
    children[0].emit("close", -1);
    children[1].finish();
    expect(second.body).toEqual({ ok: true });
    const third = await request();
    children[2].finish();
    expect(third.body).toEqual({ ok: true });
  });
});
