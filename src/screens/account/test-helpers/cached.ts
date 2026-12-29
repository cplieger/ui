/** Leaves the page for another and comes back to it, as Back does from a page
 *  the browser kept in its back/forward cache. */
export function leaveAndReturn(): void {
  dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
}
