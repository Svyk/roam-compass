import { build as esbuild, transform as esbuildTransform } from "esbuild";
import { access, copyFile, mkdir, readFile, readdir, realpath, rm, watch, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const INDEX_HTML = `<!doctype html>
<meta charset="utf-8">
<title>Compass</title>
<p><a href="extension.js">extension.js</a></p>
<p><a href="viewer.js">viewer.js</a></p>
<p><a href="README.md">README.md</a></p>
`;

const thisFile = fileURLToPath(import.meta.url);
const defaultRoot = dirname(thisFile);

const READER_OMITTED_STYLES = new Set([
  "add.css",
  "boards.css",
  "drawings.css",
  "edit.css",
  "export.css",
  "words.css",
]);

const READER_STUBS = Object.freeze({
  "src/view/features/add.js": 'export function createAdd() { return { name: "add" }; }\n',
  "src/view/features/edit.js": 'export function createEdit() { return { name: "edit" }; }\n',
  "src/view/features/boards.js": 'export function createBoards() { return { name: "boards" }; }\n',
  "src/view/features/drawings.js": 'export function createDrawings() { return { name: "drawings" }; }\n',
  "src/view/features/drop.js": 'export function createDrop() { return { name: "drop" }; }\n',
  "src/view/features/export.js": 'export function createExport() { return { name: "export" }; }\n',
  "src/view/features/words.js": [
    'import { readWords } from "../../model/words.js";',
    'export function createWords(ctx) {',
    '  const describe = (name) => {',
    '    const key = String(name ?? "").trim().toLowerCase();',
    '    if (!key || !ctx?.state?.settings) return null;',
    '    const hit = readWords(ctx.state.settings).find((w) => String(w.name ?? "").trim().toLowerCase() === key);',
    '    return hit ? { name: hit.name, side: hit.side, partner: hit.partner, label: hit.label, description: hit.description, color: hit.color, relation: hit.relation } : null;',
    '  };',
    '  return { name: "words", open() {}, close() {}, isOpen: () => false, describe, commands: () => [] };',
    '}',
  ].join("\n"),
  "src/view/word-picker.js": 'export function createWordPicker() { return { open() { return false; } }; }\n',
});

const rejectRemoteImports = {
  name: "reject-remote-imports",
  setup(build) {
    build.onResolve({ filter: /^(?:https?:)?\/\// }, ({ path }) => ({
      errors: [{ text: `Remote import is not allowed in a self-contained Roam extension: ${path}` }],
    }));
  },
};

async function fileExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function canonicalPath(path) {
  try {
    return await realpath(path);
  } catch {
    return resolve(path);
  }
}

export async function buildDefines(rootDirectory = defaultRoot) {
  const pkgPath = resolve(rootDirectory, "package.json");
  let build = "development";
  if (await fileExists(pkgPath)) {
    const pkg = JSON.parse(await readFile(pkgPath, "utf8"));
    if (typeof pkg.version === "string" && pkg.version) build = pkg.version;
  }
  return { __COMPASS_BUILD__: JSON.stringify(build) };
}

async function viewerStubPlugin(rootDirectory) {
  const root = await canonicalPath(rootDirectory);
  const stubMap = new Map(
    Object.entries(READER_STUBS).map(([rel, code]) => [resolve(root, rel), code]),
  );
  return {
    name: "viewer-stubs",
    setup(build) {
      build.onLoad({ filter: /\.js$/ }, async ({ path }) => {
        const key = await canonicalPath(path);
        const stub = stubMap.get(key) ?? stubMap.get(resolve(path));
        if (stub != null) return { contents: stub, loader: "js" };
        return null;
      });
    },
  };
}

export function createViewerAssetsPlugin(rootDirectory, viewerAssets) {
  const targetPromise = canonicalPath(resolve(rootDirectory, "src/view/viewer-assets.js"));
  const jsConst = JSON.stringify(String(viewerAssets?.viewerJs ?? ""));
  const cssConst = JSON.stringify(String(viewerAssets?.viewerCss ?? ""));
  return {
    name: "embed-viewer-assets",
    setup(build) {
      build.onLoad({ filter: /viewer-assets\.js$/ }, async ({ path }) => {
        const [targetPath, resolvedPath] = await Promise.all([targetPromise, canonicalPath(path)]);
        if (resolvedPath !== targetPath) return null;
        const source = await readFile(targetPath, "utf8");
        const contents = source
          .replace('export const EMBEDDED_VIEWER_JS = "";', () => `export const EMBEDDED_VIEWER_JS = ${jsConst};`)
          .replace('export const EMBEDDED_VIEWER_CSS = "";', () => `export const EMBEDDED_VIEWER_CSS = ${cssConst};`);
        return { contents, loader: "js" };
      });
    },
  };
}

