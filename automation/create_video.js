// Step 1: Generate script with Groq AI
// Step 2: Create video via the running server API
// Step 3: Poll for completion and download
const fs = require("fs");
const path = require("path");
const http = require("http");

const LOG = path.join(__dirname, "create_video_log.txt");
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  fs.appendFileSync(LOG, line);
  process.stdout.write(line);
}
fs.writeFileSync(LOG, `=== Create Video started at ${new Date().toISOString()} ===\n`);

const GROQ_API_KEY = process.env.GROQ_API_KEY || "";
const SERVER_URL = "http://localhost:3123";

const progress = JSON.parse(fs.readFileSync(path.join(__dirname, "progress.json"), "utf-8"));
const topics = JSON.parse(fs.readFileSync(path.join(__dirname, "topics.json"), "utf-8"));
const nextTopic = topics.topics[progress.currentIndex];
log(`Topic (index ${progress.currentIndex}): "${nextTopic}"`);

function httpRequest(method, url, body) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port,
      path: urlObj.pathname + urlObj.search,
      method,
      headers: { "Content-Type": "application/json" },
    };
    const req = http.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => resolve({ status: res.statusCode, data }));
    });
    req.on("error", reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function httpGetBinary(url, destPath) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    http.get({ hostname: urlObj.hostname, port: urlObj.port, path: urlObj.pathname }, (res) => {
      const file = fs.createWriteStream(destPath);
      res.pipe(file);
      file.on("finish", () => { file.close(); resolve(destPath); });
    }).on("error", reject);
  });
}

async function generateScript(topic) {
  log("Generating script with Groq AI...");
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      messages: [
        { role: "system", content: "You are a motivational storyteller. Write only the narration text, nothing else. No titles, headers, or labels." },
        { role: "user", content: `Write a short, engaging motivational story about: "${topic}". 150-200 words, emotionally engaging, conversational tone, vivid details, powerful conclusion. Start directly with the story.` },
      ],
      max_tokens: 500,
      temperature: 0.9,
    }),
  });
  const data = await response.json();
  if (!data.choices?.[0]) throw new Error("Groq error: " + JSON.stringify(data));
  return data.choices[0].message.content.trim();
}

async function pollStatus(videoId, maxMinutes = 30) {
  const maxChecks = maxMinutes * 6;
  for (let i = 0; i < maxChecks; i++) {
    try {
      const r = await httpRequest("GET", `${SERVER_URL}/api/short-video/${videoId}/status`);
      const d = JSON.parse(r.data);
      if (i % 6 === 0) log(`Status: ${JSON.stringify(d)} (check ${i + 1})`);
      if (d.status === "ready") return "ready";
      if (d.status === "failed") { log("FAILED: " + JSON.stringify(d)); return "failed"; }
    } catch (e) { log("Poll error: " + e.message); }
    await new Promise((r) => setTimeout(r, 10000));
  }
  return "timeout";
}

async function main() {
  // Step 1: Generate script
  const narration = await generateScript(nextTopic);
  log("Script: " + narration);
  log("Script length: " + narration.length + " chars");

  // Step 2: Create video
  const apiBody = {
    scenes: [{ text: narration, searchTerms: ["honesty", "truth", "light", "people"] }],
    config: {
      music: "hopeful",
      orientation: "portrait",
      voice: "af_heart",
      captionPosition: "bottom",
      musicVolume: "medium",
      paddingBack: 1500,
    },
  };
  log("Creating video...");
  const createRes = await httpRequest("POST", SERVER_URL + "/api/short-video", apiBody);
  log("Create response: " + createRes.status + " " + createRes.data);
  if (createRes.status !== 201) throw new Error("Create failed: " + createRes.data);
  
  const { videoId } = JSON.parse(createRes.data);
  log("Video ID: " + videoId);

  // Step 3: Poll for completion
  const status = await pollStatus(videoId, 30);
  if (status !== "ready") throw new Error("Video " + status);

  // Step 4: Download
  const videoFile = `video_${String(progress.currentIndex + 1).padStart(3, "0")}_${videoId}.mp4`;
  const dest = path.join(__dirname, "videos", videoFile);
  log("Downloading video to: " + dest);
  await httpGetBinary(`${SERVER_URL}/api/short-video/${videoId}`, dest);
  const size = fs.statSync(dest).size;
  log(`Downloaded: ${(size / 1024 / 1024).toFixed(2)} MB`);

  // Step 5: Update progress
  progress.completedTopics.push({
    index: progress.currentIndex,
    topic: nextTopic,
    videoId,
    videoPath: dest,
    script: narration,
    searchTerms: ["honesty", "truth", "light", "people"],
    completedAt: new Date().toISOString(),
  });
  progress.currentIndex++;
  fs.writeFileSync(path.join(__dirname, "progress.json"), JSON.stringify(progress, null, 2));
  
  log("=== DONE === Video: " + dest);
  // Write a marker file so we know the video path
  fs.writeFileSync(path.join(__dirname, "latest_video.txt"), dest);
}

main().catch((e) => {
  log("ERROR: " + e.message + "\n" + e.stack);
  process.exit(1);
});
