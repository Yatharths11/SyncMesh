import { createEntityAdapter, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { ApiError, NetworkError } from '../api/http';
import type { DocumentPage, DocumentSummary } from '../api/types';
import { readJson, writeJson } from '../storage/kv';
import { uuidv4 } from '../utils/uuid';
import { signedOut } from './authSlice';
import { createAppThunk } from './thunk';
import type { RootState } from './index';

/** A list row. `localOnly` means created on this device and not on the server yet. */
export interface DocumentItem extends DocumentSummary {
  localOnly?: boolean;
}

export type ListKind = 'updated' | 'recent';

interface ListState {
  ids: string[];
  nextCursor: string | null;
  status: 'idle' | 'loading' | 'loadingMore' | 'ready' | 'error';
  /** Set when the last fetch failed; the cached ids stay visible. */
  error: string | null;
  fetchedAt: number | null;
}

interface SearchState {
  query: string;
  ids: string[];
  status: 'idle' | 'loading' | 'ready';
  /** Offline searches only see documents cached on this device. */
  source: 'server' | 'device';
}

const adapter = createEntityAdapter<DocumentItem>();
const emptyList = (): ListState => ({
  ids: [],
  nextCursor: null,
  status: 'idle',
  error: null,
  fetchedAt: null,
});

const initialState = adapter.getInitialState({
  lists: { updated: emptyList(), recent: emptyList() } as Record<ListKind, ListState>,
  search: { query: '', ids: [], status: 'idle', source: 'server' } as SearchState,
});

export type DocumentsState = typeof initialState;

const documentsSlice = createSlice({
  name: 'documents',
  initialState,
  reducers: {
    hydrated(state, action: PayloadAction<DocumentCache>) {
      adapter.upsertMany(state, action.payload.items);
      state.lists.updated.ids = action.payload.updatedIds;
      state.lists.recent.ids = action.payload.recentIds;
    },
    /** The editor saw the title or body change (local or remote). */
    contentChanged(state, action: PayloadAction<{ id: string; title: string; preview: string }>) {
      const doc = state.entities[action.payload.id];
      if (!doc) return;
      if (doc.title === action.payload.title && doc.preview === action.payload.preview) return;
      doc.title = action.payload.title;
      doc.preview = action.payload.preview;
      doc.updatedAt = new Date().toISOString();
      moveToFront(state.lists.updated.ids, doc.id);
    },
    opened(state, action: PayloadAction<string>) {
      const doc = state.entities[action.payload];
      if (doc) doc.lastOpenedAt = new Date().toISOString();
      moveToFront(state.lists.recent.ids, action.payload);
    },
    removed(state, action: PayloadAction<string>) {
      removeEverywhere(state, action.payload);
    },
    registered(state, action: PayloadAction<string>) {
      const doc = state.entities[action.payload];
      if (doc) delete doc.localOnly;
    },
    roleChanged(state, action: PayloadAction<{ id: string; role: DocumentItem['role'] }>) {
      const doc = state.entities[action.payload.id];
      if (doc) doc.role = action.payload.role;
    },
    searchCleared(state) {
      state.search = { query: '', ids: [], status: 'idle', source: 'server' };
    },
  },
  extraReducers: builder => {
    builder
      .addCase(signedOut, () => initialState)
      .addCase(fetchDocuments.pending, (state, action) => {
        const list = state.lists[action.meta.arg.list];
        list.status = action.meta.arg.more ? 'loadingMore' : 'loading';
      })
      .addCase(fetchDocuments.fulfilled, (state, action) => {
        const { list: kind, more } = action.meta.arg;
        const list = state.lists[kind];
        adapter.upsertMany(state, action.payload.items);
        const fetched = action.payload.items.map(d => d.id);
        if (more) {
          list.ids = [...list.ids, ...fetched.filter(id => !list.ids.includes(id))];
        } else {
          // Documents created offline stay on top until the server knows them.
          const localOnly = list.ids.filter(id => state.entities[id]?.localOnly);
          list.ids = [...localOnly, ...fetched.filter(id => !localOnly.includes(id))];
        }
        list.nextCursor = action.payload.nextCursor;
        list.status = 'ready';
        list.error = null;
        list.fetchedAt = Date.now();
      })
      .addCase(fetchDocuments.rejected, (state, action) => {
        const list = state.lists[action.meta.arg.list];
        list.status = 'error';
        list.error = action.payload ?? 'Could not load documents';
      })
      .addCase(searchDocuments.pending, (state, action) => {
        state.search.query = action.meta.arg;
        state.search.status = 'loading';
      })
      .addCase(searchDocuments.fulfilled, (state, action) => {
        if (state.search.query !== action.meta.arg) return; // a newer search won
        adapter.upsertMany(state, action.payload.items);
        state.search.ids = action.payload.items.map(d => d.id);
        state.search.source = action.payload.source;
        state.search.status = 'ready';
      })
      .addCase(createDocument.fulfilled, (state, action) => {
        adapter.addOne(state, action.payload);
        state.lists.updated.ids.unshift(action.payload.id);
        state.lists.recent.ids.unshift(action.payload.id);
      })
      .addCase(deleteDocument.fulfilled, (state, action) => {
        removeEverywhere(state, action.meta.arg);
      });
  },
});

export const { hydrated, contentChanged, opened, removed, registered, roleChanged, searchCleared } =
  documentsSlice.actions;
export default documentsSlice.reducer;

// ----------------------------------------------------------------- thunks

const CACHE_KEY = 'cache:documents';
export interface DocumentCache {
  items: DocumentItem[];
  updatedIds: string[];
  recentIds: string[];
}

/** Shows the last known list instantly at launch, online or not. */
export const hydrateDocuments = createAppThunk('documents/hydrate', async (_, { dispatch, extra }) => {
  const cache = await readJson<DocumentCache>(extra.storage, CACHE_KEY);
  if (cache) dispatch(hydrated(cache));
});

export async function persistDocumentCache(state: RootState, storage: Parameters<typeof writeJson>[0]) {
  const { lists, entities } = state.documents;
  const keep = new Set([...lists.updated.ids.slice(0, 200), ...lists.recent.ids.slice(0, 50)]);
  const cache: DocumentCache = {
    items: [...keep].map(id => entities[id]).filter((d): d is DocumentItem => !!d),
    updatedIds: lists.updated.ids.filter(id => keep.has(id)),
    recentIds: lists.recent.ids.filter(id => keep.has(id)),
  };
  await writeJson(storage, CACHE_KEY, cache);
}

export const fetchDocuments = createAppThunk(
  'documents/fetch',
  async ({ list, more }: { list: ListKind; more?: boolean }, { getState, extra, rejectWithValue }) => {
    const cursor = more ? getState().documents.lists[list].nextCursor ?? undefined : undefined;
    try {
      return await extra.api.listDocuments({ sort: list, cursor, limit: 30 });
    } catch (err) {
      return rejectWithValue(
        err instanceof NetworkError ? "You're offline. Showing documents saved on this device." : errorText(err),
      );
    }
  },
  {
    condition: ({ list, more }, { getState }) => {
      const l = getState().documents.lists[list];
      if (l.status === 'loading' || l.status === 'loadingMore') return false;
      if (more && !l.nextCursor) return false;
      return true;
    },
  },
);

/** Server search when online; falls back to the documents on this device. */
export const searchDocuments = createAppThunk(
  'documents/search',
  async (query: string, { getState, extra }): Promise<{ items: DocumentItem[]; source: 'server' | 'device' }> => {
    try {
      const page: DocumentPage = await extra.api.listDocuments({ q: query, limit: 50 });
      return { items: page.items, source: 'server' };
    } catch {
      const needle = query.trim().toLowerCase();
      const all = Object.values(getState().documents.entities).filter((d): d is DocumentItem => !!d);
      const items = all
        .filter(d => d.title.toLowerCase().includes(needle) || d.preview.toLowerCase().includes(needle))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return { items, source: 'device' };
    }
  },
);

/**
 * New document, instantly and offline: the row and the editor appear before
 * any network call. Registration with the server happens when it can.
 */
export const createDocument = createAppThunk(
  'documents/create',
  async (_, { getState, extra }): Promise<DocumentItem> => {
    const user = getState().auth.user!;
    const id = uuidv4();
    await extra.registrar.add(id, '');
    const now = new Date().toISOString();
    return {
      id,
      title: '',
      preview: '',
      role: 'owner',
      owner: { id: user.id, displayName: user.displayName, avatarColor: user.avatarColor },
      members: [{ id: user.id, displayName: user.displayName, avatarColor: user.avatarColor, role: 'owner' }],
      memberCount: 1,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
      localOnly: true,
    };
  },
);

/** Registers documents created offline, as soon as we're online. */
export const registerPendingDocuments = createAppThunk(
  'documents/registerPending',
  async (_, { dispatch, extra }) => {
    for (const id of await extra.registrar.pendingIds()) {
      try {
        await extra.registrar.ensureRegistered(id);
        dispatch(registered(id));
      } catch (err) {
        if (err instanceof NetworkError) return;
      }
    }
  },
);

/** Deleting needs the server (it affects collaborators), so it isn't queued offline. */
export const deleteDocument = createAppThunk(
  'documents/delete',
  async (id: string, { getState, extra, rejectWithValue }) => {
    const doc = getState().documents.entities[id];
    try {
      if (!doc?.localOnly) await extra.api.deleteDocument(id);
      await extra.documents.discardLocal(id);
    } catch (err) {
      return rejectWithValue(
        err instanceof NetworkError ? 'Connect to the internet to delete this document.' : errorText(err),
      );
    }
  },
);

export const markOpened = createAppThunk('documents/markOpened', async (id: string, { dispatch, getState, extra }) => {
  dispatch(opened(id));
  if (getState().documents.entities[id]?.localOnly) return;
  await extra.api.markOpened(id).catch(() => {}); // best effort; recents are not critical
});

// -------------------------------------------------------------- selectors

const selectors = adapter.getSelectors((s: RootState) => s.documents);
export const selectDocumentById = selectors.selectById;

export function selectList(state: RootState, list: ListKind): DocumentItem[] {
  return state.documents.lists[list].ids
    .map(id => state.documents.entities[id])
    .filter((d): d is DocumentItem => !!d);
}

// ---------------------------------------------------------------- helpers

function moveToFront(ids: string[], id: string): void {
  const i = ids.indexOf(id);
  if (i === 0) return;
  if (i > 0) ids.splice(i, 1);
  ids.unshift(id);
}

function removeEverywhere(state: DocumentsState, id: string): void {
  adapter.removeOne(state, id);
  for (const list of Object.values(state.lists)) list.ids = list.ids.filter(x => x !== id);
  state.search.ids = state.search.ids.filter(x => x !== id);
}

function errorText(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Something went wrong. Please try again.';
}
