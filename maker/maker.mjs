// Podcast Picks EPISODE MAKER - runs on the listener's own Windows computer. No server, no cloud but their
// own iCloud Drive. Node built-ins only, plus ffmpeg and whisper.cpp installed once (see SEEDIE-HANDBOOK.md).
//
//   node maker.mjs setup                 check the tools and write config.json
//   node maker.mjs fetch --days 7        download the shows' episodes from the last N days
//   node maker.mjs prepare               transcribe each new episode and write prompt.txt for Seedie
//   (Seedie step: give prompt.txt to Seedie, save Seedie's answer as segments.json in that folder)
//   node maker.mjs package               check Seedie's answer, move cuts to the quietest nearby moment,
//                                        fingerprint the audio, and save the episode into iCloud Drive
//   node maker.mjs reopen "<name>"       bring a packaged episode back to fix its segments
//   node maker.mjs status                where each episode is
//
// PRIVATE FILES LIVE OUTSIDE THIS FOLDER, in %USERPROFILE%\PodcastPicks-data (or PODCASTPICKS_DATA):
// shows.json, config.json and work\. So a newer copy of this folder can simply replace the old one.
//
// Private listening only: transcripts are deleted locally once the episode is packaged, and nothing is
// redistributed. (A transcript given to Seedie also exists in that chat - see the handbook.)
import { readFile, writeFile, mkdir, readdir, rm, rename, copyFile } from "node:fs/promises";
import { existsSync, createWriteStream } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const Mp3Slice = require("./mp3slice.js");
const DATA = process.env.PODCASTPICKS_DATA || join(process.env.USERPROFILE || here, "PodcastPicks-data");
const CONFIG = join(DATA, "config.json"), SHOWS = join(DATA, "shows.json"), WORK = join(DATA, "work");
const MODEL_SHA = "c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d";   // ggml-small.en.bin
const [cmd, ...args] = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf("--" + name); return i >= 0 ? args[i + 1] : dflt; };
const say = (...m) => console.log(...m);
const die = m => { console.error("\nSTOPPED: " + m + "\n"); process.exit(1); };
const sha256 = buf => createHash("sha256").update(buf).digest("hex");
const loadConfig = async () => { if (!existsSync(CONFIG)) die("run setup first (double-click Episode Maker.cmd)"); return JSON.parse(await readFile(CONFIG, "utf8")); };
const items = async () => existsSync(WORK) ? (await readdir(WORK, { withFileTypes: true })).filter(d => d.isDirectory()).map(d => join(WORK, d.name)) : [];
const has = (dir, f) => existsSync(join(dir, f));
const stage = dir => has(dir, "done.json") ? "packaged" : !(has(dir, "episode.mp3") && has(dir, "meta.json")) ? "incomplete"
  : has(dir, "segments.json") ? "ready to package" : has(dir, "prompt.txt") ? "waiting for Seedie" : "downloaded";

// ---------------------------------------------------------------- setup
async function setup() {
  const home = process.env.USERPROFILE || "";
  const whisperDir = opt("whisper", join(home, "PodcastPicks-tools", "whisper"));
  const outDir = opt("out", join(home, "iCloudDrive", "Podcast Picks"));
  await mkdir(DATA, { recursive: true });
  const problems = [];
  const major = Number(process.versions.node.split(".")[0]);
  say(`Node.js ${process.versions.node}` + (major >= 18 ? "  OK" : "  TOO OLD (need 18 or newer)")); if (major < 18) problems.push("Node.js 18+");
  try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); say("ffmpeg  OK"); } catch { say("ffmpeg  MISSING"); problems.push("ffmpeg on PATH"); }
  const cli = join(whisperDir, "whisper-cli.exe"), model = opt("model", join(whisperDir, "ggml-small.en.bin"));
  say(`whisper-cli ${existsSync(cli) ? "OK" : "MISSING at " + cli}`); if (!existsSync(cli)) problems.push("whisper-cli.exe in " + whisperDir);
  if (existsSync(model)) { const ok = sha256(await readFile(model)) === MODEL_SHA; say(`speech model ${ok ? "OK (fingerprint matches)" : "WRONG FILE (fingerprint does not match)"}`); if (!ok) problems.push("the correct ggml-small.en.bin"); }
  else { say("speech model MISSING at " + model); problems.push("ggml-small.en.bin in " + whisperDir); }
  // The show list is private: it lives in the data folder and is never part of this folder.
  if (!existsSync(SHOWS)) { await copyFile(join(here, "shows.example.json"), SHOWS); say(`created ${SHOWS} from the example - fill in the shows`); }
  let showsOk = false;
  try {
    const s = JSON.parse(await readFile(SHOWS, "utf8")).shows;
    showsOk = Array.isArray(s) && s.length > 0 && s.every(x => /^[a-z0-9-]{1,30}$/.test(x.key) && x.name && /^https?:\/\//.test(x.rss) && !/example\.com/.test(x.rss));
  } catch {}
  say(`show list ${SHOWS} ${showsOk ? "OK" : "NOT FILLED IN - see handbook Part 1, step 7"}`); if (!showsOk) problems.push("a filled-in shows.json");
  say(`episode folder for the phone: ${outDir} ${existsSync(dirname(outDir)) ? "(found)" : "(its parent folder was NOT found - see handbook Part 1, step 5)"}`);
  if (!existsSync(dirname(outDir))) problems.push("iCloud Drive (or the right --out folder)");
  if (problems.length) die("missing: " + problems.join("; ") + ". See the handbook, part 1.");
  await mkdir(outDir, { recursive: true });
  await writeFile(CONFIG, JSON.stringify({ whisperDir, model, outDir }, null, 2));
  say(`\nSetup complete. Your private files are in ${DATA}`);
}

