const { execSync, exec } = require("child_process");
const fs = require("fs");

const LOG = "docker_restart_log.txt";
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  fs.appendFileSync(LOG, line);
  process.stdout.write(line);
}

fs.writeFileSync(LOG, `--- Docker Restart at ${new Date().toISOString()} ---\n`);

async function main() {
  try {
    // Step 1: Shutdown WSL
    log("Shutting down WSL...");
    try {
      execSync("wsl --shutdown", { timeout: 15000 });
      log("WSL shutdown OK");
    } catch (e) {
      log("WSL shutdown error (may be OK): " + e.message);
    }

    await new Promise(r => setTimeout(r, 3000));

    // Step 2: Kill Docker processes
    log("Killing Docker processes...");
    try {
      execSync('taskkill /F /IM "Docker Desktop.exe"', { stdio: 'pipe', timeout: 10000 });
      log("Docker Desktop killed");
    } catch (e) { log("Docker Desktop was not running or kill failed"); }

    try {
      execSync('taskkill /F /IM "com.docker.backend.exe"', { stdio: 'pipe', timeout: 10000 });
    } catch (e) {}
    try {
      execSync('taskkill /F /IM "com.docker.service"', { stdio: 'pipe', timeout: 10000 });
    } catch (e) {}

    await new Promise(r => setTimeout(r, 5000));

    // Step 3: Start Docker Desktop
    log("Starting Docker Desktop...");
    exec('"C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe"');

    // Step 4: Wait for Docker to be ready
    log("Waiting for Docker to start (this may take 1-2 minutes)...");
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 10000));
      try {
        const result = execSync("docker info", { timeout: 10000, stdio: 'pipe' });
        log("Docker is READY!");
        log(result.toString().split("\n").slice(0, 5).join("\n"));
        return true;
      } catch (e) {
        const msg = e.stderr ? e.stderr.toString().trim() : e.message;
        log(`Attempt ${i+1}/30 - not ready: ${msg.substring(0, 100)}`);
      }
    }
    log("Docker failed to start after 5 minutes");
    return false;
  } catch (e) {
    log("FATAL: " + e.message);
    return false;
  }
}

main().then(ok => {
  if (ok) {
    log("=== Docker restart SUCCESS ===");
  } else {
    log("=== Docker restart FAILED ===");
  }
  process.exit(ok ? 0 : 1);
});
