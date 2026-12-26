import { connect } from 'cloudflare:sockets';

export default {
    async fetch(request, env, ctx) {
        const uuidRaw = env.UUID || '';
        const uuids = uuidRaw.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
        const domain = env.DOMAIN || request.headers.get('Host');

        if (uuids.length === 0) {
            return new Response("Error: UUID not configured.", { status: 500 });
        }

        if (request.headers.get("Upgrade") === "websocket") {
            return await wsHandler(request, env);
        }

        const url = new URL(request.url);
        const pathUuid = url.pathname.replace(/^\//, '').toLowerCase();

        if (uuids.includes(pathUuid)) {
            const p = "/vless?ed=2560";
            const links = uuids.map(uuid =>
                `vless://${uuid}@${domain}:443?encryption=none&security=tls&sni=${domain}&fp=randomized&type=ws&host=${domain}&path=${encodeURIComponent(p)}#CF-${uuid.slice(0, 8)}`
            ).join('\n');

            const ua = (request.headers.get('User-Agent') || '').toLowerCase();
            if (ua.includes('mozilla')) {
                return new Response(`<html><body><pre>${links}</pre></body></html>`, {
                    headers: { 'content-type': 'text/html;charset=utf-8' }
                });
            }
            return new Response(btoa(links), { headers: { 'content-type': 'text/plain;charset=utf-8' } });
        }

        return new Response("GOLAN400", { headers: { 'content-type': 'text/plain' } });
    }
};

async function wsHandler(request, env) {
    const vpsHost = env.VPS_HOST;
    const vpsPort = parseInt(env.VPS_PORT || '443', 10);

    if (!vpsHost) {
        return new Response("Error: VPS_HOST not configured.", { status: 500 });
    }

    const [client, ws] = Object.values(new WebSocketPair());
    ws.accept();
    ws.binaryType = 'arraybuffer';

    let remoteSocket = null;

    new ReadableStream({
        start(ctrl) {
            ws.addEventListener('message', e => ctrl.enqueue(e.data));
            ws.addEventListener('close', () => {
                safeClose(ws);
                try { ctrl.close(); } catch (e) {}
                if (remoteSocket) { try { remoteSocket.close(); } catch (e) {} }
            });
            ws.addEventListener('error', e => ctrl.error(e));

            const early = b64(request.headers.get('sec-websocket-protocol') || '');
            if (early) ctrl.enqueue(early);
        }
    }).pipeTo(new WritableStream({
        async write(chunk) {
            const data = toU8(chunk);

            if (!remoteSocket) {
                remoteSocket = connect({ hostname: vpsHost, port: vpsPort });

                remoteSocket.readable.pipeTo(new WritableStream({
                    write(c) { if (ws.readyState === 1) ws.send(c); }
                })).catch(() => safeClose(ws));

                remoteSocket.closed.catch(() => {}).finally(() => safeClose(ws));
            }

            const w = remoteSocket.writable.getWriter();
            await w.write(data);
            w.releaseLock();
        }
    })).catch(() => safeClose(ws));

    return new Response(null, { status: 101, webSocket: client });
}

function b64(s) {
    if (!s) return null;
    try {
        let t = s.replace(/-/g, '+').replace(/_/g, '/');
        while (t.length % 4) t += '=';
        return Uint8Array.from(atob(t), c => c.charCodeAt(0));
    } catch (e) { return null; }
}

function toU8(d) {
    if (d instanceof Uint8Array) return d;
    if (d instanceof ArrayBuffer) return new Uint8Array(d);
    if (ArrayBuffer.isView(d)) return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
    return new Uint8Array(d);
}

function safeClose(ws) {
    try { if (ws.readyState === 1 || ws.readyState === 2) ws.close(); } catch (e) {}
}
