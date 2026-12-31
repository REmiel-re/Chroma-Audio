const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const wav = Buffer.alloc(44 + 88200 * 7);
wav.write("RIFF"); wav.write("WAVEfmt ",8); wav.write("data",36);
for (const [i,n] of [[4,wav.length-8],[16,16],[24,44100],[28,88200],[40,wav.length-44]]) wav.writeUInt32LE(n,i);
for (const [i,n] of [[20,1],[22,1],[32,2],[34,16]]) wav.writeUInt16LE(n,i);

// Serve both releases at the same origin in a fresh context without a network request.
(async () => {
  const browser = await chromium.launch({channel:"msedge",args:["--mute-audio"]});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    let file = "archive/chroma-audio-player-release-1.6.0.html";
    const url = "https://upgrade.test/index.html";
    await page.route(url, route => route.fulfill({
      path:path.resolve(__dirname, "..", file), contentType:"text/html; charset=utf-8"
    }));
    await page.goto(url);
    await page.waitForFunction(() => !restoring);
    await page.setInputFiles("#audioInput", ["A.wav","B.wav"].map(name =>
      ({name, mimeType:"audio/wav", buffer:wav})));
    await page.waitForFunction(() => tracks.length === 2 && tracks.every(t => t.maxHz) && !librarySaving);
    const ids = await page.evaluate(async () => {
      await selectTrack(1);
      listLoop = true;
      outputVolume = .37;
      writeState();
      return tracks.map(t => t.id);
    });
    await page.setInputFiles("#lyricsInput", {name:"B.lrc",mimeType:"text/plain",buffer:Buffer.from("[00:00.00]migration")});
    await page.waitForFunction(() => Lyrics.entries.length === 1 && !librarySaving);
    file = "index.html";
    await page.reload();
    await page.waitForFunction(() => !restoring && Lyrics.entries.length === 1);
    assert.deepEqual(await page.evaluate(() => [tracks.map(t=>t.id), currentTrack, playbackOrder,
      outputVolume, Lyrics.entries[0].text, spatialPreset]), [ids,1,"listLoop",.37,"migration","off"]);
    console.log("PASS v1.6.0 upgrade preserves playlist IDs, selection, list loop, volume and lyrics");
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
