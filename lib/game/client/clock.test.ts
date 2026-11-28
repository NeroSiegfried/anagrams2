import { describe, expect, it } from 'vitest'
import { ServerClock } from './clock'

describe('ServerClock', () => {
  it('reports no offset before any sample', () => {
    const c = new ServerClock(() => 1000)
    expect(c.offset).toBe(0)
    expect(c.now()).toBe(1000)
    expect(c.rtt).toBe(Infinity)
  })

  it('uses the midpoint of a round trip', () => {
    const c = new ServerClock(() => 0)
    // Server is 5 000 ms ahead; 100 ms symmetric RTT.
    c.sampleRoundTrip(1000 + 50 + 5000, 1000, 1100)
    expect(c.offset).toBe(5000)
    expect(c.rtt).toBe(100)
  })

  it('keeps the minimum-RTT sample', () => {
    const c = new ServerClock(() => 0)
    c.sampleRoundTrip(1050 + 5000, 1000, 1100) // rtt 100, offset 5000
    c.sampleRoundTrip(2400 + 5000, 2000, 2600) // rtt 600: noisier (and asymmetric), ignored
    expect(c.offset).toBe(5000)
    c.sampleRoundTrip(3010 + 4990, 3000, 3020) // rtt 20: better, adopted
    expect(c.offset).toBe(4990)
    expect(c.rtt).toBe(20)
  })

  it('works with a negative offset from pushes alone', () => {
    const c = new ServerClock(() => 0)
    c.samplePush(10_000 - 3000, 10_040) // server 3 s behind, 40 ms delivery delay
    expect(c.offset).toBe(-3040)
    c.samplePush(20_000 - 3000, 20_005) // faster delivery tightens the bound
    expect(c.offset).toBe(-3005)
    c.samplePush(30_000 - 3000, 30_200) // slow delivery never lowers it
    expect(c.offset).toBe(-3005)
  })

  it('lets a push lift a midpoint skewed by an asymmetric round trip', () => {
    const c = new ServerClock(() => 0)
    // True offset 0. The request took 10 ms up and 90 ms down (server stamped 1010): midpoint says -40.
    c.sampleRoundTrip(1010, 1000, 1100)
    expect(c.offset).toBe(-40)
    // A push delivered in 5 ms proves offset >= -5.
    c.samplePush(5000, 5005)
    expect(c.offset).toBe(-5)
  })

  it('never exceeds the round-trip upper bound', () => {
    const c = new ServerClock(() => 0)
    c.sampleRoundTrip(1050, 1000, 1100) // offset in [-50, 50], mid 0
    c.samplePush(2030, 2000) // bound 30 is consistent
    expect(c.offset).toBe(30)
  })

  it('starts over when a push contradicts the round trip (clock changed)', () => {
    const c = new ServerClock(() => 0)
    c.sampleRoundTrip(1050, 1000, 1100) // offset <= 50
    c.samplePush(10_000 + 60_000, 10_000) // the local clock jumped back a minute
    expect(c.offset).toBe(60_000)
    c.sampleRoundTrip(20_050 + 60_000, 20_000, 20_100)
    expect(c.offset).toBe(60_000)
  })

  it('ignores malformed samples', () => {
    const c = new ServerClock(() => 0)
    c.sampleRoundTrip(Number.NaN, 0, 10)
    c.sampleRoundTrip(1000, 10, 0)
    c.samplePush(Number.POSITIVE_INFINITY, 0)
    expect(c.offset).toBe(0)
  })

  it('now() adds the offset to the local clock', () => {
    let t = 1000
    const c = new ServerClock(() => t)
    c.sampleRoundTrip(1050 + 250, 1000, 1100)
    t = 5000
    expect(c.now()).toBe(5250)
  })
})
