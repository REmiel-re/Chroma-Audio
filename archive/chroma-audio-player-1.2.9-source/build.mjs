import { readFile, writeFile } from "node:fs/promises";

const cssFiles = ['base.css', 'player.css', 'appearance.css', 'equalizer.css', 'playlist.css', 'spectrum.css', 'responsive.css'];
const jsFiles = ['core.js', 'audio-analysis.js', 'playlist.js', 'player.js', 'interface.js', 'appearance.js'];
let html = await readFile("page.template.html", "utf8");
const css = (await Promise.all(cssFiles.map((name) => readFile(`styles/${name}`, "utf8")))).join("");
const js = (await Promise.all(jsFiles.map((name) => readFile(`scripts/${name}`, "utf8")))).join("");

for (const name of cssFiles) html = html.replace(`    <link rel="stylesheet" href="styles/${name}" />\n`, "");
html = html.replace("  </head>", `    <style>\n${css.trimEnd()}\n    </style>\n  </head>`);
for (const name of jsFiles) html = html.replace(`    <script src="scripts/${name}"></script>\n`, "");
html = html.replace("  </body>", `    <script>\n${js.trimEnd()}\n    </script>\n  </body>`);

await writeFile("chroma-audio-player-release-1.2.9.bundled.html", html);
console.log("Built chroma-audio-player-release-1.2.9.bundled.html");
