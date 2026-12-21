import { readFile, writeFile } from "node:fs/promises";

const version = "1.5.0";
const source = new URL("./", import.meta.url);
const read = (path) => readFile(new URL(path, source), "utf8");
const template = await read("page.template.html");

// Follow the template's load order so source and bundled pages use the same modules.
const styles = [];
const scripts = [];
let html = template
  .replaceAll("__VERSION__", version)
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

const bundle = `chroma-audio-player-release-${version}.bundled.html`;
await writeFile(new URL(bundle, source), html);
console.log("Built", bundle);

