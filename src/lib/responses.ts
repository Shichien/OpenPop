export function noStoreJson(payload: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  const json = JSON.stringify(payload);
  const encoder = new TextEncoder();
  let offset = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= json.length) { controller.close(); return; }
      let end = Math.min(offset + 32 * 1024, json.length);
      // Do not split a UTF-16 surrogate pair across UTF-8 chunks.
      if (end < json.length && /[\uD800-\uDBFF]/.test(json[end - 1])) end -= 1;
      controller.enqueue(encoder.encode(json.slice(offset, end)));
      offset = end;
    },
  });
  return new Response(body, { ...init, headers });
}

export function errorJson(detail: string, status = 400): Response {
  return noStoreJson({ detail }, { status });
}
