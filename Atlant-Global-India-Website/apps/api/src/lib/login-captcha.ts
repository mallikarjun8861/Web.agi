import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

export type LoginCaptchaScope = "business" | "hr";

const challengeLifetimeMs = 3 * 60 * 1000;
const maxActiveChallenges = 5_000;
const challenges = new Map<string, {
  answerHash: Buffer;
  expiresAt: number;
  scope: LoginCaptchaScope;
}>();

function removeExpiredChallenges(now: number) {
  for (const [id, challenge] of challenges) {
    if (challenge.expiresAt > now) break;
    challenges.delete(id);
  }
}

export function createLoginCaptcha(scope: LoginCaptchaScope, now = Date.now()) {
  removeExpiredChallenges(now);
  while (challenges.size >= maxActiveChallenges) {
    const oldestId = challenges.keys().next().value;
    if (oldestId === undefined) break;
    challenges.delete(oldestId);
  }

  let first = randomInt(2, 20);
  let second = randomInt(2, 20);
  const operator = randomInt(0, 2) === 0 ? "+" : "-";
  if (operator === "-" && first < second) [first, second] = [second, first];
  const answer = String(operator === "+" ? first + second : first - second);
  const challengeId = randomBytes(24).toString("base64url");
  challenges.set(challengeId, {
    answerHash: createHash("sha256").update(answer).digest(),
    expiresAt: now + challengeLifetimeMs,
    scope,
  });

  return {
    challengeId,
    prompt: `Solve: ${first} ${operator} ${second}`,
  };
}

export function verifyLoginCaptcha(
  challengeId: string,
  answer: string,
  scope: LoginCaptchaScope,
  now = Date.now(),
) {
  const challenge = challenges.get(challengeId);
  if (!challenge) return false;
  challenges.delete(challengeId);
  if (challenge.expiresAt <= now || challenge.scope !== scope || !/^\d{1,2}$/.test(answer.trim())) {
    return false;
  }

  const submittedHash = createHash("sha256").update(answer.trim()).digest();
  return timingSafeEqual(challenge.answerHash, submittedHash);
}
