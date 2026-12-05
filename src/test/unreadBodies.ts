import { vi } from 'vitest';

/**
 * Watch `fetch` and report every response whose body the code under test
 * never read.
 *
 * zm-api answers its JSON API with `Cache-Control: no-store` (zm-api
 * ce10c31). Chrome does not finish a no-store load until the page reads the
 * body, so a dropped response stays in flight for the life of the page, and
 * anything waiting for the network to go quiet (Playwright's `networkidle`)
 * waits forever. Every response has to be read, even one we only check `ok`
 * on.
 *
 *     const watch = watchUnreadBodies();
 *     await codeUnderTest();
 *     expect(await watch.unread()).toEqual([]);
 *     watch.restore();
 */
export function watchUnreadBodies() {
  const spy = vi.spyOn(globalThis, 'fetch');
  return {
    async unread(): Promise<string[]> {
      const settled = await Promise.allSettled(spy.mock.results.map((r) => r.value as Promise<Response>));
      return settled
        .filter((s): s is PromiseFulfilledResult<Response> => s.status === 'fulfilled')
        .map((s) => s.value)
        .filter((r) => !r.bodyUsed && r.body !== null)
        .map((r) => `${r.status} ${new URL(r.url).pathname}`);
    },
    /** Paths fetched so far, to prove the call under test happened at all. */
    calls: (): string[] =>
      spy.mock.calls.map(([input]) => {
        const url = input instanceof Request ? input.url : String(input);
        return new URL(url, 'http://localhost').pathname;
      }),
    restore: () => spy.mockRestore(),
  };
}
