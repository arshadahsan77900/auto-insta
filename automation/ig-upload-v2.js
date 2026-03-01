/**
 * Instagram Reel Upload Script v2 - With Cover Photo
 * Usage: node ig-upload-v2.js <video_path> [caption]
 */

const fs = require("fs");
const path = require("path");
const { IgApiClient } = require("nodejs-insta-private-api-mqtt");

// Config
const INSTAGRAM_USERNAME = "iqshotss";
const INSTAGRAM_PASSWORD = "Ahsan1002";
const SESSION_FILE = path.join(__dirname, "ig_session.json");
const LOG_FILE = path.join(__dirname, "upload_log_v2.txt");
const COVER_IMAGE = path.join(__dirname, "videos", "cover_temp.jpg");

// Logging
function writeLog(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  fs.appendFileSync(LOG_FILE, line);
  process.stdout.write(line);
}

// Clear log
fs.writeFileSync(LOG_FILE, `--- Upload v2 started at ${new Date().toISOString()} ---\n`);

async function main() {
  const videoPath = process.argv[2];
  const caption = process.argv[3] || "Why kindness always wins in the end 💫\n\nKindness is not weakness, it is strength. Every act of kindness creates a ripple that changes the world.\n\n#motivation #inspiration #success #mindset #reels #viral #trending #shorts #lifelessons #positivevibes";

  if (!videoPath || !fs.existsSync(videoPath)) {
    writeLog("Usage: node ig-upload-v2.js <video_path> [caption]");
    writeLog("Video file not found: " + videoPath);
    process.exit(1);
  }

  writeLog("=== Instagram Reel Upload v2 (with cover photo) ===");
  writeLog("Video: " + videoPath);
  writeLog("File size: " + (fs.statSync(videoPath).size / 1024 / 1024).toFixed(2) + " MB");
  writeLog("Cover image: " + COVER_IMAGE);

  const ig = new IgApiClient();

  try {
    // Step 1: Login
    ig.state.generateDevice(INSTAGRAM_USERNAME);

    let loggedIn = false;
    if (fs.existsSync(SESSION_FILE)) {
      try {
        const savedState = JSON.parse(fs.readFileSync(SESSION_FILE, "utf-8"));
        await ig.state.deserialize(savedState);
        writeLog("[OK] Session restored from saved file");
        loggedIn = true;
      } catch (e) {
        writeLog("[WARN] Session restore failed: " + e.message);
      }
    }

    if (!loggedIn) {
      writeLog("[...] Logging in fresh...");
      try { await ig.account.syncLoginExperiments(); } catch (e) {}
      const loginResult = await ig.account.login(INSTAGRAM_USERNAME, INSTAGRAM_PASSWORD);
      writeLog("[OK] Logged in as: " + (loginResult.username || loginResult.pk));
      const serialized = await ig.state.serialize();
      delete serialized.constants;
      fs.writeFileSync(SESSION_FILE, JSON.stringify(serialized));
      writeLog("[OK] Session saved");
    }

    // Step 2: Read files
    const videoBuffer = fs.readFileSync(videoPath);
    const uploadId = Date.now().toString();
    writeLog("[OK] Video loaded (" + videoBuffer.length + " bytes)");

    let coverBuffer;
    if (fs.existsSync(COVER_IMAGE)) {
      coverBuffer = fs.readFileSync(COVER_IMAGE);
      writeLog("[OK] Cover image loaded (" + coverBuffer.length + " bytes)");
    } else {
      writeLog("[ERROR] Cover image not found at: " + COVER_IMAGE);
      writeLog("Run create_cover.ps1 first to generate it");
      process.exit(1);
    }

    // Step 3: Upload video bytes
    writeLog("[...] Uploading video to Instagram...");
    await ig.upload.video({
      video: videoBuffer,
      uploadId: uploadId,
      isClip: true,
      width: 1080,
      height: 1920,
    });
    writeLog("[OK] Video uploaded successfully");

    // Step 4: Upload cover photo (REQUIRED for Reels!)
    writeLog("[...] Uploading cover photo...");
    await ig.upload.photo({
      file: coverBuffer,
      uploadId: uploadId,
    });
    writeLog("[OK] Cover photo uploaded");

    // Step 5: Wait for transcode and configure as Reel
    writeLog("[...] Waiting for Instagram to process...");
    let publishResult = null;
    let success = false;

    for (let attempt = 1; attempt <= 30; attempt++) {
      writeLog("[...] Attempt " + attempt + "/30 - waiting 20 seconds...");
      await new Promise((r) => setTimeout(r, 20000));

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
          writeLog("[OK] Configure returned status=ok");
          break;
        }

        if (publishResult.message === "media_needs_reupload") {
          writeLog("[RETRY] media_needs_reupload (attempt " + attempt + "/30)");
          continue;
        }

        // Other response
        writeLog("[INFO] Response: " + JSON.stringify(publishResult).substring(0, 500));
        if (publishResult.media) {
          success = true;
          break;
        }
      } catch (err) {
        const msg = err.message || "";
        if (msg.includes("transcode") || msg.includes("not_ready")) {
          writeLog("[RETRY] Transcoding... (attempt " + attempt + "/30)");
        } else {
          writeLog("[ERROR] Configure error: " + msg);
          writeLog("[ERROR] Full error: " + JSON.stringify(err).substring(0, 500));
          throw err;
        }
      }
    }

    if (success) {
      writeLog("");
      writeLog("=== VIDEO UPLOADED SUCCESSFULLY! ===");
      writeLog("Check: https://www.instagram.com/" + INSTAGRAM_USERNAME);
      if (publishResult && publishResult.media) {
        writeLog("Media ID: " + publishResult.media.id);
        writeLog("Code: " + publishResult.media.code);
      }
    } else {
      writeLog("");
      writeLog("=== UPLOAD TIMED OUT ===");
      writeLog("All 30 attempts failed with media_needs_reupload");
      writeLog("This usually means the video format is not compatible");
    }

  } catch (error) {
    writeLog("[FATAL] " + error.message);
    if (error.response && error.response.body) {
      writeLog("[FATAL] Response body: " + JSON.stringify(error.response.body).substring(0, 500));
    }
    
    if (error.message.includes("challenge")) {
      writeLog("Instagram wants verification - open the app on your phone");
    }
    if (error.message.includes("login_required")) {
      writeLog("Session expired - deleting session file");
      try { fs.unlinkSync(SESSION_FILE); } catch (x) {}
    }
    process.exit(1);
  }
}

main().catch((err) => {
  writeLog("[FATAL] Unhandled: " + (err.message || err));
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  writeLog("[FATAL] UnhandledRejection: " + reason);
  process.exit(1);
});
