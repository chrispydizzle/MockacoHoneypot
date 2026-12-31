import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useCommittedAsync } from "../hooks/useAsyncResource";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("useCommittedAsync state ownership", () => {
  it("ignores stale out-of-order completions after a newer request starts", async () => {
    const first = deferred<string>();
    const second = deferred<string>();

    const { result } = renderHook(() =>
      useCommittedAsync<string, string>((key) => (key === "first" ? first.promise : second.promise))
    );

    let p1!: Promise<boolean>;
    let p2!: Promise<boolean>;
    act(() => {
      p1 = result.current.run("first");
      p2 = result.current.run("second");
    });

    await act(async () => {
      second.resolve("DATA-SECOND");
      await p2;
    });
    expect(result.current.state.data).toBe("DATA-SECOND");
    expect(result.current.state.provenance).toBe("second");

    // Now the stale first request resolves late — it must NOT clobber state!
    await act(async () => {
      first.resolve("DATA-FIRST-STALE");
      await p1;
    });
    expect(result.current.state.data).toBe("DATA-SECOND");
    expect(result.current.state.provenance).toBe("second");
  });

  it("preserves the last committed data and provenance when a newer request fails", async () => {
    const { result } = renderHook(() =>
      useCommittedAsync<string, { from: string }>(async (win) => {
        if (win.from === "2026-12-01") return "DEC-SNAPSHOT";
        throw new Error("Invalid range");
      })
    );

    await act(async () => {
      await result.current.run({ from: "2026-12-01" });
    });
    expect(result.current.state.data).toBe("DEC-SNAPSHOT");
    expect(result.current.state.provenance).toEqual({ from: "2026-12-01" });

    await act(async () => {
      await result.current.run({ from: "bad-window" });
    });
    expect(result.current.state.error).toBe("Invalid range");
    expect(result.current.state.data).toBe("DEC-SNAPSHOT");
    expect(result.current.state.provenance).toEqual({ from: "2026-12-01" });
  });
});
