/* Copies the web app into a native app folder, with fonts bundled so it works offline.
   Usage: node tools/bundle-web.js <output folder> <node_modules with @fontsource packages> */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const [out, modules] = process.argv.slice(2).map(p => p && path.resolve(p));
if (!out || !modules) { console.error("Usage: node tools/bundle-web.js <output folder> <node_modules>"); process.exit(1); }
if (ROOT.startsWith(out)) { console.error("Refusing to overwrite the project folder."); process.exit(1); }

const FONTS = [["nunito", [600, 700, 800]], ["noto-serif-sc", [600, 700]]];

let html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "fonts"), { recursive: true });
for (const dir of ["audio", "icons"]) fs.cpSync(path.join(ROOT, dir), path.join(out, dir), { recursive: true });

for (const f of scripts) {
  const src = path.join(ROOT, f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(out, f));
  else if (f === "login.js") html = html.replace(`<script src="${f}"></script>\n`, ""); // optional: only for local-hash login
  else throw new Error(`index.html needs ${f}, but it does not exist`);
}

let css = "";
for (const [name, weights] of FONTS) {
  const pkg = path.join(modules, "@fontsource", name);
  for (const w of weights) css += fs.readFileSync(path.join(pkg, `${w}.css`), "utf8") + "\n";
  for (const [, file] of css.matchAll(/url\(\.\/files\/([^)]+\.woff2)\)/g)) {
    const src = path.join(pkg, "files", file);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(out, "fonts", file));
  }
}
css = css.replace(/,\s*url\([^)]+\.woff\)\s*format\(['"]woff['"]\)/g, "").replace(/\.\/files\//g, "./");
fs.writeFileSync(path.join(out, "fonts", "fonts.css"), css);

const before = html;
html = html
  .replace(/<link rel="preconnect"[^>]*>\n/, "")
  .replace(/<link rel="manifest"[^>]*>\n/, "")
  .replace(/<link href="https:\/\/fonts\.googleapis\.com[^>]*>/, '<link href="fonts/fonts.css" rel="stylesheet">');
if (html === before || html.includes("fonts.googleapis.com")) throw new Error("Could not replace the Google Fonts link in index.html");
fs.writeFileSync(path.join(out, "index.html"), html);
console.log(`Bundled ${scripts.length} scripts into ${out}`);
