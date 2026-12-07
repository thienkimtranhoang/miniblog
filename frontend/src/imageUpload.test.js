import assert from "node:assert/strict";
import test from "node:test";
import { clipboardImage, imageError, MAX_IMAGE_BYTES } from "./imageUpload.js";

test("extracts copied images, skipping accompanying HTML and text", () => {
  const image = new File(["image"], "clipboard.png", { type: "image/png" });
  const result = clipboardImage({ items: [
    { kind: "string", type: "text/html" },
    { kind: "file", type: "image/png", getAsFile: () => image },
  ] });
  assert.equal(result, image);
  assert.equal(imageError(result), "");
});

test("falls back to clipboard files when items are unavailable", () => {
  const image = new File(["image"], "photo.jpg", { type: "image/jpeg" });
  assert.equal(clipboardImage({ files: [image] }), image);
  assert.equal(clipboardImage({ items: [{ kind: "file", type: "image/png", getAsFile: () => null }], files: [image] }), image);
});

test("leaves ordinary text and image URLs for normal text pasting", () => {
  assert.equal(clipboardImage({ items: [{ kind: "string", type: "text/plain" }] }), null);
  assert.equal(clipboardImage(null), null);
});

test("rejects unsupported, empty, and oversized images", () => {
  assert.match(imageError({ type: "image/svg+xml", size: 20 }), /JPEG/);
  assert.match(imageError({ type: "image/png", size: 0 }), /empty/);
  assert.match(imageError({ type: "image/png", size: MAX_IMAGE_BYTES + 1 }), /3 MB/);
  assert.equal(imageError({ type: "image/png", size: MAX_IMAGE_BYTES }), "");
});
