const fs = require("fs");
const path = require("path");
const https = require("https");
const http = require("http");
const { execSync } = require("child_process");

// FFmpeg binary - try ffmpeg-static (local), then bundled, then system PATH
let FFMPEG_PATH;
try {
  FFMPEG_PATH = require("ffmpeg-static");
} catch (e) {
  const bundledPath = path.join(
    __dirname, "..", "node_modules", ".pnpm",
    "@ffmpeg-installer+win32-x64@4.1.0", "node_modules",
    "@ffmpeg-installer", "win32-x64", "ffmpeg.exe",
  );
  FFMPEG_PATH = fs.existsSync(bundledPath) ? bundledPath : "ffmpeg";
}

// =============================================================
//  CONFIGURATION - Environment variables ya yahan settings change karo
//  GitHub Actions mein ye sab GitHub Secrets se aayenge
// =============================================================
const CONFIG = {
  // Groq API (groq.com) - env: GROQ_API_KEY
  GROK_API_KEY: process.env.GROQ_API_KEY || "",
  GROK_MODEL: process.env.GROQ_MODEL || "llama-3.1-8b-instant",

  // Instagram Account - env: INSTAGRAM_USERNAME, INSTAGRAM_PASSWORD
  INSTAGRAM_USERNAME: process.env.INSTAGRAM_USERNAME || "",
  INSTAGRAM_PASSWORD: process.env.INSTAGRAM_PASSWORD || "",
  INSTAGRAM_UPLOAD: process.env.INSTAGRAM_UPLOAD !== "false", // default true

  // Short Video Maker server
  SERVER_URL: process.env.SERVER_URL || "http://localhost:3123",

  // Video settings
  VIDEO_SETTINGS: {
    paddingBack: 1500,
    music: "chill",
    captionPosition: "bottom",
    captionBackgroundColor: "blue",
    voice: "af_heart",
    orientation: "portrait",
    musicVolume: "high",
  },

  // Paths
  TOPICS_FILE: path.join(__dirname, "topics.json"),
  PROGRESS_FILE: path.join(__dirname, "progress.json"),
  IG_SESSION_FILE: path.join(__dirname, "ig_session.json"),
  VIDEOS_DIR: path.join(__dirname, "videos"),
  LOGS_DIR: path.join(__dirname, "logs"),
};

// =============================================================
//  HELPERS
// =============================================================

function log(msg, type = "INFO") {
  const timestamp = new Date().toISOString();
  const line = `[${timestamp}] [${type}] ${msg}`;
  console.log(line);

  // Also write to daily log file
  const today = new Date().toISOString().split("T")[0];
  const logFile = path.join(CONFIG.LOGS_DIR, `${today}.log`);
  fs.mkdirSync(CONFIG.LOGS_DIR, { recursive: true });
  fs.appendFileSync(logFile, line + "\n");
}

function loadJSON(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf-8"));
}

function saveJSON(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
}

// =============================================================
//  PROGRESS TRACKER
// =============================================================

function getProgress() {
  const progress = loadJSON(CONFIG.PROGRESS_FILE);
  if (!progress) {
    return { completedTopics: [], currentIndex: 0, videos: [] };
  }
  return progress;
}

function saveProgress(progress) {
  saveJSON(CONFIG.PROGRESS_FILE, progress);
}

// =============================================================
//  GROQ AI - Script Generator
// =============================================================

