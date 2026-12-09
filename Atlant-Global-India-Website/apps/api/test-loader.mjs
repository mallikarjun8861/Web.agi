import path from "node:path";

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (!specifier.startsWith(".")) throw error;
    const fallbacks = specifier.endsWith(".js")
      ? [`${specifier.slice(0, -3)}.ts`, `${specifier.slice(0, -3)}/index.ts`]
      : path.extname(specifier) ? [] : [`${specifier}.ts`, `${specifier}/index.ts`];
    for (const fallback of fallbacks) {
      try {
        return await nextResolve(fallback, context);
      } catch {
        continue;
      }
    }
    throw error;
  }
}
