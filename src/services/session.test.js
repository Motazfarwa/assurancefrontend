// A window opened before the session was renewed still holds the old token: its requests go with the current one
// (so the window does not need to load again when the token changes).
test('a request to the API made with an old token is sent with the current token', async () => {
  const sent = [];
  window.fetch = jest.fn((input, init) => { sent.push(new Headers(init?.headers).get('Authorization')); return Promise.resolve(new Response('{}', { status: 200 })); });
  let session;
  let api;
  jest.isolateModules(() => {
    session = require('./session');
    api = require('./apiBase').API_BASE_URL;
  });
  session.installAuthFetch();
  session.saveTokens({ accessToken: 'new-token', refreshToken: 'r' }, false);
  await window.fetch(`${api}/api/journaux/feuille`, { headers: { Authorization: 'Bearer old-token' } });
  await window.fetch('https://elsewhere.example/x', { headers: { Authorization: 'Bearer old-token' } });
  expect(sent).toEqual(['Bearer new-token', 'Bearer old-token']);
  session.clearTokens();
});

// Double authentication: a browser verified by the email code stays signed in. With no session (the browser was closed),
// its device token opens a new one; once the administrator reset it, it is forgotten and the login is asked.
test('a trusted browser opens a new session with its device token, until it is reset', async () => {
  const calls = [];
  let accept = true;
  window.fetch = jest.fn((input, init) => {
    calls.push([String(input).replace(/^.*\/api/, '/api'), JSON.parse(init.body)]);
    return Promise.resolve(accept
      ? new Response(JSON.stringify({ access_token: 'a1', refresh_token: 'r1' }), { status: 200 })
      : new Response('{}', { status: 401 }));
  });
  let session;
  jest.isolateModules(() => { session = require('./session'); });
  session.clearTokens();
  expect(await session.refreshSession()).toBeNull(); // not trusted: nothing asked

  session.saveDeviceToken('device-1');
  session.keepSignedIn(true);
  expect(await session.refreshSession()).toBe('a1');
  expect(calls).toEqual([['/api/auth/device-session', { device_token: 'device-1' }]]);
  expect(window.localStorage.getItem(session.ACCESS_KEY)).toBe('a1');

  session.keepSignedIn(false); // « Se déconnecter »: the browser stays trusted, but is not signed in again by itself
  session.clearTokens();
  expect(await session.refreshSession()).toBeNull();
  expect(session.getDeviceToken()).toBe('device-1');

  session.keepSignedIn(true);
  accept = false; // reset by the administrator
  expect(await session.refreshSession()).toBeNull();
  expect(session.getDeviceToken()).toBeNull();
});