async function generateScriptWithAI(topic) {
  log(`Generating script with Groq AI for topic: "${topic}"`);

  const prompt = `You are a viral short video script writer. Create a short video script for this topic: "${topic}"

RULES:
- Write a compelling, emotional, motivational narration
- Keep it between 80-150 words (for a 30-60 second video)
- Write in simple English that anyone can understand
- Make it storytelling style with a clear lesson at the end
- Do NOT include any stage directions, scene descriptions, or visual notes
- Do NOT include timestamps, speaker labels, or formatting tags
- Just write pure narration text that will be spoken aloud
- Break into 2-4 natural paragraphs
- End with a powerful one-line lesson or moral

Also provide 3-5 relevant search terms for background videos (nature, city, people, etc).

RESPOND IN THIS EXACT JSON FORMAT ONLY (no markdown, no code blocks):
{"narration": "Your narration text here...", "searchTerms": ["term1", "term2", "term3"]}`;

  const requestBody = JSON.stringify({
    model: CONFIG.GROK_MODEL,
    messages: [
      {
        role: "system",
        content:
          "You are a viral short video script writer. Always respond with valid JSON only, no markdown, no extra text.",
      },
      { role: "user", content: prompt },
    ],
    temperature: 0.9,
    max_tokens: 1024,
    response_format: { type: "json_object" },
  });

  return new Promise((resolve, reject) => {
    const options = {
      hostname: "api.groq.com",
      path: "/openai/v1/chat/completions",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${CONFIG.GROK_API_KEY}`,
        "Content-Length": Buffer.byteLength(requestBody),
      },
    };

    const req = https.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try {
          // Remove literal newlines/carriage returns from raw response
          // (Groq sometimes puts them inside JSON string values which breaks parsing)
          const safeData = data.replace(/[\n\r\t]/g, " ");
          const response = JSON.parse(safeData);
          if (response.error) {
            const errMsg =
              typeof response.error === "string"
                ? response.error
                : response.error.message || JSON.stringify(response.error);
            reject(new Error(`Groq API error: ${errMsg}`));
            return;
          }
          const text = response.choices?.[0]?.message?.content || "";

          // Extract JSON object from AI response (ignore any extra text)
          let cleanText = text.trim();
          // Remove markdown code blocks
          if (cleanText.startsWith("```json")) cleanText = cleanText.slice(7);
          else if (cleanText.startsWith("```")) cleanText = cleanText.slice(3);
          if (cleanText.endsWith("```")) cleanText = cleanText.slice(0, -3);
          cleanText = cleanText.trim();

          // Find the JSON object by matching braces
          const startIdx = cleanText.indexOf("{");
          if (startIdx === -1)
            throw new Error("No JSON object found in response");
          let depth = 0;
          let endIdx = -1;
          for (let i = startIdx; i < cleanText.length; i++) {
            if (cleanText[i] === "{") depth++;
            else if (cleanText[i] === "}") {
              depth--;
              if (depth === 0) {
                endIdx = i;
                break;
              }
            }
          }
          if (endIdx === -1)
            throw new Error("Unclosed JSON object in response");
          cleanText = cleanText.substring(startIdx, endIdx + 1);

          // Replace control chars (literal newlines etc) with spaces
          cleanText = cleanText.replace(/[\x00-\x1F\x7F]/g, " ");

          const script = JSON.parse(cleanText);
          // Clean up narration - remove extra spaces
          if (script.narration)
            script.narration = script.narration.replace(/\s+/g, " ").trim();
          log(
            `Script generated successfully (${script.narration.length} chars)`,
          );
          resolve(script);
        } catch (e) {
          reject(
            new Error(
              `Failed to parse Groq response: ${e.message}\nRaw: ${data.substring(0, 500)}`,
            ),
          );
        }
      });
    });

    req.on("error", (e) => reject(e));
    req.write(requestBody);
    req.end();
  });
}

// =============================================================
//  SHORT VIDEO MAKER - Video Creation
// =============================================================

function makeRequest(method, urlPath, body = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(CONFIG.SERVER_URL + urlPath);
    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      method: method,
      headers: { "Content-Type": "application/json" },
    };

    const req = http.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try {
          resolve(JSON.parse(data));
        } catch {
          // If response is binary (video file), return buffer info
          resolve({ raw: true, length: data.length });
        }
      });
    });

    req.on("error", (e) => reject(e));
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function createVideo(script) {
  log("Sending video creation request to Short Video Maker...");

  // Split narration into scenes (by paragraphs)
  const paragraphs = script.narration
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  // Create scenes - each paragraph is a scene with search terms
  const scenes = paragraphs.map((text, i) => ({
    text: text,
    searchTerms: script.searchTerms.slice(0, 3), // use first 3 search terms
  }));

  const requestBody = {
    scenes: scenes,
    config: CONFIG.VIDEO_SETTINGS,
  };

  log(`Video has ${scenes.length} scenes`);
  const result = await makeRequest("POST", "/api/short-video", requestBody);

  if (!result.videoId) {
    throw new Error(`Failed to create video: ${JSON.stringify(result)}`);
  }

  log(`Video created with ID: ${result.videoId}`);
  return result.videoId;
}

