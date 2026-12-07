export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

export function clipboardImage(clipboardData) {
  for (const item of Array.from(clipboardData?.items || [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  return Array.from(clipboardData?.files || []).find((file) => file.type.startsWith("image/")) || null;
}

export function imageError(file) {
  if (!IMAGE_TYPES.includes(file.type)) return "Choose a JPEG, PNG, WEBP, or GIF image.";
  if (!file.size) return "This image is empty. Copy or choose another image.";
  if (file.size > MAX_IMAGE_BYTES) return "Choose an image no larger than 3 MB.";
  return "";
}
