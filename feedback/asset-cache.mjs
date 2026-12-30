// Match Vite's content-hashed assets only. Never cache an HTML fallback for a missing chunk.
export const isBuildAsset = (path) =>
  /^\/assets\/[\w.-]+-[\w-]{8}\.(?:js|css|png|webp|svg|woff2|wasm)$/.test(path);

export async function serveAsset(req, assets) {
  const response = await assets.fetch(req);
  if (
    !['GET', 'HEAD'].includes(req.method) ||
    response.status !== 200 ||
    !isBuildAsset(new URL(req.url).pathname) ||
    response.headers.has('set-cookie') ||
    /text\/html/i.test(response.headers.get('content-type') ?? '')
  )
    return response;
  const result = new Response(response.body, response);
  result.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  return result;
}
