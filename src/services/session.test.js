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
