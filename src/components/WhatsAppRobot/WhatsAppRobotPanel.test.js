import { render, screen } from '@testing-library/react';
import WhatsAppRobotPanel from './WhatsAppRobotPanel';
import { getRobotStatus } from '../../services/whatsappRobotApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 'token' }) }));
jest.mock('../../services/whatsappRobotApi', () => ({
  getRobotStatus: jest.fn(), connectRobot: jest.fn(), newRobotQr: jest.fn(), robotPairCode: jest.fn(), disconnectRobot: jest.fn(),
}));

test('a linked number is shown as connected', async () => {
  getRobotStatus.mockResolvedValue({ statut: 'connecte', numero: '21622111222' });
  render(<WhatsAppRobotPanel />);
  expect(await screen.findByText('+21622111222')).toBeInTheDocument();
  expect(screen.getByText('Connecté')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Déconnecter ce numéro' })).toBeInTheDocument();
});

test('while linking, the QR code to scan is shown', async () => {
  getRobotStatus.mockResolvedValue({ statut: 'qr', qr_image: 'data:image/svg+xml,abc', qr_expire: false });
  render(<WhatsAppRobotPanel />);
  expect(await screen.findByAltText('QR code à scanner avec WhatsApp')).toHaveAttribute('src', 'data:image/svg+xml,abc');
  expect(screen.getByRole('button', { name: 'Obtenir un code' })).toBeDisabled();
});

test('each agency has its own number: the panel reads and links the agency given, and says when the number is another', async () => {
  getRobotStatus.mockResolvedValue({ statut: 'connecte', numero: '21693893000', numero_agence: '21626746572' });
  render(<WhatsAppRobotPanel agence="hammamet" nom="Hammamet" />);
  expect(await screen.findByRole('heading', { name: 'WhatsApp de l’agence de Hammamet' })).toBeInTheDocument();
  expect(getRobotStatus).toHaveBeenLastCalledWith('token', 'hammamet');
  expect(await screen.findByRole('alert')).toHaveTextContent('Ce n’est pas le numéro de l’agence de Hammamet (+21626746572)');
});

test('« Connecter » shows the QR code to scan, also while a start hangs on « Démarrage »', async () => {
  const { connectRobot } = jest.requireMock('../../services/whatsappRobotApi');
  getRobotStatus.mockResolvedValue({ statut: 'demarrage' });
  connectRobot.mockResolvedValue({ statut: 'qr', qr_image: 'data:image/svg+xml,new', qr_expire: false });
  render(<WhatsAppRobotPanel agence="hammamet" nom="Hammamet" />);
  const button = await screen.findByRole('button', { name: 'Connecter un numéro WhatsApp' });
  button.click();
  expect(await screen.findByAltText('QR code à scanner avec WhatsApp')).toHaveAttribute('src', 'data:image/svg+xml,new');
  expect(connectRobot).toHaveBeenCalledWith('token', 'hammamet');
});

test('an expired QR code goes back to « Connecter un numéro WhatsApp », which shows a new QR code', async () => {
  const { connectRobot } = jest.requireMock('../../services/whatsappRobotApi');
  getRobotStatus.mockResolvedValue({ statut: 'qr', qr_image: 'data:image/svg+xml,old', qr_expire: true });
  connectRobot.mockResolvedValue({ statut: 'qr', qr_image: 'data:image/svg+xml,fresh', qr_expire: false });
  render(<WhatsAppRobotPanel agence="hammamet" nom="Hammamet" />);
  expect(await screen.findByText('Non connecté')).toBeInTheDocument();
  expect(screen.getByText(/Le QR code a expiré sans être scanné/)).toBeInTheDocument();
  expect(screen.queryByAltText('QR code à scanner avec WhatsApp')).not.toBeInTheDocument();
  screen.getByRole('button', { name: 'Connecter un numéro WhatsApp' }).click();
  expect(await screen.findByAltText('QR code à scanner avec WhatsApp')).toHaveAttribute('src', 'data:image/svg+xml,fresh');
});
