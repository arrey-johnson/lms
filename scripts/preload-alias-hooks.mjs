import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const src = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "../src") + "/").href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const target = new URL(`${specifier.slice(2)}.ts`, src);
    return nextResolve(target.href, context);
  }
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    !/\.(ts|js|mjs|cjs|json|node)$/.test(specifier)
  ) {
    return nextResolve(`${specifier}.ts`, context);
  }
  return nextResolve(specifier, context);
}
