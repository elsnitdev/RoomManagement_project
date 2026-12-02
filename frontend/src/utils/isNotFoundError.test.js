import test from "node:test";
import assert from "node:assert/strict";
import { isNotFoundError } from "./isNotFoundError.js";

test("detects HTTP 404 status", () => {
  assert.equal(isNotFoundError({ status: 404, message: "Not found" }), true);
  assert.equal(isNotFoundError({ status: 400, message: "Bad request" }), false);
  assert.equal(isNotFoundError({ status: 500, message: "Server error" }), false);
});

test("detects NOT_FOUND error codes", () => {
  assert.equal(
    isNotFoundError({ details: { code: "NOT_FOUND" } }),
    true,
  );
  assert.equal(
    isNotFoundError({ details: { code: "PROPERTY_NOT_FOUND" } }),
    true,
  );
  assert.equal(
    isNotFoundError({ details: { code: "ROOM_NOT_FOUND" } }),
    true,
  );
  assert.equal(
    isNotFoundError({ details: { code: "FORBIDDEN" } }),
    false,
  );
});

test("handles null and undefined safely", () => {
  assert.equal(isNotFoundError(null), false);
  assert.equal(isNotFoundError(undefined), false);
});
