import assert from "node:assert/strict";
import test from "node:test";
import { createLoginCaptcha, verifyLoginCaptcha, type LoginCaptchaScope } from "./login-captcha.ts";

function answerFor(prompt: string) {
  const match = prompt.match(/^Solve: (\d+) ([+-]) (\d+)$/);
  assert.ok(match);
  const first = Number(match[1]);
  const second = Number(match[3]);
  return String(match[2] === "+" ? first + second : first - second);
}

test("validates a server-issued challenge once and only for its intended login scope", () => {
  const scope: LoginCaptchaScope = "business";
  const challenge = createLoginCaptcha(scope);
  const answer = answerFor(challenge.prompt);

  assert.equal(verifyLoginCaptcha(challenge.challengeId, answer, scope), true);
  assert.equal(verifyLoginCaptcha(challenge.challengeId, answer, scope), false);
});

test("consumes challenges after incorrect answers or scope mismatches", () => {
  const wrongAnswerChallenge = createLoginCaptcha("hr");
  assert.equal(verifyLoginCaptcha(wrongAnswerChallenge.challengeId, "999", "hr"), false);
  assert.equal(verifyLoginCaptcha(
    wrongAnswerChallenge.challengeId,
    answerFor(wrongAnswerChallenge.prompt),
    "hr",
  ), false);

  const wrongScopeChallenge = createLoginCaptcha("business");
  assert.equal(verifyLoginCaptcha(
    wrongScopeChallenge.challengeId,
    answerFor(wrongScopeChallenge.prompt),
    "hr",
  ), false);
});

test("rejects expired challenges", () => {
  const issuedAt = 1_000;
  const challenge = createLoginCaptcha("hr", issuedAt);

  assert.equal(verifyLoginCaptcha(
    challenge.challengeId,
    answerFor(challenge.prompt),
    "hr",
    issuedAt + 3 * 60 * 1000,
  ), false);
});
