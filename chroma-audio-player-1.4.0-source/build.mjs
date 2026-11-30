import { readFile, writeFile } from "node:fs/promises";
const version='1.4.0';
const cssFiles=['base.css','player.css','appearance.css','equalizer.css','playlist.css','spectrum.css','responsive.css','lyrics.css'];
const jsFiles=['core.js','audio-analysis.js','playlist.js','player.js','interface.js','appearance.js','lyrics.js','ring-shift.js','drawer-scroll.js','tab-title.js'];
let html=await readFile('page.template.html','utf8');
html=html.replace(/__VERSION__/g,version);
const css=(await Promise.all(cssFiles.map(n=>readFile(`styles/${n}`,'utf8')))).join('');
const js=(await Promise.all(jsFiles.map(n=>readFile(`scripts/${n}`,'utf8')))).join('');
for(const n of cssFiles) html=html.replace(`    <link rel="stylesheet" href="styles/${n}" />\n`,'');
html=html.replace('  </head>',`    <style>\n${css.trimEnd()}\n    </style>\n  </head>`);
for(const n of jsFiles) html=html.replace(`    <script src="scripts/${n}"></script>\n`,'');
html=html.replace('  </body>',`    <script>\n${js.trimEnd()}\n    </script>\n  </body>`);
await writeFile('chroma-audio-player-release-1.4.0.bundled.html',html);
console.log('Built chroma-audio-player-release-1.4.0.bundled.html');

