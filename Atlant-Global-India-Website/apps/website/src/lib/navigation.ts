const initialDocumentPath =
  typeof window === "undefined" ? "" : window.location.pathname;
let reloadRestoreUsed = false;

export function isDocumentReload() {
  if (
    typeof window === "undefined" ||
    typeof performance === "undefined" ||
    reloadRestoreUsed ||
    window.location.pathname !== initialDocumentPath
  ) {
    return false;
  }
  const navigation = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;
  if (navigation?.type !== "reload") return false;
  reloadRestoreUsed = true;
  return true;
}
