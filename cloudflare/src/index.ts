interface Env {
  RADAR: { fetch: (request: Request) => Promise<Response> };
}

const RESTING = `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>News Radar</title>
<body style="font:1rem/1.5 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem"><h1>News Radar đang tạm nghỉ</h1><p>Máy chủ đang khởi động lại hoặc mất kết nối. Hãy tải lại trang sau một phút.</p></body></html>`;

/** Hands every request to the radar. The path from here to the server is encrypted by the tunnel. */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    url.protocol = 'http:';
    try {
      return await env.RADAR.fetch(new Request(url, request));
    } catch (error) {
      console.error(error);
      return new Response(RESTING, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '60' } });
    }
  },
};
