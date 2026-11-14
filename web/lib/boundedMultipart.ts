export class MultipartBodyTooLargeError extends Error {
  constructor() {
    super("multipart body exceeds the configured limit");
    this.name = "MultipartBodyTooLargeError";
  }
}

/** Parse multipart data only after enforcing a limit on bytes actually read. */
export async function parseBoundedMultipart(
  request: Request,
  maxBytes: number,
): Promise<FormData> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new RangeError("maxBytes must be a positive safe integer");
  }
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data;")) {
    throw new TypeError("multipart/form-data is required");
  }
  const declaredRaw = request.headers.get("content-length");
  if (declaredRaw) {
    const declared = Number(declaredRaw);
    if (!Number.isSafeInteger(declared) || declared < 0) {
      throw new TypeError("invalid content-length");
    }
    if (declared > maxBytes) throw new MultipartBodyTooLargeError();
  }
  if (!request.body) throw new TypeError("request body is required");

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new MultipartBodyTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Response(body, { headers: { "content-type": contentType } }).formData();
}
