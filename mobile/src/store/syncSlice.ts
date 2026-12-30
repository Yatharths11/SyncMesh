import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { DocumentSyncState } from '../sync/DocumentSync';
import type { PendingIndex } from '../sync/LocalDocumentStore';
import type { ConnectionState } from '../sync/transport';
import { signedOut } from './authSlice';
import type { RootState } from './index';

export interface SyncState {
  connection: ConnectionState;
  /** What the OS says about the network (NetInfo). */
  networkAvailable: boolean;
  /** Live state of documents that are open (editor or background drain). */
  documents: Record<string, DocumentSyncState>;
  /** Unsent edit counts for every document, open or not (from disk at launch). */
  pending: PendingIndex;
}

const initialState: SyncState = {
  connection: 'offline',
  networkAvailable: true,
  documents: {},
  pending: {},
};

const syncSlice = createSlice({
  name: 'sync',
  initialState,
  reducers: {
    connectionChanged(state, action: PayloadAction<ConnectionState>) {
      state.connection = action.payload;
    },
    networkChanged(state, action: PayloadAction<boolean>) {
      state.networkAvailable = action.payload;
    },
    documentStateChanged(state, action: PayloadAction<DocumentSyncState>) {
      const s = action.payload;
      state.documents[s.documentId] = s;
      if (s.pendingEdits > 0) state.pending[s.documentId] = s.pendingEdits;
      else delete state.pending[s.documentId];
    },
    pendingIndexLoaded(state, action: PayloadAction<PendingIndex>) {
      state.pending = { ...action.payload, ...state.pending };
    },
  },
  extraReducers: builder => {
    builder.addCase(signedOut, state => ({ ...initialState, networkAvailable: state.networkAvailable }));
  },
});

export const { connectionChanged, networkChanged, documentStateChanged, pendingIndexLoaded } =
  syncSlice.actions;
export default syncSlice.reducer;

export const selectDocumentSync = (state: RootState, id: string): DocumentSyncState | undefined =>
  state.sync.documents[id];

export const selectPendingEdits = (state: RootState, id: string): number => state.sync.pending[id] ?? 0;

export const selectTotalPending = (state: RootState): number =>
  Object.values(state.sync.pending).reduce((a, b) => a + b, 0);
