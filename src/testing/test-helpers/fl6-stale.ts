/** Steps each Last-Event-ID `scope`'s fetch sends one offset back while `when` holds. */
export function staleCursors(scope: { fetch: typeof fetch }, when: () => boolean): void {
  const real = scope.fetch;
  scope.fetch = (input, init) => {
    const headers = new Headers(init?.headers);
    const id = headers.get("last-event-id");
    if (id !== null && when()) {
      const at = id.lastIndexOf(":");
      headers.set("last-event-id", id.slice(0, at + 1) + String(Number(id.slice(at + 1)) - 1));
    }
    return real(input, { ...init, headers });
  };
}
