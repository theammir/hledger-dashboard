// A small Chrome DevTools Protocol client for node's inspector, used by
// `make profile` to start and stop the CPU profiler around each scenario. Node 24
// has a WebSocket client built in, so this needs no package.

export interface CpuProfileNode {
  id: number;
  callFrame: { functionName: string; url: string; lineNumber: number; columnNumber: number };
  hitCount?: number;
  children?: number[];
}
export interface CpuProfile {
  nodes: CpuProfileNode[];
  startTime: number;
  endTime: number;
  samples?: number[];
  timeDeltas?: number[];
}

export interface Inspector {
  send<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
  close(): void;
}

/** Connects to the first target of an inspector listening on `host:port`. */
export async function connectInspector(hostPort: string, timeoutMs = 30_000): Promise<Inspector> {
  const deadline = Date.now() + timeoutMs;
  let url: string | undefined;
  while (!url) {
    const targets = await fetch(`http://${hostPort}/json/list`).then(
      (r) => r.json() as Promise<Array<{ webSocketDebuggerUrl: string }>>,
      // Caught: the inspector is not listening yet; try again.
      () => [],
    );
    // The inspector names the address it listens on (0.0.0.0 in the container).
    url = targets[0]?.webSocketDebuggerUrl.replace(/\/\/[^/]+\//, `//${hostPort}/`);
    if (!url) {
      if (Date.now() > deadline) throw new Error(`No inspector at ${hostPort}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let next = 0;
  const pending = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data)) as {
      id?: number;
      result?: unknown;
      error?: { message: string };
    };
    if (message.id === undefined) return;
    const waiting = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) waiting?.reject(new Error(message.error.message));
    else waiting?.resolve(message.result);
  });
  return {
    send<T>(method: string, params: Record<string, unknown> = {}) {
      const id = ++next;
      socket.send(JSON.stringify({ id, method, params }));
      return new Promise<T>((resolve, reject) => {
        pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      });
    },
    close: () => socket.close(),
  };
}

export interface ProfileSummary {
  totalMs: number;
  /** Self time by area: idle (waiting), GC, the server's modules, packages, node. */
  areas: Array<{ area: string; ms: number; share: number }>;
  /** The functions with the most self time, outside idle. */
  functions: Array<{ name: string; where: string; ms: number; share: number }>;
}

/** Where a frame belongs, by its script URL. */
function areaOf(url: string, name: string): string {
  if (name === "(idle)") return "idle (waiting for I/O, child processes, DuckDB threads)";
  if (name === "(garbage collector)") return "garbage collection";
  if (name === "(program)") return "V8 and native code";
  if (url === "") return "native code";
  const pkg = /node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)/.exec(url);
  if (pkg) return `package ${pkg[1]}`;
  const own = /\/server\/dist\/([^/]+(?:\/[^/]+)?)/.exec(url);
  if (own) return `server ${own[1]?.replace(/\.js$/, "")}`;
  if (url.startsWith("node:")) return "node built-ins";
  return url;
}

/** Self time of each frame from the samples, grouped by area and by function. */
export function summarize(profile: CpuProfile, top = 25): ProfileSummary {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map<number, number>();
  const samples = profile.samples ?? [];
  const deltas = profile.timeDeltas ?? [];
  // A sample's time is the gap to the next sample.
  for (let i = 0; i < samples.length; i++) {
    const id = samples[i] ?? 0;
    const us = deltas[i + 1] ?? 0;
    self.set(id, (self.get(id) ?? 0) + us);
  }
  const totalUs = [...self.values()].reduce((s, v) => s + v, 0) || 1;
  const areas = new Map<string, number>();
  const functions = new Map<string, { name: string; where: string; us: number }>();
  for (const [id, us] of self) {
    const node = byId.get(id);
    if (!node) continue;
    const { functionName, url, lineNumber } = node.callFrame;
    const area = areaOf(url, functionName);
    areas.set(area, (areas.get(area) ?? 0) + us);
    if (functionName === "(idle)") continue;
    const where = url
      ? `${url.replace(/^.*\/(server\/dist|node_modules)\//, "$1/")}:${lineNumber + 1}`
      : "";
    const key = `${functionName}@${where}`;
    const entry = functions.get(key) ?? { name: functionName || "(anonymous)", where, us: 0 };
    entry.us += us;
    functions.set(key, entry);
  }
  return {
    totalMs: totalUs / 1000,
    areas: [...areas]
      .map(([area, us]) => ({ area, ms: us / 1000, share: us / totalUs }))
      .sort((a, b) => b.ms - a.ms),
    functions: [...functions.values()]
      .sort((a, b) => b.us - a.us)
      .slice(0, top)
      .map((f) => ({ name: f.name, where: f.where, ms: f.us / 1000, share: f.us / totalUs })),
  };
}
