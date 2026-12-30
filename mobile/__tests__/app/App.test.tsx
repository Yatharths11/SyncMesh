import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import App from '../../src/App';

/**
 * Smoke test of the real component tree (navigation, store, theme, screens)
 * with only the network faked: sign up, land on an empty document list,
 * create a document offline-first.
 */
const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'ada@example.com',
  displayName: 'Ada Lovelace',
  avatarColor: '#7A5195',
  createdAt: new Date().toISOString(),
};

function respond(status: number, body: unknown) {
  return Promise.resolve({ status, ok: status < 400, statusText: '', text: async () => JSON.stringify(body) });
}

beforeEach(() => {
  (globalThis as any).fetch = jest.fn((url: string, init: { method: string }) => {
    if (url.endsWith('/auth/register')) {
      return respond(201, {
        user,
        sessionId: '22222222-2222-4222-8222-222222222222',
        tokens: { accessToken: 'a', accessTokenExpiresIn: 900, refreshToken: 'r', refreshTokenExpiresAt: '' },
      });
    }
    if (url.includes('/documents?')) return respond(200, { items: [], nextCursor: null });
    if (url.endsWith('/users/me')) return respond(200, user);
    if (init.method === 'POST' && url.endsWith('/documents')) return respond(201, {});
    return respond(204, undefined);
  });
});

it('signs up and creates a document', async () => {
  await render(<App />);
  await screen.findByText('SyncMesh');

  await fireEvent.press(screen.getByText('Create an account'));
  await fireEvent.changeText(screen.getByLabelText('Name'), 'Ada Lovelace');
  await fireEvent.changeText(screen.getByLabelText('Email'), 'ada@example.com');
  await fireEvent.changeText(screen.getByLabelText('Password'), 'analytical1843');
  await fireEvent.press(screen.getByText('Create account'));

  await screen.findByText('A blank page');
  expect(screen.getByText('Documents')).toBeTruthy();

  await fireEvent.press(screen.getByLabelText('New document'));
  await waitFor(() => expect(screen.getByLabelText('Title')).toBeTruthy());
});
