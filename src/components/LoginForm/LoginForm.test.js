import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import LoginForm from './LoginForm';
import { useAuth } from '../../auth/AuthContext';
import { listLoginUsers, resendLoginCode } from '../../services/authApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../../services/authApi', () => ({ listLoginUsers: jest.fn(), resendLoginCode: jest.fn() }));

const assign = jest.fn();
beforeAll(() => { Object.defineProperty(window, 'location', { value: { assign }, writable: true }); });

test('the first connection of a browser asks the code sent by email, then opens the workspace', async () => {
  const login = jest.fn().mockResolvedValue({ otp: { challenge: 'c1', email: 'a***b@test.tn', admin: false } });
  const verifyCode = jest.fn().mockResolvedValue({ username: 'SAMI' });
  useAuth.mockReturnValue({ login, verifyCode });
  listLoginUsers.mockResolvedValue(['SAMI']);
  resendLoginCode.mockResolvedValue({ challenge: 'c2', email: 'a***b@test.tn' });
  render(<LoginForm />);

  await screen.findByRole('option', { name: 'SAMI' });
  fireEvent.change(screen.getByLabelText(/Nom d'utilisateur/), { target: { value: 'SAMI' } });
  fireEvent.change(screen.getByPlaceholderText('Saisissez votre mot de passe'), { target: { value: 'secret' } });
  fireEvent.click(screen.getByRole('button', { name: /Se connecter/ }));

  expect(await screen.findByText('a***b@test.tn')).toBeInTheDocument();
  expect(login).toHaveBeenCalledWith({ username: 'SAMI', password: 'secret' });
  expect(assign).not.toHaveBeenCalled();
  const verify = screen.getByRole('button', { name: /Vérifier et se connecter/ });
  expect(verify).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Code de vérification'), { target: { value: '12 34-56' } });
  expect(screen.getByLabelText('Code de vérification')).toHaveValue('123456');
  fireEvent.click(verify);
  await waitFor(() => expect(assign).toHaveBeenCalledWith('/workspace'));
  expect(verifyCode).toHaveBeenCalledWith({ challenge: 'c1', code: '123456', admin: false });
});

test('a wrong code is told and can be typed again', async () => {
  useAuth.mockReturnValue({
    login: jest.fn().mockResolvedValue({ otp: { challenge: 'c1', email: 'x***@test.tn' } }),
    verifyCode: jest.fn().mockRejectedValue(new Error('Code incorrect. 4 essai(s) restant(s).')),
  });
  listLoginUsers.mockResolvedValue(['SAMI']);
  render(<LoginForm />);
  await screen.findByRole('option', { name: 'SAMI' });
  fireEvent.change(screen.getByLabelText(/Nom d'utilisateur/), { target: { value: 'SAMI' } });
  fireEvent.change(screen.getByPlaceholderText('Saisissez votre mot de passe'), { target: { value: 'secret' } });
  fireEvent.click(screen.getByRole('button', { name: /Se connecter/ }));
  fireEvent.change(await screen.findByLabelText('Code de vérification'), { target: { value: '000000' } });
  fireEvent.click(screen.getByRole('button', { name: /Vérifier et se connecter/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Code incorrect. 4 essai(s) restant(s).');
  expect(screen.getByLabelText('Code de vérification')).toHaveValue('');
  expect(screen.getByRole('button', { name: /Renvoyer le code/ })).toBeDisabled();
});