async function waitForVideo(videoId, maxWaitMinutes = 30) {
  log(
    `Waiting for video ${videoId} to be ready (max ${maxWaitMinutes} min)...`,
  );

  const startTime = Date.now();
  const maxWaitMs = maxWaitMinutes * 60 * 1000;

  while (Date.now() - startTime < maxWaitMs) {
    try {
      const status = await makeRequest(
        "GET",
        `/api/short-video/${videoId}/status`,
      );

      if (status.status === "ready") {
        log(`Video ${videoId} is READY!`);
        return true;
      } else if (status.status === "failed") {
        log(`Video ${videoId} FAILED!`, "ERROR");
        return false;
      }

      log(`Video status: ${status.status} - waiting 15 seconds...`);
    } catch (e) {
      log(`Error checking status: ${e.message}`, "WARN");
    }

    // Wait 15 seconds before checking again
    await new Promise((r) => setTimeout(r, 15000));
  }

  log(`Video ${videoId} timed out after ${maxWaitMinutes} minutes`, "ERROR");
  return false;
}

async function downloadVideo(videoId, topicIndex) {
  return new Promise((resolve, reject) => {
    const outputDir = CONFIG.VIDEOS_DIR;
    fs.mkdirSync(outputDir, { recursive: true });

    const fileName = `video_${String(topicIndex + 1).padStart(3, "0")}_${videoId}.mp4`;
    const filePath = path.join(outputDir, fileName);

    const url = new URL(`${CONFIG.SERVER_URL}/api/short-video/${videoId}`);
    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      method: "GET",
    };

    const req = http.request(options, (res) => {
      const fileStream = fs.createWriteStream(filePath);
      res.pipe(fileStream);
      fileStream.on("finish", () => {
        fileStream.close();
        const stats = fs.statSync(filePath);
        const sizeMB = (stats.size / 1024 / 1024).toFixed(2);
        log(`Video downloaded: ${fileName} (${sizeMB} MB)`);
        resolve(filePath);
      });
    });

    req.on("error", (e) => reject(e));
    req.end();
  });
}

// =============================================================
//  INSTAGRAM UPLOAD - Auto upload as Reel
// =============================================================

