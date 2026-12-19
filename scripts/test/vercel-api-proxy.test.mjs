import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../../api/app-api.js';

const TEST_HOST = 'nic-ksd-git-arena-47f9562d-nicksd-ragnarok-8fd3.vercel.app';

function makeRequest({ method = 'POST', origin = `https://${TEST_HOST}`, authorization = 'Bearer test-user-token', body = { action: 'getCurrentUserRole', payload: {} } } = {}) {
  return { method, headers: { host: TEST_HOST, origin, authorization }, body };
}

function makeResponse() {
  const headers = {};
  return {
    headers,
    statusCode: 200,
    body: '',
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    end(value = '') { this.body = String(value); this.finished = true; }
  };
}

async function withEnv(values, task) {
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  try { await task(); }
  finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('Vercel app-api proxy forwards only the user bearer and public key to the fixed Supabase function', async () => {
  await withEnv({
    VITE_SUPABASE_URL: 'https://dvzgzmejudpxqvlpmvpn.supabase.co',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key'
  }, async () => {
    const previousFetch = globalThis.fetch;
    let requestUrl;
    let requestOptions;
    globalThis.fetch = async (url, options) => {
      requestUrl = String(url);
      requestOptions = options;
      return new Response('{"data":{"role":"owner"}}', {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' }
      });
    };
    try {
      const response = makeResponse();
      await handler(makeRequest(), response);
      assert.equal(requestUrl, 'https://dvzgzmejudpxqvlpmvpn.supabase.co/functions/v1/app-api');
      assert.equal(requestOptions.method, 'POST');
      assert.equal(requestOptions.headers.authorization, 'Bearer test-user-token');
      assert.equal(requestOptions.headers.apikey, 'sb_publishable_test_key');
      assert.deepEqual(JSON.parse(requestOptions.body), { action: 'getCurrentUserRole', payload: {} });
      assert.equal(response.statusCode, 200);
      assert.deepEqual(JSON.parse(response.body), { data: { role: 'owner' } });
      assert.equal(response.headers['cache-control'], 'no-store');
    } finally {
      globalThis.fetch = previousFetch;
    }
  });
});

test('Vercel app-api proxy rejects cross-origin requests and missing sessions before upstream access', async () => {
  const previousFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => { fetchCalls += 1; throw new Error('upstream must not be contacted'); };
  try {
    const crossOrigin = makeResponse();
    await handler(makeRequest({ origin: 'https://attacker.example' }), crossOrigin);
    assert.equal(crossOrigin.statusCode, 403);

    const noSession = makeResponse();
    await handler(makeRequest({ authorization: '' }), noSession);
    assert.equal(noSession.statusCode, 401);
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('Vercel app-api proxy returns a safe 502 when its Supabase upstream is unreachable', async () => {
  await withEnv({
    VITE_SUPABASE_URL: 'https://dvzgzmejudpxqvlpmvpn.supabase.co',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key'
  }, async () => {
    const previousFetch = globalThis.fetch;
    const previousConsoleError = console.error;
    globalThis.fetch = async () => { throw new TypeError('private transport detail'); };
    console.error = () => {};
    try {
      const response = makeResponse();
      await handler(makeRequest(), response);
      assert.equal(response.statusCode, 502);
      assert.equal(JSON.parse(response.body).error.code, 'supabase/proxy-upstream-unavailable');
      assert.doesNotMatch(response.body, /private transport detail|test-user-token/);
    } finally {
      globalThis.fetch = previousFetch;
      console.error = previousConsoleError;
    }
  });
});
