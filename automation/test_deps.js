// Test if critical native dependencies load correctly
const fs = require("fs");
const path = require("path");
const results = [];

function test(name, fn) {
  try {
    fn();
    results.push(`${name}: OK`);
  } catch (e) {
    results.push(`${name}: ERROR - ${e.message}`);
  }
}

test("sharp", () => require("sharp"));
test("onnxruntime-node", () => require("onnxruntime-node"));
test("esbuild", () => require("esbuild"));
test("express", () => require("express"));
test("zod", () => require("zod"));
test("pino", () => require("pino"));
test("dotenv", () => require("dotenv"));
test("fs-extra", () => require("fs-extra"));
test("fluent-ffmpeg", () => require("fluent-ffmpeg"));

const output = results.join("\n") + "\n";
fs.writeFileSync(path.join(__dirname, "dep_test_results.txt"), output);
console.log(output);