async function uploadToInstagram(videoPath, topic, narration) {
  if (!CONFIG.INSTAGRAM_UPLOAD) {
    log("Instagram upload disabled in config, skipping.");
    return null;
  }
  if (!CONFIG.INSTAGRAM_USERNAME || !CONFIG.INSTAGRAM_PASSWORD) {
    log(
      "Instagram credentials not set! Add INSTAGRAM_USERNAME and INSTAGRAM_PASSWORD in CONFIG.",
      "WARN",
    );
    return null;
  }

  log("Uploading video to Instagram as Reel...");

  const { IgApiClient } = require("nodejs-insta-private-api-mqtt");
  const ig = new IgApiClient();

  try {
    // Generate device based on username
    ig.state.generateDevice(CONFIG.INSTAGRAM_USERNAME);

    // Load saved session if exists
    const sessionFile = CONFIG.IG_SESSION_FILE;
    let loggedIn = false;

    if (fs.existsSync(sessionFile)) {
      try {
        const savedState = fs.readFileSync(sessionFile, "utf-8");
        await ig.state.deserialize(JSON.parse(savedState));
        log("Instagram: Restored saved session");
        loggedIn = true;
      } catch (e) {
        log("Instagram: Saved session expired, logging in again...", "WARN");
        fs.unlinkSync(sessionFile);
      }
    }

    if (!loggedIn) {
      log("Instagram: Logging in...");
      await ig.account.syncLoginExperiments();
      await ig.account.login(
        CONFIG.INSTAGRAM_USERNAME,
        CONFIG.INSTAGRAM_PASSWORD,
      );

      // Save session for next time
      const serialized = await ig.state.serialize();
      delete serialized.constants;
      fs.writeFileSync(sessionFile, JSON.stringify(serialized));
      log("Instagram: Login successful, session saved");
    }

    // Read video file
    const videoBuffer = fs.readFileSync(videoPath);
    const uploadId = Date.now().toString();

    // Extract thumbnail from video using ffmpeg (if available)
    const thumbPath = path.join(CONFIG.VIDEOS_DIR, "thumb_temp.jpg");
    let thumbBuffer = null;
    try {
      const ffmpegCmd = `"${FFMPEG_PATH}" -y -i "${videoPath}" -vframes 1 -an -s 1080x1920 -f image2 -q:v 2 "${thumbPath}"`;
      execSync(ffmpegCmd, { stdio: "pipe", timeout: 30000 });
      thumbBuffer = fs.readFileSync(thumbPath);
      log("Instagram: Thumbnail extracted from video");
    } catch (thumbErr) {
      log("Instagram: Could not extract thumbnail with ffmpeg, creating minimal JPEG...", "WARN");
      // Create a minimal valid 1x1 black JPEG as fallback thumbnail
      // This is a valid JPEG file (smallest possible)
      thumbBuffer = Buffer.from([
        0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01,
        0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xFF, 0xDB, 0x00, 0x43,
        0x00, 0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08, 0x07, 0x07, 0x07, 0x09,
        0x09, 0x08, 0x0A, 0x0C, 0x14, 0x0D, 0x0C, 0x0B, 0x0B, 0x0C, 0x19, 0x12,
        0x13, 0x0F, 0x14, 0x1D, 0x1A, 0x1F, 0x1E, 0x1D, 0x1A, 0x1C, 0x1C, 0x20,
        0x24, 0x2E, 0x27, 0x20, 0x22, 0x2C, 0x23, 0x1C, 0x1C, 0x28, 0x37, 0x29,
        0x2C, 0x30, 0x31, 0x34, 0x34, 0x34, 0x1F, 0x27, 0x39, 0x3D, 0x38, 0x32,
        0x3C, 0x2E, 0x33, 0x34, 0x32, 0xFF, 0xC0, 0x00, 0x0B, 0x08, 0x00, 0x01,
        0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xFF, 0xC4, 0x00, 0x1F, 0x00, 0x00,
        0x01, 0x05, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08,
        0x09, 0x0A, 0x0B, 0xFF, 0xC4, 0x00, 0xB5, 0x10, 0x00, 0x02, 0x01, 0x03,
        0x03, 0x02, 0x04, 0x03, 0x05, 0x05, 0x04, 0x04, 0x00, 0x00, 0x01, 0x7D,
        0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06,
        0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xA1, 0x08,
        0x23, 0x42, 0xB1, 0xC1, 0x15, 0x52, 0xD1, 0xF0, 0x24, 0x33, 0x62, 0x72,
        0x82, 0x09, 0x0A, 0x16, 0x17, 0x18, 0x19, 0x1A, 0x25, 0x26, 0x27, 0x28,
        0x29, 0x2A, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3A, 0x43, 0x44, 0x45,
        0x46, 0x47, 0x48, 0x49, 0x4A, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
        0x5A, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6A, 0x73, 0x74, 0x75,
        0x76, 0x77, 0x78, 0x79, 0x7A, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
        0x8A, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9A, 0xA2, 0xA3,
        0xA4, 0xA5, 0xA6, 0xA7, 0xA8, 0xA9, 0xAA, 0xB2, 0xB3, 0xB4, 0xB5, 0xB6,
        0xB7, 0xB8, 0xB9, 0xBA, 0xC2, 0xC3, 0xC4, 0xC5, 0xC6, 0xC7, 0xC8, 0xC9,
        0xCA, 0xD2, 0xD3, 0xD4, 0xD5, 0xD6, 0xD7, 0xD8, 0xD9, 0xDA, 0xE1, 0xE2,
        0xE3, 0xE4, 0xE5, 0xE6, 0xE7, 0xE8, 0xE9, 0xEA, 0xF1, 0xF2, 0xF3, 0xF4,
        0xF5, 0xF6, 0xF7, 0xF8, 0xF9, 0xFA, 0xFF, 0xDA, 0x00, 0x08, 0x01, 0x01,
        0x00, 0x00, 0x3F, 0x00, 0x7B, 0x94, 0x11, 0x00, 0x00, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xFF, 0xD9
      ]);
      log("Instagram: Using fallback minimal JPEG thumbnail");
    }

    // Clean up temp thumbnail file
    if (fs.existsSync(thumbPath)) {
      try { fs.unlinkSync(thumbPath); } catch (e) {}
    }

    // Create caption with hashtags
    const hashtags = [
      "#motivation",
      "#inspiration",
      "#success",
      "#mindset",
      "#motivationalquotes",
      "#selfimprovement",
      "#positivevibes",
      "#growthmindset",
      "#lifelessons",
      "#dailymotivation",
      "#shorts",
      "#reels",
      "#viral",
      "#trending",
    ];

    const shortNarration = narration ? narration.substring(0, 150) : "";
    const caption = `${topic}\n\n${shortNarration}...\n\n${hashtags.join(" ")}`;

    // Step 1: Upload video bytes
    log("Instagram: Uploading video bytes...");
    await ig.upload.video({
      video: videoBuffer,
      uploadId: uploadId,
      isClip: true,
      width: 1080,
      height: 1920,
    });
    log("Instagram: Video uploaded");

    // Step 2: Upload cover photo (thumbnail) - required by Instagram
    log("Instagram: Uploading cover photo...");
    await ig.upload.photo({
      file: thumbBuffer,
      uploadId: uploadId,
    });
    log("Instagram: Cover photo uploaded");

    // Step 3: Wait for transcode and configure as Reel
    log("Instagram: Waiting for transcode...");
    let publishResult = null;
    for (let attempt = 1; attempt <= 20; attempt++) {
      await new Promise((r) => setTimeout(r, 15000));
      try {
        publishResult = await ig.clip.configure({
          uploadId: uploadId,
          caption: caption,
          width: 1080,
          height: 1920,
          duration: 30,
        });
        // Check if it actually posted (not media_needs_reupload)
        if (publishResult.message === "media_needs_reupload") {
          log(`Instagram: Media needs reupload... (attempt ${attempt}/20)`);
          publishResult = null;
          continue;
        }
        break; // Real success!
      } catch (configErr) {
        const errMsg = configErr.message || "";
        if (errMsg.toLowerCase().includes("transcode")) {
          log(`Instagram: Still transcoding... (attempt ${attempt}/20)`);
        } else {
          throw configErr;
        }
      }
    }

    if (publishResult && publishResult.status === "ok") {
      log(`Instagram: Reel uploaded successfully!`);
      return publishResult;
    } else if (publishResult) {
      log(
        `Instagram: Upload returned: ${JSON.stringify(publishResult).substring(0, 200)}`,
        "WARN",
      );
      return publishResult;
    } else {
      log("Instagram: Upload timed out after 20 attempts", "ERROR");
      return null;
    }
  } catch (error) {
    log(`Instagram upload error: ${error.message}`, "ERROR");
    if (
      error.message.includes("challenge_required") ||
      error.message.includes("challenge")
    ) {
      log(
        "Instagram: Challenge required! Open Instagram app on phone, verify, then try again.",
        "ERROR",
      );
    } else if (error.message.includes("two_factor")) {
      log(
        "Instagram: Two-factor auth required! Disable 2FA or use app password.",
        "ERROR",
      );
    } else if (error.message.includes("checkpoint")) {
      log(
        "Instagram: Account checkpoint! Open Instagram app and verify.",
        "ERROR",
      );
    }
    return null;
  }
}

