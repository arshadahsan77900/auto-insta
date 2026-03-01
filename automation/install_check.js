const fs = require("fs");
const path = require("path");

const LOG = path.join(__dirname, "install_check.txt");
const projectRoot = path.join(__dirname, "..");
const nmPath = path.join(projectRoot, "node_modules");

let out = "--- Install Check at " + new Date().toISOString() + " ---\n";

out += "node_modules exists: " + fs.existsSync(nmPath) + "\n";

if (fs.existsSync(nmPath)) {
  const pkgs = [
    "@ffmpeg-installer/ffmpeg", 
    "@remotion/renderer",
    "@remotion/install-whisper-cpp",
    "express",
    "fluent-ffmpeg",
    "pino",
    "dotenv",
    "fs-extra"
  ];
  for (const pkg of pkgs) {
    const exists = fs.existsSync(path.join(nmPath, pkg));
    out += "  " + pkg + ": " + (exists ? "OK" : "MISSING") + "\n";
  }
  
  // Count packages
  try {
    const pnpmDir = path.join(nmPath, ".pnpm");
    if (fs.existsSync(pnpmDir)) {
      const count = fs.readdirSync(pnpmDir).length;
      out += "Total .pnpm entries: " + count + "\n";
    }
  } catch (e) {
    out += "Error counting: " + e.message + "\n";
  }
}

out += "--- Done ---\n";
fs.writeFileSync(LOG, out);
console.log(out);
