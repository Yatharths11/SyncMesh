import { useEffect, useState } from 'react';
import { useServices } from '../app/ServicesContext';
import type { DocumentSync } from '../sync/DocumentSync';

/**
 * Holds a DocumentSync for as long as the screen is mounted. The manager
 * reference-counts, so the share sheet or a background drain can hold the
 * same document at the same time.
 */
export function useDocumentSession(documentId: string): DocumentSync | null {
  const { documents } = useServices();
  const [sync, setSync] = useState<DocumentSync | null>(null);

  useEffect(() => {
    let active = true;
    void documents.acquire(documentId).then(s => {
      if (active) setSync(s);
    });
    return () => {
      active = false;
      setSync(null);
      documents.release(documentId);
    };
  }, [documents, documentId]);

  return sync;
}
