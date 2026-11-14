import assert from "node:assert/strict";
import test from "node:test";

import {
  MultipartBodyTooLargeError,
  parseBoundedMultipart,
} from "../../lib/boundedMultipart.ts";

test("bounded multipart parses a body below the aggregate limit", async () => {
  const form = new FormData();
  form.set("email", "member@example.com");
  form.set("image", new Blob(["small"], { type: "image/png" }), "slip.png");
  const request = new Request("https://bankerai.example/api/slip-scan", {
    method: "POST",
    body: form,
  });

  const parsed = await parseBoundedMultipart(request, 10_000);
  assert.equal(parsed.get("email"), "member@example.com");
  assert.equal((parsed.get("image") as File).size, 5);
});

test("bounded multipart counts actual streamed bytes when content-length is absent", async () => {
  const boundary = "bankerai-test-boundary";
  const body = `--${boundary}\r\nContent-Disposition: form-data; name="padding"\r\n\r\n${"x".repeat(512)}\r\n--${boundary}--\r\n`;
  const request = new Request("https://bankerai.example/api/slip-scan", {
    method: "POST",
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
    body,
  });

  await assert.rejects(
    parseBoundedMultipart(request, 128),
    MultipartBodyTooLargeError,
  );
});
