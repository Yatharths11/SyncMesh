import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, NetworkError } from '../api/http';

export interface Resource<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
  setData: (update: (prev: T | null) => T | null) => void;
}

/** Loads screen-local server data (members, sessions, versions) with honest errors. */
export function useResource<T>(load: () => Promise<T>, deps: unknown[]): Resource<T> {
  const [data, setDataState] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const mounted = useRef(true);
  useEffect(() => () => void (mounted.current = false), []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const value = await run();
      if (!mounted.current) return;
      setDataState(value);
      setError(null);
    } catch (err) {
      if (mounted.current) setError(describeError(err));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [run]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const setData = useCallback((update: (prev: T | null) => T | null) => setDataState(update), []);
  return { data, error, loading, reload, setData };
}

export function describeError(err: unknown): string {
  if (err instanceof NetworkError) return "You're offline. This needs a connection.";
  if (err instanceof ApiError) return err.message;
  return 'Something went wrong. Please try again.';
}
