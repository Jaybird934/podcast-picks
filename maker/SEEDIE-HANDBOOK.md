# Podcast Picks: Seedie's handbook

**For Seedie, working with the listener on their Windows computer.** The listener uses the Podcast
Picks app on their iPhone. Each episode is split into topic segments. They pick the segments they want,
and the app plays only those, even with the phone locked.

This handbook covers making new episodes for the app at home, with no help from anyone else's
computer. Seedie has one creative job, step 3 below: splitting each episode into segments and
summarizing them. Everything else is done by a small tool, the **Episode Maker**.

## Ground rules

- **Private listening only.** Episode audio and transcripts are for the listener's own listening.
  - The only places they go are this computer, the listener's own iCloud Drive, and the Seedie chat
    in step 3.
  - In that step the full transcript is given to Seedie, so a copy then exists in that chat. The
    Episode Maker deletes only its *local* copies.
  - Once an episode is packaged, the listener can delete that Seedie chat.
- **Never share** episode audio or transcripts with anyone, or post them anywhere.
- **Don't change the app**, which is the web page on the phone. Only change Episode Maker settings
  where this handbook says so.

## Where things live

| What | Where | Replaced by an update? |
|---|---|---|
| The Episode Maker (the program) | the folder you unzipped, e.g. `Documents\Episode Maker` | **yes**, safely |
| The listener's private files: show list, settings, work in progress | `C:\Users\<you>\PodcastPicks-data` | **never** |
| Finished episodes for the phone | `iCloudDrive\Podcast Picks` | never |

## Part 1: One-time setup (about 20 minutes)

Do these in order. Each step has a check: don't move on until it passes.

1. **Node.js.** Open *PowerShell* and run `winget install OpenJS.NodeJS.LTS`. Close PowerShell and
   open it again.
   - Check: `node --version` shows v18 or higher.
2. **ffmpeg.** Run `winget install Gyan.FFmpeg`. Close PowerShell and open it again.
   - Check: `ffmpeg -version` prints a version.
3. **whisper.cpp (speech-to-text that runs on this computer). Use this exact file:**
   - Download
     `https://github.com/ggml-org/whisper.cpp/releases/download/b5454/whisper-blas-bin-x64.zip`
     into your *Downloads* folder.
   - Check the file: in PowerShell run `cd $HOME\Downloads`, then
     `Get-FileHash whisper-blas-bin-x64.zip`. The Hash must read
     `B1158BD10EDF92C9799149A6FC5D3E58DA3F495241D6FB3423088130E88FFBF3`.
     If it doesn't, delete the download and stop.
   - Make the folder `C:\Users\<you>\PodcastPicks-tools\whisper`.
   - Open the zip. It contains a folder named `Release`. Copy **everything inside `Release`** into the
     new folder, so that `whisper-cli.exe` sits directly inside `PodcastPicks-tools\whisper`.
4. **The speech model. Use this exact file:**
   - Download `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin` (about
     466 MB).
   - Put it in the **same folder** as `whisper-cli.exe`.
   - Check: the Episode Maker verifies this file's fingerprint itself, in step 8.
5. **iCloud for Windows.** Install it from the Microsoft Store, sign in with the listener's Apple ID,
   and turn on *iCloud Drive*.
   - Check: File Explorer shows *iCloud Drive* in the left sidebar.
   - Find its location: right-click *iCloud Drive*, choose *Properties*, and read the location shown.
     It is usually `C:\Users\<you>\iCloudDrive`.
   - If it is somewhere else, the Episode Maker needs to be told once. In the Episode Maker folder, in
     PowerShell, run `node maker.mjs setup --out "<that location>\Podcast Picks"`.
6. **The Episode Maker.** Download the ZIP of the Podcast Picks project. Open `https://github.com/leslieroth25/podcast-picks`, click
   *Code*, then *Download ZIP*. Unzip it and keep the `maker` folder, for example as
   `Documents\Episode Maker`.
7. **The show list.** Double-click **Episode Maker.cmd** once. On the first run it creates
   `C:\Users\<you>\PodcastPicks-data\shows.json` from an example, then stops.
   - Open that file in Notepad and fill in the listener's shows. Each one needs:
     - a short lowercase `key`
     - the show `name`
     - its podcast `rss` feed address
   - Seedie can help find each show's official RSS feed.
8. **First run.** Double-click **Episode Maker.cmd** again. It checks everything above and prints OK,
   MISSING or WRONG FILE for each item. Fix whatever isn't OK, then run it again. When it says *Setup
   complete*, setup is done.

### Updating the Episode Maker later

Download the new ZIP, unzip it, and replace the old `Episode Maker` folder with the new `maker` folder.
The listener's shows, settings and work in progress are in `PodcastPicks-data`, so an update never
touches them.

## Part 2: Each time new episodes are wanted

### Step 1: Get new episodes

Double-click **Episode Maker.cmd** and choose **1**. Type how many days back to look (1 to 60). It
downloads every episode of the listener's shows from that window and skips any it already has. If a
download is cut off, it cleans up and tries again on the next run.

