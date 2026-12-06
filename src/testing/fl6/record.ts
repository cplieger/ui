/** A frame a tab's feed delivered, as recordFeed's listener receives it. */
export interface FeedFrame {
  readonly type: string;
  readonly data: string;
  readonly id: string | null;
}

/** A frame a tab's feed delivered, with its delivery time in Unix milliseconds. */
export interface TabFrame extends FeedFrame {
  readonly at: number;
}

/** The window property a tab page's records live on, which the harness reads
 *  from the opener. */
export const RECORDS = "__cpTabFrames";

/** Records each frame the page's feed delivers, for its tab's `frames()`.
 *  `subscribe` registers the listener with the feed's per-frame delivery
 *  hook; the listener copies the frame and never changes it. Call it in the
 *  tab's page before the feed attaches, so no delivery goes unrecorded. */
export function recordFeed(subscribe: (listener: (frame: FeedFrame) => void) => unknown): void {
  const host = window as unknown as Record<string, TabFrame[] | undefined>;
  const frames = (host[RECORDS] ??= []);
  subscribe((frame) => {
    frames.push({
      type: frame.type,
      data: frame.data,
      id: frame.id,
      at: performance.timeOrigin + performance.now(),
    });
  });
}
