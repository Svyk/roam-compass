// Reader bundle assets for interactive HTML export.
// build.mjs injects EMBEDDED_VIEWER_JS and EMBEDDED_VIEWER_CSS as single string constants
// when bundling extension.js (or leaves them empty to fall back to same-origin fetch).

export const EMBEDDED_VIEWER_JS = "";
export const EMBEDDED_VIEWER_CSS = "";

let cachedPromise = null;

function resolveAssetUrl(filename) {
  try {
    if (typeof import.meta?.url === "string" && import.meta.url) {
      return new URL(filename, import.meta.url).href;
    }
  } catch {
    // Ignore invalid base URL.
  }
  return filename;
}

export async function loadViewerAssets() {
  const override = globalThis.__COMPASS_VIEWER_ASSETS__;
  if (override && typeof override.viewerJs === "string" && typeof override.viewerCss === "string") {
    return { viewerJs: override.viewerJs, viewerCss: override.viewerCss };
  }
  if (EMBEDDED_VIEWER_JS && EMBEDDED_VIEWER_CSS) {
    return { viewerJs: EMBEDDED_VIEWER_JS, viewerCss: EMBEDDED_VIEWER_CSS };
  }
  if (!cachedPromise) {
    cachedPromise = (async () => {
      if (typeof globalThis.fetch !== "function") {
        throw new Error("Could not load the interactive reader files.");
      }
      const [jsRes, cssRes] = await Promise.all([
        globalThis.fetch(resolveAssetUrl("viewer.js")),
        globalThis.fetch(resolveAssetUrl("viewer.css")),
      ]);
      if (!jsRes.ok || !cssRes.ok) {
        throw new Error("Could not load the interactive reader files from the extension host.");
      }
      const [viewerJs, viewerCss] = await Promise.all([jsRes.text(), cssRes.text()]);
      return { viewerJs, viewerCss };
    })().catch((error) => {
      cachedPromise = null;
      throw error;
    });
  }
  return cachedPromise;
}
