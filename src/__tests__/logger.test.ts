import { describe, test, expect } from "bun:test";
import { resolve } from "path";

const PROJECT_ROOT = resolve(import.meta.dir, "../..");

async function runLogger(code: string): Promise<{ stdout: string; stderr: string }> {
  const script = `import { logger } from "./src/logger"; ${code}`;
  const proc = Bun.spawn(["bun", "-e", script], {
    cwd: PROJECT_ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { stdout, stderr };
}

describe("logger", () => {
  test("info() writes to stdout, not stderr", async () => {
    const { stdout, stderr } = await runLogger(`logger.info("hello");`);
    expect(stdout.trim()).not.toBe("");
    expect(stderr.trim()).toBe("");
  });

  test("error() writes to stderr, not stdout", async () => {
    const { stdout, stderr } = await runLogger(`logger.error("bad");`);
    expect(stderr.trim()).not.toBe("");
    expect(stdout.trim()).toBe("");
  });

  test("output is valid JSON with level, msg, ts fields", async () => {
    const { stdout } = await runLogger(`logger.info("test message");`);
    const parsed = JSON.parse(stdout.trim());
    expect(parsed.level).toBe("info");
    expect(parsed.msg).toBe("test message");
    expect(typeof parsed.ts).toBe("number");
  });

  test("error output contains level 'error'", async () => {
    const { stderr } = await runLogger(`logger.error("failure");`);
    const parsed = JSON.parse(stderr.trim());
    expect(parsed.level).toBe("error");
    expect(parsed.msg).toBe("failure");
  });

  test("extra fields are merged into output", async () => {
    const { stdout } = await runLogger(
      `logger.info("with extras", { code: 42, detail: "ok" });`
    );
    const parsed = JSON.parse(stdout.trim());
    expect(parsed.code).toBe(42);
    expect(parsed.detail).toBe("ok");
  });

  test("each log line ends with newline", async () => {
    const { stdout } = await runLogger(`logger.info("line check");`);
    expect(stdout.endsWith("\n")).toBe(true);
  });

  test("info without extra fields has only level, msg, ts", async () => {
    const { stdout } = await runLogger(`logger.info("minimal");`);
    const parsed = JSON.parse(stdout.trim());
    expect(Object.keys(parsed).sort()).toEqual(["level", "msg", "ts"]);
  });
});
