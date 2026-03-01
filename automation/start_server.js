// Start the server and capture all output to a log file
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const PROJECT_ROOT = path.join(__dirname, "..");
const LOG = path.join(__dirname, "server_log.txt");

fs.writeFileSync(LOG, `=== Server start at ${new Date().toISOString()} ===\n`);

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  fs.appendFileSync(LOG, line);
}

log("Starting node dist/index.js...");

const proc = spawn("node", ["dist/index.js"], {
  cwd: PROJECT_ROOT,
  env: { ...process.env, DOCKER: "false" },
  stdio: ["pipe", "pipe", "pipe"],
});

proc.stdout.on("data", (data) => {
  const msg = data.toString();
  log("[STDOUT] " + msg.trim());
});

proc.stderr.on("data", (data) => {
  const msg = data.toString();
  log("[STDERR] " + msg.trim());
});

proc.on("exit", (code) => {
  log("[EXIT] Process exited with code " + code);
});

proc.on("error", (err) => {
  log("[ERROR] " + err.message);
});

// Keep running
setInterval(() => {
  log("[ALIVE] Server wrapper still running...");
}, 60000);

log("Server process spawned, PID: " + proc.pid);
