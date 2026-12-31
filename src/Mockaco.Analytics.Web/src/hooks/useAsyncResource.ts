import { useCallback, useEffect, useRef, useState } from "react";

export interface CommittedResource<TData, TProvenance> {
  data: TData | null;
  provenance: TProvenance | null;
  loading: boolean;
  error: string | null;
  requestCount: number;
}

/**
 * Separates draft request parameters from committed snapshot provenance.
 * Out-of-order completions, cancellations, or failed refreshes never overwrite
 * the last valid committed data + provenance pair.
 */
export function useCommittedAsync<TData, TProvenance>(
  loader: (provenance: TProvenance, signal: AbortSignal) => Promise<TData>
) {
  const [state, setState] = useState<CommittedResource<TData, TProvenance>>({
    data: null,
    provenance: null,
    loading: false,
    error: null,
    requestCount: 0
  });

  const generationRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const run = useCallback(async (provenance: TProvenance): Promise<boolean> => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const generation = ++generationRef.current;

    setState((prev) => ({
      ...prev,
      loading: true,
      error: null,
      requestCount: prev.requestCount + 1
    }));

    try {
      const data = await loaderRef.current(provenance, controller.signal);
      if (generation !== generationRef.current || controller.signal.aborted) {
        return false;
      }
      setState((prev) => ({
        data,
        provenance,
        loading: false,
        error: null,
        requestCount: prev.requestCount
      }));
      return true;
    } catch (err) {
      if (generation !== generationRef.current || controller.signal.aborted) {
        return false;
      }
      const message = err instanceof Error ? err.message : "Request failed.";
      setState((prev) => ({
        ...prev,
        loading: false,
        error: message
      }));
      return false;
    }
  }, []);

  const cancel = useCallback(() => {
    generationRef.current++;
    controllerRef.current?.abort();
    controllerRef.current = null;
    setState((prev) => ({ ...prev, loading: false }));
  }, []);

  useEffect(() => {
    return () => {
      generationRef.current++;
      controllerRef.current?.abort();
    };
  }, []);

  return { state, run, cancel };
}
