import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import { AccountForm } from './Account';
import catalog from '../server/catalog.json';

const originalFetch = global.fetch;
const buyer = { firstName: 'Sinovchi', lastName: '01', role: 'buyer' };
beforeEach(() => {
  jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
  global.fetch = jest.fn(async (url, options) => {
    if (url === '/api/listings') return { ok: true, json: async () => catalog };
    if (url === '/api/auth/session') return { ok: true, json: async () => ({ user: buyer }) };
    const { message } = JSON.parse(options.body);
    return { ok: true, json: async () => ({ id: 1, name: 'Sinovchi 01', message }) };
  });
});
afterEach(() => {
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

test('filters the initial catalog and returns to the chosen category', async () => {
  render(<App />);
  expect(await screen.findAllByRole('article')).toHaveLength(6);
  fireEvent.click(screen.getByRole('button', { name: 'Oyoq kiyim' }));
  expect(screen.getAllByRole('article')).toHaveLength(2);
  expect(screen.getByText('E03')).toBeInTheDocument();
  expect(screen.getByText('E04')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Etik tafsilotlari' }));
  fireEvent.click(screen.getByRole('button', { name: /qaytish/i }));
  expect(screen.getAllByRole('article')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Barchasi' }));
  expect(screen.getAllByRole('article')).toHaveLength(6);
});

test('rejects blanks and confirms the bicycle inquiry with its contents', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Velosiped tafsilotlari' }));
  fireEvent.click(screen.getByRole('button', { name: 'Murojaat yuborish' }));
  expect(screen.getByLabelText('Ism')).toHaveValue('Sinovchi 01');
  const message = screen.getByLabelText('Qisqa xabar');
  const send = screen.getByRole('button', { name: 'Yuborish' });
  fireEvent.change(message, { target: { value: '   ' } });
  fireEvent.click(send);
  expect(screen.getByRole('alert')).toHaveTextContent('Qisqa xabar yozing.');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(global.fetch).not.toHaveBeenCalledWith('/api/inquiries', expect.anything());
  fireEvent.change(message, { target: { value: 'Buyumni ko‘rish mumkinmi?' } });
  fireEvent.click(send);
  const receipt = within(await screen.findByRole('status'));
  expect(receipt.getByText('Velosiped')).toBeInTheDocument();
  expect(receipt.getByText('Sinovchi 01')).toBeInTheDocument();
  expect(receipt.getByText('Buyumni ko‘rish mumkinmi?')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenLastCalledWith('/api/inquiries', expect.objectContaining({ method: 'POST' }));
});

test('closes and reopens the category menu while keeping the active filter', async () => {
  render(<App />);
  await screen.findAllByRole('article');
  fireEvent.click(screen.getByRole('button', { name: 'Oyoq kiyim' }));
  fireEvent.click(screen.getByRole('button', { name: 'Menyuni yopish' }));
  const toggle = screen.getByRole('button', { name: 'Menyuni ochish' });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  expect(screen.getAllByRole('article')).toHaveLength(2);
  fireEvent.click(toggle);
  expect(screen.getByRole('button', { name: 'Oyoq kiyim' })).toHaveAttribute('aria-pressed', 'true');
});

test('matches Uzbek apostrophes and combines search with category filters', async () => {
  render(<App />);
  await screen.findAllByRole('article');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: "  KO'YLAK  " } });
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.getByText('E02')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Anjom' }));
  expect(screen.queryByRole('article')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /KIDCL/ }));
  expect(screen.getAllByRole('article')).toHaveLength(6);
});

test('keeps the inquiry form and displays the API error when saving fails', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Velosiped tafsilotlari' }));
  fireEvent.click(screen.getByRole('button', { name: 'Murojaat yuborish' }));
  global.fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Saqlashda xato.' }) });
  fireEvent.change(screen.getByLabelText('Qisqa xabar'), { target: { value: 'Salom' } });
  fireEvent.click(screen.getByRole('button', { name: 'Yuborish' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Saqlashda xato.');
  expect(screen.getByLabelText('Qisqa xabar')).toHaveValue('Salom');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

test('keeps the catalog public and opens registration from a guest inquiry', async () => {
  global.fetch.mockImplementation(async url => ({
    ok: true,
    json: async () => url === '/api/auth/session' ? { user: null } : catalog,
  }));
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Velosiped tafsilotlari' }));
  fireEvent.click(screen.getByRole('button', { name: 'Murojaat yuborish' }));
  expect(screen.getByRole('heading', { name: 'Ro‘yxatdan o‘tish' })).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Sotib oluvchi' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Sotuvchi' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Telegramdan kod olish' })).toHaveAttribute('href', expect.stringMatching(/^https:\/\/t\.me\//));
  expect(screen.getByRole('button', { name: 'Akkaunt yaratish' })).toBeEnabled();
});

test('signs in with the phone number and Telegram code', async () => {
  const onSignedIn = jest.fn();
  global.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ user: buyer }) });
  render(<AccountForm onBack={jest.fn()} onSignedIn={onSignedIn} />);
  fireEvent.click(within(screen.getByRole('group', { name: 'Akkaunt amali' })).getByRole('button', { name: 'Kirish' }));
  expect(screen.getByRole('link', { name: 'Telegramdan kod olish' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Telefon raqami'), { target: { value: '+998901234567' } });
  fireEvent.change(screen.getByLabelText('Telegram kodi'), { target: { value: '012345' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kirishni tasdiqlash' }));
  await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(buyer));
  expect(global.fetch).toHaveBeenCalledWith('/api/auth/login', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ phone: '+998901234567', code: '012345' }),
  }));
});
