import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, message, toApiError } from "./errors.ts";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("reads the envelope", async () => {
  const body = { error: { code: "duplicate_file", details: { same_as: "a.csv" } } };
  const error = await toApiError(json(409, body));
  assert.equal(error.status, 409);
  assert.equal(error.code, "duplicate_file");
  assert.deepEqual(error.details, { same_as: "a.csv" });
});

test("a plain-text 500 is server_error", async () => {
  const error = await toApiError(new Response("Internal Server Error", { status: 500 }));
  assert.equal(error.code, "server_error");
});

test("each sign-in code has its own sentence; unknown codes get the generic one", () => {
  assert.match(message(new ApiError(401, "invalid_credentials", null)), /don't match/);
  assert.match(message(new ApiError(429, "too_many_attempts", null)), /15 minutes/);
  assert.match(message(new ApiError(403, "foreign_origin", null)), /hub's own address/);
  assert.match(message(new ApiError(404, "Not Found", null)), /Try again in a minute/);
});

test("validation errors never echo what was sent", () => {
  const details = [{ loc: ["body", "password"], input: "secret-password-123" }];
  assert.ok(!message(new ApiError(422, "validation_error", details)).includes("secret-password"));
});

test("a malware refusal never names what the scanner found", () => {
  const sentence = message(new ApiError(422, "malware_found", { signature: "Eicar-Test-Signature" }));
  assert.match(sentence, /may contain malware/);
  assert.ok(!sentence.includes("Eicar"));
});

test("a domain that belongs to no organisation says what to do instead", () => {
  assert.match(message(new ApiError(422, "domain_not_registered", null)), /Ask an admin.*people one by one/);
});