// =============================================================
//  MAIN - Process one video
// =============================================================

async function processOneTopic() {
  // Load topics & progress
  const topics = loadJSON(CONFIG.TOPICS_FILE);
  if (!topics || !topics.topics) {
    log("ERROR: topics.json not found or invalid!", "ERROR");
    process.exit(1);
  }

  const progress = getProgress();
  const currentIndex = progress.currentIndex;

  if (currentIndex >= topics.topics.length) {
    log("All 100 topics are DONE! No more videos to make.", "SUCCESS");
    return;
  }

  const topic = topics.topics[currentIndex];
  log(`\n${"=".repeat(60)}`);
  log(`Processing topic ${currentIndex + 1}/${topics.topics.length}`);
  log(`Topic: "${topic}"`);
  log(`${"=".repeat(60)}`);

  try {
    // Step 1: Generate script with Grok AI
    const script = await generateScriptWithAI(topic);
    log(`Script preview: "${script.narration.substring(0, 100)}..."`);
    log(`Search terms: ${script.searchTerms.join(", ")}`);

    // Step 2: Create video
    const videoId = await createVideo(script);

    // Step 3: Wait for video to be ready
    const success = await waitForVideo(videoId);

    if (success) {
      // Step 4: Download video
      const videoPath = await downloadVideo(videoId, currentIndex);

      // Step 5: Upload to Instagram
      let igResult = null;
      try {
        igResult = await uploadToInstagram(videoPath, topic, script.narration);
      } catch (igErr) {
        log(`Instagram upload error (non-fatal): ${igErr.message}`, "WARN");
      }

      // Update progress
      progress.completedTopics.push({
        index: currentIndex,
        topic: topic,
        videoId: videoId,
        videoPath: videoPath,
        script: script.narration,
        searchTerms: script.searchTerms,
        instagramUploaded: igResult ? true : false,
        completedAt: new Date().toISOString(),
      });
      progress.currentIndex = currentIndex + 1;
      saveProgress(progress);

      log(`\nTopic ${currentIndex + 1} COMPLETE!`);
      log(`Videos done: ${progress.currentIndex}/${topics.topics.length}`);
      log(`Video saved at: ${videoPath}`);
    } else {
      log(`Video failed for topic: "${topic}". Will retry next time.`, "ERROR");
      // Don't increment index so it retries
    }
  } catch (error) {
    log(`Error processing topic: ${error.message}`, "ERROR");
    log(error.stack, "ERROR");
  }
}

