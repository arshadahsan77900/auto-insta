const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const LOG = path.join(__dirname, "check_status.txt");
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  fs.appendFileSync(LOG, line);
}

fs.writeFileSync(LOG, "--- Status Check ---\n");

// Check node_modules
const projectRoot = path.join(__dirname, "..");
const nmPath = path.join(projectRoot, "node_modules");
log("node_modules exists: " + fs.existsSync(nmPath));

if (fs.existsSync(nmPath)) {
  const pkgs = ["@ffmpeg-installer/ffmpeg", "@remotion/renderer", "@remotion/install-whisper-cpp", "onnxruntime-node", "express"];
  for (const pkg of pkgs) {
    const exists = fs.existsSync(path.join(nmPath, pkg));
    log("  " + pkg + ": " + (exists ? "INSTALLED" : "MISSING"));
  }
}

// Check dist
const distPath = path.join(projectRoot, "dist");
log("dist exists: " + fs.existsSync(distPath));
if (fs.existsSync(distPath)) {
  log("dist/index.js exists: " + fs.existsSync(path.join(distPath, "index.js")));
}

// Check .env
const envPath = path.join(projectRoot, ".env");
if (fs.existsSync(envPath)) {
  const env = fs.readFileSync(envPath, "utf-8");
  log("DOCKER setting in .env: " + (env.match(/DOCKER=.*/)?.[0] || "NOT SET"));
}

// Check Docker
try {
  const result = execSync("docker version --format '{{.Server.Version}}'", { timeout: 5000, stdio: 'pipe' });
  log("Docker server version: " + result.toString().trim());
} catch (e) {
  log("Docker NOT available: " + (e.stderr ? e.stderr.toString().substring(0, 100) : e.message.substring(0, 100)));
}

// Check what videos exist
const videosDir = path.join(__dirname, "videos");
if (fs.existsSync(videosDir)) {
  const files = fs.readdirSync(videosDir);
  log("Videos in automation/videos/:");
  for (const f of files) {
    const stat = fs.statSync(path.join(videosDir, f));
    log("  " + f + " (" + (stat.size / 1024 / 1024).toFixed(2) + " MB)");
  }
}

// Check progress
const progressPath = path.join(__dirname, "progress.json");
if (fs.existsSync(progressPath)) {
  const progress = JSON.parse(fs.readFileSync(progressPath, "utf-8"));
  log("Progress: currentIndex=" + progress.currentIndex);
  log("Completed topics: " + progress.completedTopics.length);
}

// Check topics 
const topicsPath = path.join(__dirname, "topics.json");
if (fs.existsSync(topicsPath)) {
  const topics = JSON.parse(fs.readFileSync(topicsPath, "utf-8"));
  const progress = JSON.parse(fs.readFileSync(progressPath, "utf-8"));
  if (topics[progress.currentIndex]) {
    log("Next topic: " + topics[progress.currentIndex]);
  }
}

log("--- Check Complete ---");