// ---------------------------------------------------------------- fetch
const tag = (xml, t) => { const m = new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, "i").exec(xml); return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, "").trim() : ""; };
const decode = s => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
async function fetchEpisodes() {
  await loadConfig();
  const days = Number(opt("days", "7"));
  if (!(days > 0 && days <= 60)) die("--days must be a number from 1 to 60");
  const only = opt("only", null), cutoff = Date.now() - days * 86400000;
  const shows = JSON.parse(await readFile(SHOWS, "utf8")).shows.filter(s => !only || s.key === only);
  await mkdir(WORK, { recursive: true });
  // An interrupted download leaves a folder without a finished episode: clear it so it is retried cleanly.
  for (const d of await items()) if (stage(d) === "incomplete") { await rm(d, { recursive: true, force: true }); say(`cleared an unfinished download: ${d.split(/[\\/]/).pop()}`); }
  let got = 0;
  for (const show of shows) {
    let xml; try { xml = await (await fetch(show.rss)).text(); } catch (e) { say(`${show.name}: could not read the feed (${e.message}); skipped`); continue; }
    const eps = xml.split(/<item[\s>]/i).slice(1).map(it => ({
      title: decode(tag(it, "title")), guid: decode(tag(it, "guid")), date: new Date(tag(it, "pubDate")),
      url: decode((/<enclosure[^>]*url="([^"]+)"/i.exec(it) || [])[1] || "") })).filter(e => e.url && e.date.getTime() >= cutoff);
    say(`${show.name}: ${eps.length} episode(s) in the last ${days} day(s)`);
    for (const ep of eps) {
      const day = ep.date.toISOString().slice(0, 10), uid = sha256(Buffer.from(ep.guid || ep.url)).slice(0, 32);   // ONE 32-hex identity for folder, file name and episode ID (6 hex collided: review)
      const id = `${show.key}-${day}-${uid}`, dir = join(WORK, id);
      if (stage(dir) !== "incomplete" || existsSync(join(dir, "done.json"))) { say(`  already have: ${day} ${ep.title}`); continue; }
      await mkdir(dir, { recursive: true });
      say(`  downloading: ${day} ${ep.title}`);
      try {
        const res = await fetch(ep.url); if (!res.ok) throw new Error("HTTP " + res.status);
        const part = join(dir, "episode.mp3.part");
        await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
        await writeFile(join(dir, "meta.json"), JSON.stringify({ show: show.name, showKey: show.key, title: ep.title, date: day, uid,
          // Identity = a hash of the FULL feed ID. Stripping characters made "episode/1" and "episode1" the same
          // ID, so the phone replaced one with the other (review catch). A hash keeps distinct feed IDs distinct.
          episodeId: `${show.key}:${uid}` }, null, 2));
        await rename(part, join(dir, "episode.mp3"));   // only a COMPLETE download becomes episode.mp3
        got++;
      } catch (e) { say(`    failed (${e.message}); it will be retried next time`); await rm(dir, { recursive: true, force: true }); }
    }
  }
  say(`\nDownloaded ${got} new episode(s). Next: prepare.`);
}

// ---------------------------------------------------------------- prepare (transcribe + prompt)
const PROMPT = (meta, durationMin, lines) => `You are helping me split one podcast episode into topic segments for my Podcast Picks app.

Episode: ${meta.show} - "${meta.title}" (${meta.date}), about ${durationMin} minutes.
Below is a transcript. Every line starts with the time in SECONDS from the start of the audio, like [1506.4].

Your job:
1. Find where each real topic starts and ends: a new story, a new guest, or a new interview.
2. Leave OUT: the cold open and teasers ("coming up..."), ad breaks, promos for other shows, and sign-offs.
3. Make 3 to 12 segments. Each one should be at least 1 minute long. Segments must not overlap.
4. "start" = the time on the line where the topic's first sentence begins.
   "end" = the time on the line where the NEXT thing (next topic, ad, or teaser) begins.
   Use the times exactly as written in the transcript. Do not invent times.
5. "title": a short headline, under 60 characters.
   "summary": 2-3 sentences in your own words, saying what is discussed and who is speaking. No quotes copied from the transcript.
6. "key": one or two lowercase words joined by a dash, unique in this episode, for example "economy" or "garcia-interview".

Answer with ONLY this JSON and nothing else (no explanation before or after):
{"segments":[{"key":"economy","title":"...","summary":"...","start":72.1,"end":568.0}]}

TRANSCRIPT
${lines}
`;
function srtToLines(srt) {
  const out = [];
  for (const block of srt.split(/\r?\n\r?\n/)) {
    const m = /(\d+):(\d+):(\d+)[,.](\d+)\s*-->/.exec(block); if (!m) continue;
    const t = (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000;
    const text = block.split(/\r?\n/).slice(2).join(" ").trim(); if (text) out.push(`[${t.toFixed(1)}] ${text}`);
  }
  return out.join("\n");
}
async function prepare() {
  const cfg = await loadConfig();
  const todo = (await items()).filter(d => stage(d) === "downloaded");
  if (!todo.length) return say("Nothing to prepare. (Run fetch first, or everything is already prepared.)");
  for (const dir of todo) {
    const meta = JSON.parse(await readFile(join(dir, "meta.json"), "utf8"));
    const idx = Mp3Slice.scan(await readFile(join(dir, "episode.mp3")));
    if (!idx.cbr) { say(`${meta.title}: variable-bitrate audio, which the app cannot cut accurately; skipped`); continue; }
    const mins = Math.round(idx.count * idx.frameSec / 60);
    say(`transcribing: ${meta.show} ${meta.date} (${mins} min of audio; this takes a while)...`);
    const wav = join(dir, "speech.wav");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", join(dir, "episode.mp3"), "-ar", "16000", "-ac", "1", wav]);
    execFileSync(join(cfg.whisperDir, "whisper-cli.exe"), ["-m", cfg.model || join(cfg.whisperDir, "ggml-small.en.bin"), "-f", wav, "-osrt", "-of", join(dir, "transcript"), "-np"], { stdio: "ignore" });
    await rm(wav, { force: true });
    const lines = srtToLines(await readFile(join(dir, "transcript.srt"), "utf8"));
    await writeFile(join(dir, "prompt.txt"), PROMPT(meta, mins, lines));
    say(`  ready for Seedie: ${join(dir, "prompt.txt")}`);
  }
  say("\nNext: give each prompt.txt to Seedie and save the answer as segments.json in the same folder. Then: package.");
}

// ---------------------------------------------------------------- package
// THE APP'S CONTRACT, field for field (picks-offline/index.html validateMeta), so nothing this writes can be
// refused on the phone. Checked on the FULL outgoing package before anything is written or deleted.
function validatePackage(m, durationSec) {
  const short = (v, max) => v == null || (typeof v === "string" && v.length <= max);
  if (!/^[0-9a-f]{64}$/.test(m.audioSha256 || "")) return "missing audio fingerprint";
  if (!short(m.show, 120)) return "the show name is longer than 120 characters";
  if (!short(m.title, 200)) return "the episode title is longer than 200 characters";
  if (!short(m.sourceNote, 300)) return "the note is longer than 300 characters";
  if (m.episodeId != null && (typeof m.episodeId !== "string" || !/^[A-Za-z0-9:._-]{1,120}$/.test(m.episodeId) || m.episodeId.startsWith("__"))) return "the episode ID is invalid";
  return validateSegments(m, durationSec);
}
function validateSegments(m, durationSec) {
  if (!m || !Array.isArray(m.segments) || m.segments.length < 1 || m.segments.length > 60) return "the answer needs a \"segments\" list (1 to 60 items)";
  const keys = new Set();
  for (const s of m.segments) {
    if (!s || typeof s.key !== "string" || !/^[a-z0-9_-]{1,40}$/i.test(s.key)) return `a segment key is missing or has odd characters (${JSON.stringify(s && s.key)})`;
    if (keys.has(s.key)) return `the key "${s.key}" is used twice`; keys.add(s.key);
    if (typeof s.title !== "string" || !s.title.trim() || s.title.length > 200) return `segment "${s.key}" needs a title under 200 characters`;
    if (s.summary != null && (typeof s.summary !== "string" || s.summary.length > 2000)) return `segment "${s.key}" has a summary over 2000 characters`;
    if (![s.start, s.end].every(Number.isFinite) || s.start < 0 || s.end <= s.start || s.end > durationSec + 0.5) return `segment "${s.key}" has times outside the episode (${s.start} to ${s.end}; the audio is ${durationSec.toFixed(0)} s)`;
  }
  const sorted = [...m.segments].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) if (sorted[i].start < sorted[i - 1].end - 0.05) return `segments "${sorted[i - 1].key}" and "${sorted[i].key}" overlap`;
  return null;
}
const clip = (s, max) => (s || "").length > max ? s.slice(0, max - 1).trimEnd() + "…" : (s || "");
// The quietest SUSTAINED stretch (160 ms) in a window. Usually a pause between sentences, but there is no
// silence threshold: if the speaker never pauses there, the cut can still land mid-word. Listen to check.
function quietest(audio, from, to) {
  from = Math.max(0, from);
  const pcm = execFileSync("ffmpeg", ["-loglevel", "error", "-ss", String(from), "-t", String(to - from), "-i", audio, "-ar", "16000", "-ac", "1", "-f", "s16le", "-"], { maxBuffer: 1 << 26 });
  const n = pcm.length / 2, frame = 320, E = [];
  for (let i = 0; i + frame <= n; i += frame) { let e = 0; for (let j = 0; j < frame; j++) { const v = pcm.readInt16LE((i + j) * 2); e += v * v; } E.push(e / frame); }
  if (!E.length) return from;
  const W = Math.min(8, E.length); let best = 0, bestSum = Infinity;
  for (let i = 0; i + W <= E.length; i++) { let s = 0; for (let k = 0; k < W; k++) s += E[i + k]; if (s < bestSum) { bestSum = s; best = i; } }
  let q = best; for (let k = best; k < best + W; k++) if (E[k] < E[q]) q = k;
  return +(from + (q * frame + frame / 2) / 16000).toFixed(3);
}
const extractJson = text => { const a = text.indexOf("{"), b = text.lastIndexOf("}"); if (a < 0 || b < a) throw new Error("no JSON found"); return JSON.parse(text.slice(a, b + 1)); };
// One name per episode, never shared: show + date + a short ID from the feed's own episode ID, so two
// episodes of the same show on the same day can never overwrite each other.
const nameFor = meta => meta.packageName || `${clip(meta.show.replace(/[^A-Za-z0-9 -]/g, "").trim(), 60)} ${meta.date} ${meta.uid}`;
async function packageAll() {
  const cfg = await loadConfig();
  const todo = (await items()).filter(d => stage(d) === "ready to package");
  if (!todo.length) return say("Nothing to package. (Save Seedie's answer as segments.json in an episode folder first.)");
  for (const dir of todo) {
    const meta = JSON.parse(await readFile(join(dir, "meta.json"), "utf8")), audio = join(dir, "episode.mp3");
    const label = `${meta.show} ${meta.date}`;
    let answer; try { answer = extractJson(await readFile(join(dir, "segments.json"), "utf8")); }
    catch (e) { say(`${label}: segments.json is not readable JSON (${e.message}). Ask Seedie to answer with only the JSON, then save it again.`); continue; }
    const bytes = await readFile(audio), idx = Mp3Slice.scan(bytes), dur = idx.count * idx.frameSec;
    const problem = validateSegments(answer, dur);
    if (problem) { say(`${label}: NOT packaged - ${problem}. Show this message to Seedie, ask for a corrected answer, and save it again.`); continue; }
    // Move each cut to the quietest moment within about a second. Adjacent segments share one cut.
    const segs = [...answer.segments].sort((a, b) => a.start - b.start).map(s => ({ key: s.key, title: s.title.trim(), summary: (s.summary || "").trim(), start: s.start, end: s.end }));
    segs.forEach((s, i) => {
      if (!s._snapped) s.start = quietest(audio, s.start - 1.0, s.start + 0.1);   // a shared cut is already set
      const next = segs[i + 1];
      if (next && Math.abs(next.start - s.end) < 1) { const c = quietest(audio, s.end - 0.5, s.end + 0.6); s.end = c; next.start = c; next._snapped = true; }
      // "end" is where the NEXT thing begins, so look just BEFORE it (searching after let teaser words leak in).
      else s.end = Math.min(dur, quietest(audio, s.end - 1.0, s.end + 0.1));
    });
    for (const s of segs) delete s._snapped;
    const sha = sha256(bytes), name = nameFor(meta);
    const pkg = { episodeId: meta.episodeId, show: clip(meta.show, 120), title: clip(meta.title, 200), sourceNote: `Private copy - ${meta.date}`,
      date: meta.date, packageName: name, audioSha256: sha, src: name + ".mp3", packageVersion: 1, segments: segs };
    const bad = validatePackage(pkg, dur); if (bad) { say(`${label}: NOT packaged - ${bad}`); continue; }
    const json = JSON.stringify(pkg, null, 2);
    if (Buffer.byteLength(json) > 512 * 1024) { say(`${label}: NOT packaged - the package description is too large`); continue; }
    // Never overwrite a different episode. Replacing the SAME audio (after reopen) is allowed.
    const outMp3 = join(cfg.outDir, name + ".mp3"), outJson = join(cfg.outDir, name + ".json");
    if (existsSync(outJson)) {
      let same = false; try { same = JSON.parse(await readFile(outJson, "utf8")).audioSha256 === sha; } catch {}
      if (!same) { say(`${label}: NOT packaged - "${name}" already exists for a DIFFERENT episode; nothing was changed.`); continue; }
    }
    // Write both files under temporary names, check them, then put them in place. Only then clean up.
    await writeFile(outMp3 + ".tmp", bytes); await writeFile(outJson + ".tmp", json);
    if (sha256(await readFile(outMp3 + ".tmp")) !== sha || (await readFile(outJson + ".tmp", "utf8")) !== json) {
      await rm(outMp3 + ".tmp", { force: true }); await rm(outJson + ".tmp", { force: true });
      say(`${label}: NOT packaged - writing to ${cfg.outDir} failed the read-back check; nothing was deleted.`); continue;
    }
    await rename(outMp3 + ".tmp", outMp3); await rename(outJson + ".tmp", outJson);
    // Local transcripts and work audio are deleted once the episode is safely packaged.
    for (const f of ["transcript.srt", "prompt.txt", "episode.mp3", "segments.json"]) await rm(join(dir, f), { force: true });
    await writeFile(join(dir, "done.json"), JSON.stringify({ packaged: new Date().toISOString(), name, segments: segs.length }, null, 2));
    say(`packaged: "${name}" (${segs.length} segments) -> ${cfg.outDir}`);
  }
  say("\nOn the iPhone: Picks > Add episode > Browse > iCloud Drive > Podcast Picks, then select BOTH files of an episode.");
}

// ---------------------------------------------------------------- reopen (fix segments after packaging)
// Copies a packaged episode's audio back into a work folder, so prepare -> Seedie -> package can run again.
// Transcripts are not kept after packaging, so prepare transcribes it again.
async function reopen() {
  const cfg = await loadConfig();
  const name = args.find(a => !a.startsWith("--"));
  if (!name) die('say which episode, for example: node maker.mjs reopen "All In 2026-11-26 60914a" (the file name without .mp3)');
  const json = join(cfg.outDir, name + ".json"), mp3 = join(cfg.outDir, name + ".mp3");
  if (!existsSync(json) || !existsSync(mp3)) die(`no packaged episode called "${name}" in ${cfg.outDir}`);
  const pkg = JSON.parse(await readFile(json, "utf8")), bytes = await readFile(mp3);
  if (sha256(bytes) !== pkg.audioSha256) die("that episode's two files do not match; reopen is not safe");
  const dir = join(WORK, "reopen-" + sha256(Buffer.from(name)).slice(0, 8));
  await rm(dir, { recursive: true, force: true }); await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "meta.json"), JSON.stringify({ show: pkg.show, title: pkg.title, date: pkg.date || "", uid: "", packageName: name, episodeId: pkg.episodeId }, null, 2));
  await writeFile(join(dir, "episode.mp3"), bytes);
  say(`reopened "${name}". Next: prepare (it transcribes again), give the new prompt.txt to Seedie, then package. The phone keeps the old version until you add the new files.`);
}

async function status() {
  const list = await items();
  if (!list.length) return say("No episodes yet. Run fetch.");
  for (const d of list) say(`${stage(d).padEnd(20)} ${d.split(/[\\/]/).pop()}`);
}

// "start" is what the launcher runs first: setup only until it has succeeded once.
const start = async () => { if (!existsSync(CONFIG)) await setup(); };
const CMDS = { start, setup, fetch: fetchEpisodes, prepare, package: packageAll, reopen, status };
if (!CMDS[cmd]) { say('usage: node maker.mjs setup | fetch --days 7 | prepare | package | reopen "<name>" | status'); process.exit(2); }
await CMDS[cmd]();