export async function bundleViewer({
  rootDirectory = defaultRoot,
  entryPoint = "src/viewer/entry.js",
  banner = "",
} = {}) {
  const stubs = await viewerStubPlugin(rootDirectory);
  const define = await buildDefines(rootDirectory);
  const result = await esbuild({
    absWorkingDir: resolve(rootDirectory),
    entryPoints: [entryPoint],
    bundle: true,
    write: false,
    outfile: "viewer.js",
    format: "iife",
    platform: "browser",
    target: ["es2020"],
    charset: "utf8",
    legalComments: "none",
    minify: true,
    sourcemap: false,
    treeShaking: true,
    logLevel: "silent",
    plugins: [rejectRemoteImports, stubs],
    define,
    banner: banner ? { js: banner } : undefined,
  });
  const output = result.outputFiles.find((file) => file.path.endsWith("viewer.js"));
  if (!output) throw new Error("esbuild did not emit viewer.js");
  return output.text;
}

async function readStyles(rootDirectory, { exclude = null } = {}) {
  const base = await readFile(resolve(rootDirectory, "src/extension.css"), "utf8");
  let entries;
  try {
    entries = await readdir(resolve(rootDirectory, "src/styles"), { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") return base;
    throw error;
  }
  const names = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".css") && (!exclude || !exclude.has(entry.name)))
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (!names.length) return base;
  const extras = await Promise.all(
    names.map((name) => readFile(resolve(rootDirectory, "src/styles", name), "utf8")),
  );
  return [base, ...extras].join("\n");
}

export async function readViewerStyles(rootDirectory = defaultRoot) {
  const base = await readStyles(rootDirectory, { exclude: READER_OMITTED_STYLES });
  const parts = [base];
  for (const rel of ["src/viewer/viewer.css", "src/viewer/icons.css"]) {
    const abs = resolve(rootDirectory, rel);
    if (await fileExists(abs)) {
      parts.push(await readFile(abs, "utf8"));
    }
  }
  const combined = parts.join("\n");
  const transformed = await esbuildTransform(combined, {
    loader: "css",
    minify: true,
    charset: "utf8",
    legalComments: "none",
  });
  return transformed.code;
}

export async function renderViewerArtifacts(rootDirectory = defaultRoot, { banner = "" } = {}) {
  const entryAbs = resolve(rootDirectory, "src/viewer/entry.js");
  if (!(await fileExists(entryAbs))) return null;
  const [viewerJs, viewerCss] = await Promise.all([
    bundleViewer({ rootDirectory, banner }),
    readViewerStyles(rootDirectory),
  ]);
  return { viewerJs, viewerCss };
}

export async function bundleEntry({
  rootDirectory = defaultRoot,
  entryPoint = "src/extension.js",
  banner = "",
  viewerAssets = undefined,
} = {}) {
  let resolvedViewer = viewerAssets;
  if (resolvedViewer === undefined && entryPoint === "src/extension.js") {
    const pkgPath = resolve(rootDirectory, "package.json");
    let viewerBanner = "";
    if (await fileExists(pkgPath)) {
      const pkg = JSON.parse(await readFile(pkgPath, "utf8"));
      viewerBanner = `/* Compass Reader v${pkg.version} | MIT | generated; edit src/ */`;
    }
    resolvedViewer = await renderViewerArtifacts(rootDirectory, { banner: viewerBanner });
  }
  const plugins = [rejectRemoteImports];
  if (resolvedViewer && await fileExists(resolve(rootDirectory, "src/view/viewer-assets.js"))) {
    plugins.push(createViewerAssetsPlugin(rootDirectory, resolvedViewer));
  }
  const define = await buildDefines(rootDirectory);
  const result = await esbuild({
    absWorkingDir: resolve(rootDirectory),
    entryPoints: [entryPoint],
    bundle: true,
    write: false,
    outfile: "extension.js",
    format: "esm",
    platform: "browser",
    target: ["es2020"],
    charset: "utf8",
    legalComments: "none",
    minify: false,
    sourcemap: false,
    treeShaking: true,
    logLevel: "silent",
    plugins,
    define,
    banner: banner ? { js: banner } : undefined,
  });
  const output = result.outputFiles.find((file) => file.path.endsWith("extension.js"));
  if (!output) throw new Error("esbuild did not emit extension.js");
  return output.text;
}