// =============================================================
//  BATCH MODE - Process multiple videos
// =============================================================

async function processBatch(count = 1) {
  log(`\nStarting batch processing: ${count} video(s)`);

  for (let i = 0; i < count; i++) {
    const progress = getProgress();
    const topics = loadJSON(CONFIG.TOPICS_FILE);

    if (progress.currentIndex >= topics.topics.length) {
      log("All topics completed!");
      break;
    }

    log(`\n--- Batch ${i + 1}/${count} ---`);
    await processOneTopic();

    // Wait 10 seconds between videos to avoid overloading
    if (i < count - 1) {
      log("Waiting 10 seconds before next video...");
      await new Promise((r) => setTimeout(r, 10000));
    }
  }

  const progress = getProgress();
  log(`\nBatch complete! Total videos made: ${progress.currentIndex}`);
}

// =============================================================
//  STATUS - Check progress
// =============================================================

function showStatus() {
  const progress = getProgress();
  const topics = loadJSON(CONFIG.TOPICS_FILE);

  console.log("\n" + "=".repeat(50));
  console.log("  VIDEO AUTOMATION STATUS");
  console.log("=".repeat(50));
  console.log(`Total topics: ${topics.topics.length}`);
  console.log(`Completed: ${progress.currentIndex}`);
  console.log(`Remaining: ${topics.topics.length - progress.currentIndex}`);
  console.log(
    `Days left: ${topics.topics.length - progress.currentIndex} days`,
  );

  if (progress.currentIndex < topics.topics.length) {
    console.log(`\nNext topic: "${topics.topics[progress.currentIndex]}"`);
  }

  if (progress.videos && progress.videos.length > 0) {
    console.log(`\nLast 5 completed videos:`);
    const last5 = progress.completedTopics.slice(-5);
    last5.forEach((v) => {
      console.log(`  - [${v.index + 1}] ${v.topic}`);
    });
  }
  console.log("=".repeat(50) + "\n");
}

// =============================================================
//  CLI - Command Line Interface
// =============================================================

const args = process.argv.slice(2);
const command = args[0] || "one";

