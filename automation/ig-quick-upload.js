/**
 * Quick Instagram Reel Upload Script
 * Usage: node ig-quick-upload.js <video_path> [caption]
 */

const fs = require("fs");
const path = require("path");
const { IgApiClient } = require("nodejs-insta-private-api-mqtt");

// Config
const INSTAGRAM_USERNAME = "iqshotss";
const INSTAGRAM_PASSWORD = "Ahsan1002";
const SESSION_FILE = path.join(__dirname, "ig_session.json");
const LOG_FILE = path.join(__dirname, "upload_log.txt");

// Override console.log to also write to file
const origLog = console.log;
const origErr = console.error;
function writeLog(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  fs.appendFileSync(LOG_FILE, line);
}
console.log = function(...args) { const msg = args.join(' '); origLog.apply(console, args); writeLog(msg); };
console.error = function(...args) { const msg = args.join(' '); origErr.apply(console, args); writeLog('ERROR: ' + msg); };

// Clear old log
fs.writeFileSync(LOG_FILE, `--- Upload started at ${new Date().toISOString()} ---\n`);

async function main() {
  const videoPath = process.argv[2];
  const caption = process.argv[3] || "Why kindness always wins in the end 💫\n\nKindness is not weakness, it is strength. Every act of kindness creates a ripple that changes the world.\n\n#motivation #inspiration #success #mindset #reels #viral #trending #shorts #lifelessons #positivevibes";

  if (!videoPath || !fs.existsSync(videoPath)) {
    console.log("Usage: node ig-quick-upload.js <video_path> [caption]");
    console.log("Video file not found:", videoPath);
    process.exit(1);
  }

  console.log("=== Instagram Quick Upload ===");
  console.log("Video:", videoPath);
  console.log("File size:", (fs.statSync(videoPath).size / 1024 / 1024).toFixed(2), "MB");

  const ig = new IgApiClient();

  try {
    // Step 1: Login - use saved session
    ig.state.generateDevice(INSTAGRAM_USERNAME);

    let loggedIn = false;
    if (fs.existsSync(SESSION_FILE)) {
      try {
        const savedState = JSON.parse(fs.readFileSync(SESSION_FILE, "utf-8"));
        await ig.state.deserialize(savedState);
        console.log("[OK] Session restored from saved file");
        loggedIn = true;
      } catch (e) {
        console.log("[WARN] Session restore failed:", e.message);
      }
    }

    if (!loggedIn) {
      console.log("[...] Logging in to Instagram fresh...");
      try {
        await ig.account.syncLoginExperiments();
      } catch (expErr) {
        console.log("[WARN] syncLoginExperiments:", expErr.message);
      }
      const loginResult = await ig.account.login(INSTAGRAM_USERNAME, INSTAGRAM_PASSWORD);
      console.log("[OK] Login result - user:", loginResult.username || loginResult.pk);
      const serialized = await ig.state.serialize();
      delete serialized.constants;
      fs.writeFileSync(SESSION_FILE, JSON.stringify(serialized));
      console.log("[OK] Session saved");
    }

    // Step 2: Read video
    const videoBuffer = fs.readFileSync(videoPath);
    const uploadId = Date.now().toString();
    console.log("[OK] Video loaded into memory");

    // Step 3: Upload video
    console.log("[...] Uploading video to Instagram...");
    await ig.upload.video({
      video: videoBuffer,
      uploadId: uploadId,
      isClip: true,
      width: 1080,
      height: 1920,
    });
    console.log("[OK] Video uploaded");

    // Step 4: Wait for transcode and publish as Reel
    console.log("[...] Waiting for Instagram to process the video...");
    let publishResult = null;
    let success = false;

    for (let attempt = 1; attempt <= 25; attempt++) {
      console.log(`[...] Attempt ${attempt}/25 - waiting 15 seconds...`);
      await new Promise((r) => setTimeout(r, 15000));

      try {
        publishResult = await ig.clip.configure({
          uploadId: uploadId,
          caption: caption,
          width: 1080,
          height: 1920,
          duration: 30,
        });

        if (publishResult.status === "ok") {
          success = true;
          break;
        }

        if (publishResult.message === "media_needs_reupload") {
          console.log(`[RETRY] Media still processing (attempt ${attempt}/25)`);
          continue;
        }

        // Some other response
        console.log("[INFO] Response:", JSON.stringify(publishResult).substring(0, 300));
        if (publishResult.status === "ok" || publishResult.media) {
          success = true;
          break;
        }
      } catch (err) {
        const msg = err.message || "";
        if (msg.includes("transcode") || msg.includes("not_ready")) {
          console.log(`[RETRY] Still transcoding (attempt ${attempt}/25)`);
        } else {
          console.error("[ERROR] Configure failed:", msg);
          throw err;
        }
      }
    }

    if (success) {
      console.log("\n✅ VIDEO UPLOADED SUCCESSFULLY TO INSTAGRAM!");
      console.log("Check your profile: https://www.instagram.com/" + INSTAGRAM_USERNAME);
    } else {
      console.log("\n❌ Upload timed out after 25 attempts");
      console.log("The video may still be processing on Instagram's side.");
      console.log("Check your profile in a few minutes: https://www.instagram.com/" + INSTAGRAM_USERNAME);
    }

  } catch (error) {
    console.error("\n❌ ERROR:", error.message);
    if (error.message.includes("challenge")) {
      console.log("\n🔐 Instagram wants verification!");
      console.log("1. Open Instagram app on your phone");
      console.log("2. Complete the verification/challenge");
      console.log("3. Delete ig_session.json");
      console.log("4. Try running this script again");
    }
    if (error.message.includes("two_factor")) {
      console.log("\n🔐 Two-factor auth required! Disable 2FA or use app password.");
    }
    if (error.message.includes("login_required")) {
      console.log("\n🔐 Session expired! Deleting session file...");
      try { fs.unlinkSync(SESSION_FILE); } catch (x) {}
      console.log("Run the script again to login fresh.");
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Fatal error:", err.message || err);
  console.error("Stack:", err.stack);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection:', reason);
  process.exit(1);
});
