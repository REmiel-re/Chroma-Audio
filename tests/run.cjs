// Run serially so timing-sensitive UI and audio tests do not compete.
const {spawnSync} = require("node:child_process");
const path = require("node:path");
const cwd = path.resolve(__dirname, "..");
function run(...args) {
  console.log("\n>", process.execPath, ...args);
  const result = spawnSync(process.execPath, args, {cwd, stdio:"inherit"});
  if (result.error) throw result.error;
  return result.status === 0;
}
if (!run("chroma-audio-player-2.0.0-source/build.mjs", "--check")) process.exit(1);
const suites = ["upgrade", "visualizer", "switching", "pro", "playlist", "spatial", "controls", "color", "picker-motion",
  "playback-ui", "segmented", "ribbon", "background"];
const requested = process.argv.slice(2);
const selected = requested.length ? requested : suites;
const failed = [];
for (const suite of selected) {
  if (!suites.includes(suite)) throw new Error("Unknown suite: " + suite);
  if (!run("tests/" + suite + ".cjs")) failed.push(suite);
}
console.log("Passed", selected.length - failed.length, "of", selected.length);
if (failed.length) {
  console.error("Failed:", failed.join(", "));
  process.exitCode = 1;
}
