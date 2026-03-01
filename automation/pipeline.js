/**
 * Complete pipeline: Start server -> Create video -> Upload to Instagram
 * Topic: "A small act of honesty that changed everything" (index 2)
 */
const { spawn } = require("child_process");
const http = require("http");
const fs = require("fs");
const path = require("path");

const LOG = path.join(__dirname, "pipeline_log.txt");
const PROJECT_ROOT = path.join(__dirname, "..");

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  fs.appendFileSync(LOG, line);
  process.stdout.write(line);
}

fs.writeFileSync(LOG, `--- Pipeline started at ${new Date().toISOString()} ---\n`);

// Read progress and topics
const progress = JSON.parse(fs.readFileSync(path.join(__dirname, "progress.json"), "utf-8"));
const topics = JSON.parse(fs.readFileSync(path.join(__dirname, "topics.json"), "utf-8"));
const nextTopic = topics.topics[progress.currentIndex];
log(`Next topic (index ${progress.currentIndex}): "${nextTopic}"`);

const GROQ_API_KEY = process.env.GROQ_API_KEY || "";
const SERVER_URL = "http://localhost:3123";

function httpRequest(method, url, body) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port,
      path: urlObj.pathname + urlObj.search,
      method: method,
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
    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port,
      path: urlObj.pathname + urlObj.search,
      method: "GET",
    };
    const req = http.request(options, (res) => {
      const file = fs.createWriteStream(destPath);
      res.pipe(file);
      file.on("finish", () => {
        file.close();
        resolve(destPath);
      });
    });
    req.on("error", reject);
    req.end();
  });
}

async function generateScript(topic) {
  log("Generating script with Groq AI...");
  const prompt = `Write a short, engaging motivational story or monologue about: "${topic}".
It should be 150-200 words, emotionally engaging, with a clear beginning, middle, and end.
Start directly with the story - no titles, headers, or introductions.
Write in a conversational, storytelling tone as if narrating to an audience.
Include vivid details and a powerful conclusion.`;

  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      messages: [
        { role: "system", content: "You are a motivational storyteller. Write only the narration text, nothing else." },
        { role: "user", content: prompt },
      ],
      max_tokens: 500,
      temperature: 0.9,
    }),
  });

  const data = await response.json();
  if (!data.choices || !data.choices[0]) {
    throw new Error("Groq API error: " + JSON.stringify(data));
  }
  const script = data.choices[0].message.content.trim();
  log("Script generated (" + script.length + " chars)");
  log("Script: " + script);
  return script;
}

async function waitForServer(maxAttempts = 180) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const result = await httpRequest("GET", SERVER_URL + "/health");
      if (result.status === 200) {
        log("Server is ready!");
        return true;
      }
    } catch (e) {
      // not ready yet
    }
    if (i % 10 === 0) log(`Waiting for server... (attempt ${i + 1}/${maxAttempts})`);
    await new Promise((r) => setTimeout(r, 10000));
  }
  return false;
}

async function pollVideoStatus(videoId, maxMinutes = 30) {
  const maxAttempts = maxMinutes * 6; // check every 10 seconds
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const result = await httpRequest("GET", `${SERVER_URL}/api/short-video/${videoId}/status`);
      const statusData = JSON.parse(result.data);
      const status = statusData.status;
      
      if (i % 6 === 0) log(`Video ${videoId} status: ${JSON.stringify(statusData)} (check ${i + 1})`);
      
      if (status === "ready") {
        log("Video is ready!");
        return "ready";
      }
      if (status === "failed") {
        log("Video creation FAILED: " + JSON.stringify(statusData));
        return "failed";
      }
    } catch (e) {
      log("Error polling status: " + e.message);
    }
    await new Promise((r) => setTimeout(r, 10000));
  }
  log("Timed out waiting for video");
  return "timeout";
}