export async function renderArtifacts(rootDirectory = defaultRoot) {
  const packageMetadata = JSON.parse(await readFile(resolve(rootDirectory, "package.json"), "utf8"));
  const banner = `/* Compass v${packageMetadata.version} | MIT | generated; edit src/ */`;
  const viewerBanner = `/* Compass Reader v${packageMetadata.version} | MIT | generated; edit src/ */`;
  const viewer = await renderViewerArtifacts(rootDirectory, { banner: viewerBanner });
  return {
    javascript: await bundleEntry({ rootDirectory, banner, viewerAssets: viewer }),
    css: await readStyles(rootDirectory),
    viewerJs: viewer?.viewerJs ?? null,
    viewerCss: viewer?.viewerCss ?? null,
  };
}

export async function build(rootDirectory = defaultRoot) {
  const { javascript, css, viewerJs, viewerCss } = await renderArtifacts(rootDirectory);
  const deployDir = resolve(rootDirectory, "deploy");
  const rootWrites = [
    writeFile(resolve(rootDirectory, "extension.js"), javascript, "utf8"),
    writeFile(resolve(rootDirectory, "extension.css"), css, "utf8"),
  ];
  if (viewerJs != null) rootWrites.push(writeFile(resolve(rootDirectory, "viewer.js"), viewerJs, "utf8"));
  if (viewerCss != null) rootWrites.push(writeFile(resolve(rootDirectory, "viewer.css"), viewerCss, "utf8"));
  await Promise.all(rootWrites);
  await rm(deployDir, { recursive: true, force: true });
  await mkdir(deployDir, { recursive: true });
  const deployWrites = [
    writeFile(resolve(deployDir, "extension.js"), javascript, "utf8"),
    writeFile(resolve(deployDir, "extension.css"), css, "utf8"),
    ...["README.md", "CHANGELOG.md", "LICENSE"].map((name) => (
      copyFile(resolve(rootDirectory, name), resolve(deployDir, name))
    )),
    writeFile(resolve(deployDir, ".nojekyll"), "", "utf8"),
    writeFile(resolve(deployDir, "index.html"), INDEX_HTML, "utf8"),
  ];
  if (viewerJs != null) deployWrites.push(writeFile(resolve(deployDir, "viewer.js"), viewerJs, "utf8"));
  if (viewerCss != null) deployWrites.push(writeFile(resolve(deployDir, "viewer.css"), viewerCss, "utf8"));
  await Promise.all(deployWrites);
  process.stdout.write(`Built extension.js, extension.css, viewer.js, viewer.css, and ${deployDir}\n`);
}

export async function verifyGeneratedArtifacts(rootDirectory = defaultRoot) {
  const expected = await renderArtifacts(rootDirectory);
  const comparisons = [
    ["extension.js", expected.javascript],
    ["extension.css", expected.css],
    ["deploy/extension.js", expected.javascript],
    ["deploy/extension.css", expected.css],
    ["deploy/README.md", await readFile(resolve(rootDirectory, "README.md"), "utf8")],
    ["deploy/CHANGELOG.md", await readFile(resolve(rootDirectory, "CHANGELOG.md"), "utf8")],
    ["deploy/LICENSE", await readFile(resolve(rootDirectory, "LICENSE"), "utf8")],
    ["deploy/.nojekyll", ""],
  ];
  if (expected.viewerJs != null) {
    comparisons.push(["viewer.js", expected.viewerJs], ["deploy/viewer.js", expected.viewerJs]);
  }
  if (expected.viewerCss != null) {
    comparisons.push(["viewer.css", expected.viewerCss], ["deploy/viewer.css", expected.viewerCss]);
  }
  const drift = [];
  for (const [filename, expectedContent] of comparisons) {
    let actual;
    try {
      actual = await readFile(resolve(rootDirectory, filename), "utf8");
    } catch {
      drift.push(`${filename} is missing`);
      continue;
    }
    if (actual !== expectedContent) drift.push(`${filename} is stale`);
  }
  if (drift.length) throw new Error(`Generated artifact drift:\n- ${drift.join("\n- ")}`);
}

async function main() {
  await build();
  if (!process.argv.includes("--watch")) return;
  process.stdout.write("Watching src/ for changes. Press Ctrl-C to stop.\n");
  const watcher = watch(resolve(defaultRoot, "src"), { recursive: true });
  let pending = Promise.resolve();
  for await (const event of watcher) {
    if (!event.filename || !/\.(?:js|css)$/.test(event.filename)) continue;
    pending = pending.then(() => build(), () => build());
    await pending;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === thisFile) await main();
