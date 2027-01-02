// Worker entry for alta3on-game.elta3on.workers.dev
// Adds one API route (/api/ice) and leaves every other request to the static files.
// /api/ice returns short-lived Cloudflare TURN credentials so players behind
// carrier-grade NAT can still hear each other. The TURN key never leaves the server:
// it lives in the Worker's environment as TURN_KEY_ID and TURN_KEY_API_TOKEN.

const STUN = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' }
];

function json(body, extra) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: Object.assign(
      {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET, POST, OPTIONS'
      },
      extra || {}
    )
  });
}

async function iceServers(env) {
  const keyId = env && env.TURN_KEY_ID;
  const keyToken = env && env.TURN_KEY_API_TOKEN;
  if (!keyId || !keyToken) {
    return { iceServers: STUN, turn: false, reason: 'turn_not_configured' };
  }
  try {
    const res = await fetch(
      'https://rtc.live.cloudflare.com/v1/turn/keys/' + encodeURIComponent(keyId) + '/credentials/generate-ice-servers',
      {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + keyToken,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ ttl: 14400 })
      }
    );
    if (!res.ok) {
      return { iceServers: STUN, turn: false, reason: 'turn_http_' + res.status };
    }
    const data = await res.json();
    const servers = Array.isArray(data && data.iceServers) ? data.iceServers : [];
    if (!servers.length) {
      return { iceServers: STUN, turn: false, reason: 'turn_empty' };
    }
    return { iceServers: servers.concat(STUN), turn: true };
  } catch (e) {
    return { iceServers: STUN, turn: false, reason: 'turn_fetch_failed' };
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/ice') {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-headers': 'content-type',
            'access-control-allow-methods': 'GET, POST, OPTIONS'
          }
        });
      }
      return json(await iceServers(env));
    }

    return env.ASSETS.fetch(request);
  }
};
