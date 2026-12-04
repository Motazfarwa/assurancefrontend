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

// Double authentication: each account verified once by the email code keeps its own device token on this browser.
test('each account keeps its device token on the browser', () => {
  let session;
  jest.isolateModules(() => { session = require('./session'); });
  session.saveDeviceToken('Sami', 'device-sami');
  session.saveDeviceToken('LEILA', 'device-leila');
  expect(session.getDeviceToken('SAMI')).toBe('device-sami');
  expect(session.getDeviceToken('leila')).toBe('device-leila');
  expect(session.getDeviceToken('other')).toBeNull();
});

// Every account is signed out at 18:00 Tunisian time (UTC+1): a session opened before the last 18:00 has ended.
test('the sessions end at 18:00 in Tunis', () => {
  let session;
  jest.isolateModules(() => { session = require('./session'); });
  const tunis = (day, hour, minute) => Date.UTC(2026, 11, day, hour - 1, minute); // Tunis = UTC+1
  expect(session.lastDailyLogout(tunis(4, 17, 59))).toBe(tunis(3, 18, 0));
  expect(session.lastDailyLogout(tunis(4, 18, 0))).toBe(tunis(4, 18, 0));
  expect(session.nextDailyLogout(tunis(4, 9, 30))).toBe(tunis(4, 18, 0));
  expect(session.nextDailyLogout(tunis(4, 19, 0))).toBe(tunis(5, 18, 0));
  const token = (iat) => `x.${btoa(JSON.stringify({ iat: iat / 1000 }))}.y`;
  expect(session.endedAtDailyLogout(token(tunis(4, 17, 50)), tunis(4, 17, 59))).toBe(false);
  expect(session.endedAtDailyLogout(token(tunis(4, 17, 50)), tunis(4, 18, 1))).toBe(true);
  expect(session.endedAtDailyLogout(token(tunis(4, 18, 5)), tunis(4, 23, 0))).toBe(false);
});