### Step 2: Prepare for Seedie

Choose **2**. The tool turns each episode's speech into text on this computer. Expect about 10 to
15 minutes per hour of audio. When it finishes, the work folder opens. Each episode has its own
folder containing a **prompt.txt**.

### Step 3: Seedie's job

For **each** episode folder:

1. Attach `prompt.txt` to a new Seedie chat. Attach it as a file, because it's long. Ask Seedie to
   follow it.
2. Seedie answers with **only** a block of JSON, in this shape:
   `{"segments":[{"key":"economy","title":"...","summary":"...","start":72.1,"end":568.0}]}`
3. Copy Seedie's whole answer. In Notepad, paste it and choose *Save As*.
   - File name: `segments.json`, in **that episode's folder**.
   - "Save as type": *All files*.

**What makes a good answer (Seedie, please check yourself against this):**

- Segments are real topics: a story, a guest, or an interview.
- Leave out the cold open, the teasers, ads, promos and sign-offs.
- 3 to 12 segments, each at least a minute long, with no overlaps.
- `start` and `end` are copied from the transcript's own times, in seconds. Never estimate them.
  `end` is where the *next* thing begins.
- Summaries are 2 to 3 sentences, **in your own words**, saying who is talking and about what. Don't
  quote the transcript.
- Keys are short, lowercase, unique, and use dashes, never spaces.

### Step 4: Package for the phone

Choose **3**. For each episode with a `segments.json`, the tool:

- checks Seedie's answer against the app's rules and names the exact problem if it finds one;
- moves each cut to the quietest moment within about a second. That is usually a pause between
  sentences, but if the speaker didn't pause, a cut can still clip a word. Listen to the start and end
  of a few segments on the phone.
- adds a fingerprint of the exact audio, so the phone refuses mismatched files;
- saves two files into `iCloudDrive\Podcast Picks`: `<Show> <date> <code>.mp3` (the code is a long string of letters and digits) and the matching
  `.json`. Two episodes of the same show and day get different codes, so neither replaces the other.
- only after both files are saved and checked, deletes its local transcript and work audio.

**If it says "NOT packaged":** show the message to Seedie, for example *"segments "panel" and "garcia"
overlap"*. Ask for a corrected answer, save it over `segments.json`, and choose 3 again. Nothing is
deleted until packaging succeeds.

### Step 5: On the iPhone

Open **Picks**, tap **Add episode**, then *Browse*, *iCloud Drive*, *Podcast Picks*. Tap *Select*,
choose **both** files of one episode (same name), and tap Open. It should say "Added".

- If the files show a cloud icon, tap each one once first so it downloads.
- If the app says the audio "is not the one these segments were cut from", the two files don't belong
  together. Pick the .mp3 and .json with the same name.

## Fixing segments after packaging

If a segment is wrong or a cut sounds bad, the local transcript is already gone, so the episode has to
be reopened:

1. In the Episode Maker folder, in PowerShell, run `node maker.mjs reopen "<name>"`. The name is the
   episode's file name without `.mp3`, for example `node maker.mjs reopen "All In 2026-11-26 b9043340a2144d57be8ff4aa5676b6ab"`.
2. Choose **2** in the menu. This transcribes the episode again, which takes a while.
3. Give the new `prompt.txt` to Seedie and tell Seedie what was wrong.
4. Choose **3**. The fixed version replaces the old one in `iCloudDrive\Podcast Picks`.
5. On the phone, add the episode again. Its old picks may need redoing.

## Troubleshooting

| Message | What to do |
|---|---|
| `STOPPED: run setup first` | Double-click Episode Maker.cmd. Setup runs on the first start. |
| `ffmpeg MISSING` / `whisper-cli MISSING` | Redo Part 1, step 2 or 3, then reopen PowerShell. |
| `speech model WRONG FILE` | Delete `ggml-small.en.bin` and download it again from the exact link above. |
| `show list ... NOT FILLED IN` | Fill in `PodcastPicks-data\shows.json` (Part 1, step 7). |
| `its parent folder was NOT found` | Part 1, step 5: find the iCloud Drive location and run setup with `--out`. |
| `could not read the feed` | Check the internet connection, or the show's `rss` address in `shows.json`. |
| `failed (...); it will be retried next time` | A download was interrupted. Choose 1 again later. |
| `variable-bitrate audio ... skipped` | That show's audio can't be cut accurately yet. Tell whoever set this up. |
| `segments.json is not readable JSON` | Ask Seedie to answer with **only** the JSON, then save it again. |
| `already exists for a DIFFERENT episode` | Nothing was changed. Tell whoever set this up. |

## What not to do

- Don't rename the files in `iCloudDrive\Podcast Picks`. The app checks that the two files match.
- Don't edit times by hand. Reopen the episode and ask Seedie instead.
- Don't put the listener's `shows.json` or `PodcastPicks-data` anywhere public.
