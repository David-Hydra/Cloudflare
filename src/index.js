const BACKEND_HOST = 'hydra.vkwyk.co.za';

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const targetUrl = `https://${BACKEND_HOST}${url.pathname}${url.search}`;

    const headers = new Headers(request.headers);
    headers.set('Host', BACKEND_HOST);
    headers.delete('cf-connecting-ip');
    headers.delete('cf-ray');
    headers.delete('cf-visitor');
    headers.delete('x-forwarded-host');
    headers.delete('x-forwarded-proto');
    headers.delete('x-real-ip');

    const init = {
      method: request.method,
      headers,
      redirect: 'manual',
    };

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      init.body = request.body;
      init.duplex = 'half';
    }

    try {
      const backendRes = await fetch(targetUrl, init);

      const resHeaders = new Headers(backendRes.headers);
      resHeaders.delete('content-encoding');
      resHeaders.delete('content-length');
      resHeaders.delete('transfer-encoding');
      resHeaders.delete('connection');

      return new Response(backendRes.body, {
        status: backendRes.status,
        statusText: backendRes.statusText,
        headers: resHeaders,
      });
    } catch (err) {
      console.error('Backend request error:', err);
      return new Response('Bad Gateway', { status: 502 });
    }
  },
};
