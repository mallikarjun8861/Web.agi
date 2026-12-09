import { useCallback, useEffect, useRef, useState } from "react";
import { fetchWithTimeout } from "./fetch-with-timeout";

type LoginCaptchaScope = "business" | "hr";

function responseMessage(payload: unknown, fallback: string) {
  if (
    payload &&
    typeof payload === "object" &&
    "message" in payload &&
    typeof payload.message === "string"
  ) return payload.message;
  return fallback;
}

export function useLoginCaptcha(scope: LoginCaptchaScope, enabled: boolean) {
  const [challengeId, setChallengeId] = useState("");
  const [prompt, setPrompt] = useState("");
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const requestSequence = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = ++requestSequence.current;
    setChallengeId("");
    setPrompt("");
    setAnswer("");
    setLoadError("");
    setLoading(true);
    try {
      const response = await fetchWithTimeout(
        `/api/admin/auth/captcha?scope=${scope}`,
        { credentials: "same-origin", cache: "no-store" },
      );
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(responseMessage(payload, "Unable to load a CAPTCHA challenge."));
      if (
        !payload ||
        typeof payload !== "object" ||
        !("ok" in payload) ||
        payload.ok !== true ||
        !("challengeId" in payload) ||
        typeof payload.challengeId !== "string" ||
        !("prompt" in payload) ||
        typeof payload.prompt !== "string"
      ) {
        throw new Error("The CAPTCHA service returned an unexpected response.");
      }
      if (requestId !== requestSequence.current) return;
      setChallengeId(payload.challengeId);
      setPrompt(payload.prompt);
    } catch (captchaError) {
      if (requestId !== requestSequence.current) return;
      setLoadError(captchaError instanceof Error ? captchaError.message : "Unable to load a CAPTCHA challenge.");
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    if (!enabled) {
      requestSequence.current += 1;
      setChallengeId("");
      setPrompt("");
      setAnswer("");
      setLoadError("");
      setLoading(false);
      return;
    }
    void refresh();
    return () => {
      requestSequence.current += 1;
    };
  }, [enabled, refresh]);

  return { challengeId, prompt, answer, setAnswer, loading, loadError, refresh };
}