switch (command) {
  case "one":
    // Make 1 video (daily use)
    processOneTopic().catch((e) => {
      log(`Fatal error: ${e.message}`, "ERROR");
      process.exit(1);
    });
    break;

  case "batch":
    // Make multiple videos: node automate.js batch 5
    const count = parseInt(args[1]) || 3;
    processBatch(count).catch((e) => {
      log(`Fatal error: ${e.message}`, "ERROR");
      process.exit(1);
    });
    break;

  case "status":
    showStatus();
    break;

  case "test":
    // Test Groq AI connection
    generateScriptWithAI("Why kindness always wins")
      .then((script) => {
        console.log("\n--- TEST RESULT ---");
        console.log("Narration:", script.narration);
        console.log("Search terms:", script.searchTerms);
        console.log("--- TEST PASSED ---\n");
      })
      .catch((e) => {
        console.error("TEST FAILED:", e.message);
        process.exit(1);
      });
    break;

  case "ig-test":
    // Test Instagram login
    (async () => {
      if (!CONFIG.INSTAGRAM_USERNAME || !CONFIG.INSTAGRAM_PASSWORD) {
        console.log("\nInstagram credentials not set!");
        console.log("Edit automate.js and fill in:");
        console.log('  INSTAGRAM_USERNAME: "your_username"');
        console.log('  INSTAGRAM_PASSWORD: "your_password"');
        process.exit(1);
      }
      console.log("\nTesting Instagram login...");
      const { IgApiClient } = require("nodejs-insta-private-api-mqtt");
      const ig = new IgApiClient();
      ig.state.generateDevice(CONFIG.INSTAGRAM_USERNAME);
      try {
        await ig.account.syncLoginExperiments();
        const user = await ig.account.login(
          CONFIG.INSTAGRAM_USERNAME,
          CONFIG.INSTAGRAM_PASSWORD,
        );
        const serialized = await ig.state.serialize();
        delete serialized.constants;
        fs.writeFileSync(CONFIG.IG_SESSION_FILE, JSON.stringify(serialized));
        console.log(`\nInstagram LOGIN SUCCESS!`);
        console.log(
          `Logged in as: ${user.username || CONFIG.INSTAGRAM_USERNAME}`,
        );
        console.log(`Session saved for future use.`);
      } catch (e) {
        console.error("\nInstagram LOGIN FAILED:", e.message);
        if (e.message.includes("challenge"))
          console.log("Open Instagram app, verify, then try again.");
        if (e.message.includes("two_factor"))
          console.log("Disable 2FA or use app password.");
        process.exit(1);
      }
    })();
    break;

  case "ig-upload":
    // Manually upload a video: node automate.js ig-upload path/to/video.mp4
    (async () => {
      const videoFile = args[1];
      if (!videoFile || !fs.existsSync(videoFile)) {
        console.log("Usage: node automate.js ig-upload <video_path>");
        process.exit(1);
      }
      const result = await uploadToInstagram(
        videoFile,
        "Motivational Video",
        "Stay positive and keep going!",
      );
      if (result) console.log("Upload complete!");
      else console.log("Upload failed!");
    })();
    break;

  case "help":
    console.log(`
╔══════════════════════════════════════════════════════════╗
║          SHORT VIDEO AUTOMATION SYSTEM                  ║
╠══════════════════════════════════════════════════════════╣
║  Commands:                                              ║
║                                                         ║
║  node automate.js one        → 1 video + IG upload      ║
║  node automate.js batch 5    → 5 videos ek sath          ║
║  node automate.js status     → Progress dekho           ║
║  node automate.js test       → Groq AI test karo        ║
║  node automate.js ig-test    → Instagram login test     ║
║  node automate.js ig-upload  → Manual IG upload         ║
║  node automate.js help       → Ye help message          ║
║                                                         ║
║  Daily 1 video + auto Instagram upload:                 ║
║  > node automate.js one                                 ║
║                                                         ║
║  Videos saved in: automation/videos/                    ║
║  Logs saved in: automation/logs/                        ║
╚══════════════════════════════════════════════════════════╝
`);
    break;

  default:
    console.log(`Unknown command: ${command}. Use "node automate.js help"`);
}
