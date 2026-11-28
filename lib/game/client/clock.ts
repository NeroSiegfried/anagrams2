/**
 * Server-clock estimation (AD-9). Rounds carry `startsAt` / `endsAt` in server time; the client renders
 * `remaining = endsAt − serverNow()` where `serverNow() = Date.now() + offset`.
 *
 * - Round-trip samples (HTTP: sent at t0, answered at t1, body carries `serverNow`) bound the offset to
 *   [serverNow − t1, serverNow − t0]. We keep the sample with the smallest RTT (tightest bound) and use its midpoint.
 * - Push samples (SSE snapshot/ping) have an unknown one-way delay d ≥ 0, so they only prove
 *   offset ≥ serverNow − receivedAt. They're used alone until a round trip exists, and otherwise lift the midpoint
 *   when the network is asymmetric.
 */
export class ServerClock {
  private bestRtt = Infinity
  private mid = 0
  private upper = Infinity
  private lower = -Infinity

  /** `localNow` is injectable for tests. */
  constructor(private readonly localNow: () => number = Date.now) {}

  /** A request sent at local `t0` and answered at local `t1` whose body says `serverNow`. */
  sampleRoundTrip(serverNow: number, t0: number, t1: number): void {
    if (!Number.isFinite(serverNow) || !(t1 >= t0)) return
    const rtt = t1 - t0
    if (rtt > this.bestRtt) return
    this.bestRtt = rtt
    this.mid = serverNow - (t0 + t1) / 2
    this.upper = serverNow - t0
    // An older push bound that contradicts a tighter round trip is stale (e.g. the system clock moved): drop it.
    if (this.lower > this.upper) this.lower = -Infinity
  }

  /** A server push received at local `receivedAt` whose body says `serverNow`. */
  samplePush(serverNow: number, receivedAt: number = this.localNow()): void {
    if (!Number.isFinite(serverNow)) return
    const bound = serverNow - receivedAt
    if (bound > this.upper) {
      // Contradicts the round-trip bound: the newer evidence wins, start over from it.
      this.bestRtt = Infinity
      this.upper = Infinity
      this.lower = bound
      return
    }
    if (bound > this.lower) this.lower = bound
  }

  /** Estimated `server time − local time`, in ms (0 before any sample). */
  get offset(): number {
    if (this.bestRtt === Infinity) return Number.isFinite(this.lower) ? this.lower : 0
    return Math.min(Math.max(this.mid, this.lower), this.upper)
  }

  /** Smallest round-trip time seen, in ms (Infinity before any round trip). */
  get rtt(): number {
    return this.bestRtt
  }

  /** Estimated server time now. Stable identity: safe to pass as a prop. */
  readonly now = (): number => this.localNow() + this.offset
}
