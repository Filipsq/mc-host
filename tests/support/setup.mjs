// Lets Node load the site's own modules as they are (see tests/README.md):
// "@/..." and imports without an extension, and stand-ins for what only exists inside Next.
import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve as join } from "node:path";
import ts from "typescript";

const src = join(import.meta.dirname, "../../src");
const STAND_INS = {
  "server-only": "export {};",
  // Work to do after the response starts right away.
  "next/server": `export const after = (work) => void Promise.resolve().then(typeof work === "function" ? work : () => work).catch(console.error);`,
};

registerHooks({
  resolve(specifier, context, next) {
    if (specifier in STAND_INS && !context.parentURL?.includes("/node_modules/")) return { url: `stand-in:${specifier}`, shortCircuit: true };
    const path = specifier.startsWith("@/")
      ? join(src, specifier.slice(2))
      : /^\.{1,2}\//.test(specifier) && context.parentURL?.startsWith("file:")
        ? join(fileURLToPath(context.parentURL), "..", specifier)
        : null;
    if (path) {
      for (const ending of ["", ".ts", ".tsx", "/index.ts"]) {
        if (/\.\w+$/.test(path + ending) && existsSync(path + ending)) {
          const url = pathToFileURL(path + ending).href;
          return { url, shortCircuit: true, ...(url.endsWith(".json") ? { importAttributes: { type: "json" } } : {}) };
        }
      }
    }
    // Next has no "exports" for Node to find these by.
    return next(/^next\/[a-z-]+$/.test(specifier) ? `${specifier}.js` : specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith("stand-in:")) return { format: "module", source: STAND_INS[url.slice("stand-in:".length)], shortCircuit: true };
    if (url.startsWith("file:") && /\.tsx?$/.test(url) && !url.includes("/node_modules/")) {
      const fileName = fileURLToPath(url);
      const { outputText } = ts.transpileModule(readFileSync(fileName, "utf8"), {
        fileName,
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, inlineSourceMap: true },
      });
      return { format: "module", source: outputText, shortCircuit: true };
    }
    return next(url, context);
  },
});
