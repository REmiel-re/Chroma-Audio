import { readFile, writeFile } from "node:fs/promises";

const source = new URL("./", import.meta.url);
const read = (path) => readFile(new URL(path, source), "utf8");
// Keep the classic script usable by the unpacked page and the single-file build.
const spatial = async name => (await read('spatial/'+name)).replace(/\r\n/g, '\n');
const worklet = (await Promise.all(['eq','field','limiter','insert-path','stream']
  .map(name=>spatial(name+'.js')))).join('\n');
const config = JSON.stringify(JSON.parse(await spatial('preset.json')));
const weights = await readFile(new URL('spatial/weights.f32',source));
if (weights.length !== 160*64*4) throw new Error('Invalid spatial resampling bank');
const engine = ";(()=>{\n'use strict';\nconst cfg="+config+",weights='"+weights.toString('base64')
  +"',moduleURL='data:text/javascript;base64,"+Buffer.from(worklet).toString('base64')+"';\n"
  +await spatial('tuning.js')+'\n'+await spatial('api.js')+'\n})();\n';
const enginePath = new URL('scripts/chroma-spatial.js',source);
if (process.argv.includes('--check')) {
  if ((await readFile(enginePath,'utf8')).replace(/\r\n/g,'\n') !== engine)
    throw new Error('chroma-spatial.js is out of date. Run node build.mjs in the source directory');
} else await writeFile(enginePath,engine);
const template = await read("page.template.html");

// Follow the template's load order so source and bundled pages use the same modules.
const styles = [];
const scripts = [];
let html = template
  .replace(/^ *<link rel="stylesheet" href="(styles\/[\w.-]+\.css)" \/>\r?\n/gm,
    (_, file) => { styles.push(file); return ""; })
  .replace(/^ *<script src="(scripts\/[\w.-]+\.js)"><\/script>\r?\n/gm,
    (_, file) => { scripts.push(file); return ""; });

if (!styles.length || !scripts.length || /(?:href="styles\/|src="scripts\/)/.test(html)) {
  throw new Error("Check the stylesheet and script tags in page.template.html");
}
const inline = async (files) => (await Promise.all(files.map(read))).join("\n").trimEnd();
const css = await inline(styles);
const js = await inline(scripts);
html = html.replace("  </head>", () => `    <style>\n${css}\n    </style>\n  </head>`);
html = html.replace("  </body>", () => `    <script>\n${js}\n    </script>\n  </body>`);

const outputs = ["chroma-audio-player-release-2.0.0.bundled.html", "../index.html"];
for (const name of outputs) {
  if (process.argv.includes("--check")) {
    if ((await read(name)).replaceAll("\r\n", "\n") !== html.replaceAll("\r\n", "\n"))
      throw new Error(name + " is out of date. Run node build.mjs in the source directory.");
    console.log("Verified", name);
  } else {
    await writeFile(new URL(name, source), html);
    console.log("Built", name);
  }
}
