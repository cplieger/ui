/** A frame as `@cplieger/sse/feed` delivers it: its cursor is the hub
 *  epoch and the offset `Last-Event-ID` names as `<epoch>:<offset>`. */
export interface FeedFrame {
  readonly type: string;
  readonly data: string;
  readonly id: { readonly epoch: string; readonly offset: string } | null;
}

/** The part of a `@cplieger/sse/feed` Feed that recordFeed reads. */
export interface DeliveringFeed {
  onDelivered(listener: (frame: FeedFrame) => void, signal?: AbortSignal): unknown;
}

/** A frame a tab's feed delivered, its cursor as `Last-Event-ID` spells it,
 *  with its delivery time in Unix milliseconds. */
export interface TabFrame {
  readonly type: string;
  readonly data: string;
  readonly id: string | null;
  readonly at: number;
}

/** The window property a tab page's records live on, which the harness reads
 *  from the opener. */
export const RECORDS = "__cpTabFrames";

/** Records each frame the page's feed delivers, for its tab's `frames()`.
 *  Call it in the tab's page with the Feed that `createFeed` returned, in
 *  the same task, so no delivery goes unrecorded. */
export function recordFeed(feed: DeliveringFeed): void {
  const host = window as unknown as Record<string, TabFrame[] | undefined>;
  const frames = (host[RECORDS] ??= []);
  feed.onDelivered((frame) => {
    frames.push({
      type: frame.type,
      data: frame.data,
      id: frame.id === null ? null : `${frame.id.epoch}:${frame.id.offset}`,
      at: performance.timeOrigin + performance.now(),
    });
  });
}
