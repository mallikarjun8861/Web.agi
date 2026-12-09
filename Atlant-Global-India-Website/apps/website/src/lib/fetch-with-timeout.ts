const REQUEST_TIMEOUT_MS = 30_000;

export async function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const abortFromCaller = () => controller.abort(init?.signal?.reason);
  if (init?.signal?.aborted) controller.abort(init.signal.reason);
  else init?.signal?.addEventListener("abort", abortFromCaller, { once: true });

  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (requestError) {
    if (controller.signal.aborted && !init?.signal?.aborted) {
      throw new Error("The request took too long to respond. Please retry.");
    }
    throw requestError;
  } finally {
    window.clearTimeout(timeout);
    init?.signal?.removeEventListener("abort", abortFromCaller);
  }
}