async function main() {
  try {
    // Step 1: Generate the script
    const narration = await generateScript(nextTopic);
    const searchTerms = ["honesty", "truth", "people", "light"];
    log("Search terms: " + JSON.stringify(searchTerms));

    // Step 2: Check if server is already running
    log("Checking if server is running...");
    let serverReady = false;
    try {
      const health = await httpRequest("GET", SERVER_URL + "/health");
      serverReady = health.status === 200;
    } catch (e) {
      serverReady = false;
    }

    let serverProcess = null;
    if (!serverReady) {
      log("Starting short-video-maker server natively (DOCKER=false)...");
      serverProcess = spawn("node", ["dist/index.js"], {
        cwd: PROJECT_ROOT,
        env: { ...process.env, DOCKER: "false" },
        stdio: ["pipe", "pipe", "pipe"],
        detached: false,
      });

      serverProcess.stdout.on("data", (data) => {
        const msg = data.toString().trim();
        if (msg) log("[SERVER OUT] " + msg);
      });
      serverProcess.stderr.on("data", (data) => {
        const msg = data.toString().trim();
        if (msg) log("[SERVER ERR] " + msg);
      });
      serverProcess.on("exit", (code) => log("[SERVER] Exited with code " + code));
      
      serverReady = await waitForServer(180);
      if (!serverReady) {
        log("ERROR: Server failed to start after 30 minutes");
        if (serverProcess) serverProcess.kill();
        process.exit(1);
      }
    } else {
      log("Server already running!");
    }

    // Step 3: Create video via API
    // API: POST /api/short-video
    // Body: { scenes: [{ text, searchTerms }], config: { music, orientation, voice, ... } }
    const apiBody = {
      scenes: [
        {
          text: narration,
          searchTerms: searchTerms,
        }
      ],
      config: {
        music: "hopeful",
        orientation: "portrait",
        voice: "af_heart",
        captionPosition: "bottom",
        musicVolume: "medium",
        paddingBack: 1500,
      },
    };

    log("Sending video creation request...");
    log("API body: " + JSON.stringify(apiBody).substring(0, 500));

    const createResult = await httpRequest("POST", SERVER_URL + "/api/short-video", apiBody);
    log("Create response: " + createResult.status + " - " + createResult.data);

    if (createResult.status !== 201) {
      throw new Error("Failed to create video: " + createResult.data);
    }

    const { videoId } = JSON.parse(createResult.data);
    log("Video ID: " + videoId);

    // Step 4: Poll for video completion
    const finalStatus = await pollVideoStatus(videoId, 30);
    if (finalStatus !== "ready") {
      throw new Error("Video creation failed or timed out with status: " + finalStatus);
    }

    // Step 5: Download the video
    const videoFileName = `video_${String(progress.currentIndex + 1).padStart(3, "0")}_${videoId}.mp4`;
    const videoDestPath = path.join(__dirname, "videos", videoFileName);
    
    log("Downloading video...");
    await httpGetBinary(`${SERVER_URL}/api/short-video/${videoId}`, videoDestPath);
    
    const stats = fs.statSync(videoDestPath);
    log(`Video downloaded: ${videoDestPath} (${(stats.size / 1024 / 1024).toFixed(2)} MB)`);

    // Step 6: Update progress
    progress.completedTopics.push({
      index: progress.currentIndex,
      topic: nextTopic,
      videoId: videoId,
      videoPath: videoDestPath,
      script: narration,
      searchTerms: searchTerms,
      completedAt: new Date().toISOString(),
    });
    progress.currentIndex++;
    fs.writeFileSync(path.join(__dirname, "progress.json"), JSON.stringify(progress, null, 2));
    log("Progress updated! Next index: " + progress.currentIndex);
    
    log("=== VIDEO CREATION COMPLETE ===");
    log("Video path: " + videoDestPath);
    log("Now run: node ig-upload-v2.js to upload to Instagram");
  } catch (err) {
    log("PIPELINE ERROR: " + err.message);
    log("Stack: " + err.stack);
    process.exit(1);
  }
}

main();
