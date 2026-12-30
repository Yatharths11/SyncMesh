import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { readJson, writeJson } from '../storage/kv';
import { createAppThunk } from './thunk';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface SettingsState {
  theme: ThemePreference;
  /** Show collaborators' cursors in the editor. */
  showPresence: boolean;
}

const initialState: SettingsState = { theme: 'system', showPresence: true };
const KEY = 'settings';

const settingsSlice = createSlice({
  name: 'settings',
  initialState,
  reducers: {
    settingsLoaded(_state, action: PayloadAction<SettingsState>) {
      return action.payload;
    },
    themeChanged(state, action: PayloadAction<ThemePreference>) {
      state.theme = action.payload;
    },
    presenceToggled(state, action: PayloadAction<boolean>) {
      state.showPresence = action.payload;
    },
  },
});

export const { settingsLoaded, themeChanged, presenceToggled } = settingsSlice.actions;
export default settingsSlice.reducer;

/** Settings are device preferences: they live outside the account data and survive sign-out. */
export const loadSettings = createAppThunk('settings/load', async (_, { dispatch, extra }) => {
  const saved = await readJson<Partial<SettingsState>>(extra.preferences, KEY);
  if (saved) dispatch(settingsLoaded({ ...initialState, ...saved }));
});

export const saveSettings = createAppThunk('settings/save', async (_, { getState, extra }) => {
  await writeJson(extra.preferences, KEY, getState().settings);
});
