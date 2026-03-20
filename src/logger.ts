function log(level: string, msg: string, extra?: Record<string, unknown>) {
  const entry: Record<string, unknown> = { level, msg, ts: Date.now() };
  if (extra) Object.assign(entry, extra);
  const out = JSON.stringify(entry);
  if (level === "error") {
    process.stderr.write(out + "\n");
  } else {
    process.stdout.write(out + "\n");
  }
}

export const logger = {
  info: (msg: string, extra?: Record<string, unknown>) => log("info", msg, extra),
  error: (msg: string, extra?: Record<string, unknown>) => log("error", msg, extra),
};
