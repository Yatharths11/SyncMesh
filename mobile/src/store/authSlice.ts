import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { ApiError, NetworkError } from '../api/http';
import type { AuthResult, User } from '../api/types';
import type { SignOutReason } from '../auth/AuthSession';
import { deviceInfo } from '../auth/deviceInfo';
import type { DeepLink } from '../navigation/deepLinks';
import type { AppServices } from '../services';
import { clearStore, readJson, writeJson } from '../storage/kv';
import { createAppThunk } from './thunk';

export type AuthStatus = 'restoring' | 'signedOut' | 'signedIn';

export interface AuthState {
  status: AuthStatus;
  user: User | null;
  sessionId: string | null;
  /** Why the last session ended, for a one-time explanation on the sign-in screen. */
  signOutReason: SignOutReason | null;
  /** A share link opened while signed out; followed right after sign-in. */
  pendingDeepLink: DeepLink | null;
}

const initialState: AuthState = {
  status: 'restoring',
  user: null,
  sessionId: null,
  signOutReason: null,
  pendingDeepLink: null,
};

const PROFILE_KEY = 'auth:profile';
interface CachedProfile {
  user: User;
  sessionId: string;
}

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    signedIn(state, action: PayloadAction<CachedProfile>) {
      state.status = 'signedIn';
      state.user = action.payload.user;
      state.sessionId = action.payload.sessionId;
      state.signOutReason = null;
    },
    signedOut(state, action: PayloadAction<SignOutReason | null>) {
      // A deferred deep link survives: it's why the user is signing in.
      state.status = 'signedOut';
      state.user = null;
      state.sessionId = null;
      state.signOutReason = action.payload;
    },
    userUpdated(state, action: PayloadAction<User>) {
      state.user = action.payload;
    },
    signOutReasonSeen(state) {
      state.signOutReason = null;
    },
    deepLinkDeferred(state, action: PayloadAction<DeepLink>) {
      state.pendingDeepLink = action.payload;
    },
    deepLinkConsumed(state) {
      state.pendingDeepLink = null;
    },
  },
});

export const { signedIn, signedOut, userUpdated, signOutReasonSeen, deepLinkDeferred, deepLinkConsumed } =
  authSlice.actions;
export default authSlice.reducer;

/**
 * Launch. Offline-first: a stored refresh token plus the cached profile is
 * enough to open the app with no network. The tokens are checked in the
 * background, and only a definite "session over" from the server signs out.
 */
export const restoreSession = createAppThunk('auth/restore', async (_, { dispatch, extra }) => {
  const hasToken = await extra.auth.restore();
  const profile = hasToken ? await readJson<CachedProfile>(extra.storage, PROFILE_KEY) : null;
  if (!hasToken || !profile) {
    if (hasToken) await extra.auth.signOut(); // token without profile: start clean
    dispatch(signedOut(null));
    return;
  }
  dispatch(signedIn(profile));
  void dispatch(refreshProfile());
});

export const refreshProfile = createAppThunk('auth/refreshProfile', async (_, { dispatch, getState, extra }) => {
  try {
    const user = await extra.api.me();
    dispatch(userUpdated(user));
    const sessionId = getState().auth.sessionId;
    if (sessionId) await writeJson(extra.storage, PROFILE_KEY, { user, sessionId });
  } catch {
    // Offline or signed out meanwhile: the cached profile stays.
  }
});

async function completeSignIn(result: AuthResult, extra: AppServices) {
  await extra.auth.establish(result);
  const profile: CachedProfile = { user: result.user, sessionId: result.sessionId };
  await writeJson(extra.storage, PROFILE_KEY, profile);
  return profile;
}

export const login = createAppThunk(
  'auth/login',
  async (input: { email: string; password: string }, { dispatch, extra, rejectWithValue }) => {
    try {
      const result = await extra.api.login({ ...input, ...deviceInfo() });
      dispatch(signedIn(await completeSignIn(result, extra)));
    } catch (err) {
      console.log("logging the error", err);
      return rejectWithValue(describeAuthError(err, 'Wrong email or password.'));
    }
  },
);

export const register = createAppThunk(
  'auth/register',
  async (
    input: { email: string; password: string; displayName: string },
    { dispatch, extra, rejectWithValue },
  ) => {
    try {
      const result = await extra.api.register({ ...input, ...deviceInfo() });
      dispatch(signedIn(await completeSignIn(result, extra)));
    } catch (err) {
      return rejectWithValue(describeAuthError(err));
    }
  },
);

/** User-initiated sign out. Local data goes too: it belongs to the account. */
export const signOut = createAppThunk('auth/signOut', async (_, { dispatch, extra }) => {
  extra.sync.stop();
  await extra.documents.closeAll();
  await extra.auth.signOut();
  await clearStore(extra.storage);
  dispatch(signedOut('user'));
});

/** The session ended elsewhere (revoked from another device, or expired). */
export const sessionEnded = createAppThunk(
  'auth/sessionEnded',
  async (reason: SignOutReason, { dispatch, getState, extra }) => {
    if (getState().auth.status !== 'signedIn') return;
    extra.sync.stop();
    await extra.documents.closeAll();
    await clearStore(extra.storage);
    dispatch(signedOut(reason));
  },
);

function describeAuthError(err: unknown, unauthorized?: string): string {
  if (err instanceof NetworkError) return "Can't reach SyncMesh. Check your connection and try again.";
  if (err instanceof ApiError) {
    if (err.status === 401 && unauthorized) return unauthorized;
    if (err.status === 409) return 'An account with that email already exists.';
    return err.message;
  }
  return 'Something went wrong. Please try again.';
}
