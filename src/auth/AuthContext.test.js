import { act, render, screen } from '@testing-library/react';
import { AuthProvider, useAuth } from './AuthContext';
import { saveTokens, clearTokens, TOKENS_CHANGED } from '../services/session';
import { currentUserRequest } from '../services/authApi';

jest.mock('../services/authApi', () => ({ currentUserRequest: jest.fn(), loginRequest: jest.fn() }));

function Token() {
  const { accessToken } = useAuth();
  return <output>{accessToken || 'none'}</output>;
}

// The session renewed every 14 minutes must not change the token the modules see: their windows would load again
// (and the server log again an « Impression » of every open état).
test('a renewal of the session keeps the token of the session; signing out clears it', () => {
  currentUserRequest.mockReturnValue(new Promise(() => {}));
  saveTokens({ accessToken: 'first', refreshToken: 'r' }, false);
  render(<AuthProvider><Token /></AuthProvider>);
  expect(screen.getByRole('status')).toHaveTextContent('first');
  act(() => { saveTokens({ accessToken: 'renewed', refreshToken: 'r2' }, false); window.dispatchEvent(new Event(TOKENS_CHANGED)); });
  expect(screen.getByRole('status')).toHaveTextContent('first');
  act(() => { clearTokens(); window.dispatchEvent(new Event(TOKENS_CHANGED)); });
  expect(screen.getByRole('status')).toHaveTextContent('none');
});
