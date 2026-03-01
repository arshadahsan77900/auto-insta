# GitHub Actions - Daily Instagram Auto Upload Setup

## Ye Kya Hai?
Ye GitHub Actions workflow har roz automatically:
1. Ek motivational video banata hai (Groq AI + Pexels videos)
2. Instagram pe Reel ke taur pe upload karta hai
3. Progress track karta hai (kaunsa topic ho gaya) - progress.json repo mein commit hota hai, kabhi lose nahi hoga

## Setup Steps (5 minute mein ho jayega)

### Step 1: GitHub pe Repository Push Karo
```bash
cd short-video-maker
git init
git add .
git commit -m "Initial commit"
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
git push -u origin main
```

### Step 2: GitHub Secrets Add Karo
Repository pe jao → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**

| Secret Name          | Kahan Se Milega                    | Example                          |
|---------------------|------------------------------------|----------------------------------|
| `GROQ_API_KEY`      | [groq.com](https://console.groq.com/keys) → API Keys | `gsk_xxxxxxxxxxxx`              |
| `INSTAGRAM_USERNAME`| Tumhara Instagram username          | `your_username`                 |
| `INSTAGRAM_PASSWORD`| Tumhara Instagram password          | `yourpassword123`               |
| `PEXELS_API_KEY`    | [pexels.com](https://www.pexels.com/api/new/) → API Key | `xxxxxxxxxxxxxxxxxxxxxxxx` |

> **IMPORTANT:** Kabhi bhi API keys ya passwords code mein hardcode mat karo! Sirf GitHub Secrets mein rakhna.

### Step 3: Workflow Permissions Set Karo
1. GitHub repo pe jao → **Settings** → **Actions** → **General**
2. "Workflow permissions" section mein **"Read and write permissions"** select karo
3. **"Allow GitHub Actions to create and approve pull requests"** checkbox bhi tick karo
4. Save karo

Ye isliye zaroori hai kyunke workflow progress.json ko repo mein commit karta hai.

### Step 4: Workflow Enable Karo
1. GitHub repo pe jao → **Actions** tab
2. "I understand my workflows, go ahead and enable them" pe click karo
3. Bas! Ab har roz **11:00 AM Pakistan time** pe video ban ke upload hogi

## Customize Karna Ho To

### Schedule Change Karna Hai?
`.github/workflows/daily-instagram-upload.yml` mein cron change karo:

```yaml
schedule:
  - cron: "0 6 * * *"   # UTC 06:00 = Pakistan 11:00 AM
```

Common times (Pakistan Time):
| Pakistan Time | UTC Cron        |
|--------------|-----------------|
| 8:00 AM      | `0 3 * * *`     |
| 10:00 AM     | `0 5 * * *`     |
| 12:00 PM     | `0 7 * * *`     |
| 3:00 PM      | `0 10 * * *`    |
| 6:00 PM      | `0 13 * * *`    |
| 9:00 PM      | `0 16 * * *`    |

### Manually Video Banana Hai?
1. GitHub repo → **Actions** tab
2. "Daily Instagram Video Upload" pe click
3. **"Run workflow"** button pe click
4. Videos count dalo (default 1)
5. **"Run workflow"** confirm karo

## Files Kahan Hain?

| File | Purpose |
|------|---------|
| `.github/workflows/daily-instagram-upload.yml` | GitHub Actions workflow |
| `automation/automate.js` | Main automation script |
| `automation/topics.json` | 100 video topics |
| `automation/progress.json` | Track karta hai kaunsa topic complete hua (repo mein commit hota hai) |

## Kaise Kaam Karta Hai?

```
Har roz 11 AM Pakistan time:
  1. GitHub Actions server start hota hai (Ubuntu)
  2. Project build hota hai
  3. Whisper, Kokoro aur Chrome install hote hain
  4. Short-video-maker server start hota hai
  5. Groq AI se script generate hoti hai
  6. Pexels se background videos aate hain
  7. Video render hota hai
  8. Instagram pe Reel upload hota hai
  9. progress.json repo mein commit hota hai
  10. Server band ho jata hai
```

## Monitoring

### Logs Dekhna
GitHub repo → **Actions** tab → Latest run pe click → Steps expand karo

### Videos Download Karna
Har run ke baad videos **Artifacts** mein milenge:
- GitHub repo → **Actions** → Run pe click → scroll down → **Artifacts** section

### Progress Check Karna
- Repo mein `automation/progress.json` file dekho - ye har video ke baad automatically update hoti hai
- **Actions** tab mein har run ke end mein "Show progress status" step bhi dekho

## Important Notes

1. **Hardcoded Credentials HATAO**: Pehle code mein API keys hardcoded thi, ab sirf environment variables se aati hain. Code mein koi password ya key nahi honi chahiye!
2. **Instagram Login**: Pehli baar challenge aa sakta hai - phone pe Instagram open karo aur verify karo, phir retry karo
3. **2FA**: Agar Instagram pe 2FA on hai to band kar do ya app password use karo
4. **Rate Limits**: Zyada videos mat banao ek din mein (1-2 best hai)
5. **Free Tier**: GitHub Actions free tier mein 2000 minutes/month milte hain. Ek video ~15-20 min leta hai, to ~100 videos/month ban sakte hain
6. **Progress Safe Hai**: Progress repo mein commit hota hai, cache evict hone se koi farak nahi padta
7. **Workflow Permissions**: "Read and write permissions" on hona chahiye Settings > Actions mein

## Troubleshooting

| Problem | Solution |
|---------|----------|
| "Server failed to start" | `PEXELS_API_KEY` secret check karo |
| "Groq API error" | `GROQ_API_KEY` secret check karo |
| "Instagram challenge required" | Phone pe Instagram open karo, verify karo |
| "Instagram login failed" | Username/password check karo, 2FA band karo |
| "Video timed out" | Workflow dubara run karo (Actions > Re-run) |
| "Permission denied" on push | Settings > Actions > General > "Read and write permissions" on karo |
| "Empty API key" | GitHub Secrets mein sab keys properly add hain ya nahi check karo |
| "All topics done" | `topics.json` mein naye topics add karo |
