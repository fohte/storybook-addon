import { afterEach, describe, expect, it, vi } from 'vitest'

import { waitForWebFontsAndLayout } from '#checks/wait-for-web-fonts.js'

const fontsDescriptor = Object.getOwnPropertyDescriptor(document, 'fonts')

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  if (fontsDescriptor === undefined) {
    Reflect.deleteProperty(document, 'fonts')
  } else {
    Object.defineProperty(document, 'fonts', fontsDescriptor)
  }
})

describe('waitForWebFontsAndLayout', () => {
  it('waits for fonts and two animation frames', async () => {
    const progress: string[] = []
    let resolveFonts: () => void = () => {}
    const fontsReady = new Promise<void>((resolve) => {
      resolveFonts = resolve
    })
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: fontsReady },
    })

    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback)
      return frames.length
    })

    const waiting = waitForWebFontsAndLayout().then(() => {
      progress.push('settled')
    })
    progress.push('pending')
    progress.push(`before-fonts:${String(frames.length)}`)

    resolveFonts()
    for (let attempt = 0; frames.length === 0 && attempt < 10; attempt += 1) {
      await Promise.resolve()
    }
    progress.push(`font-frame:${String(frames.length)}`)

    const firstFrame = frames.shift()
    if (firstFrame === undefined) throw new Error('first frame was not queued')
    firstFrame(0)
    for (let attempt = 0; frames.length === 0 && attempt < 10; attempt += 1) {
      await Promise.resolve()
    }
    progress.push(`next-frame:${String(frames.length)}`)

    const secondFrame = frames.shift()
    if (secondFrame === undefined)
      throw new Error('second frame was not queued')
    secondFrame(0)
    await waiting

    expect(progress.join('|')).toBe(
      'pending|before-fonts:0|font-frame:1|next-frame:1|settled',
    )
  })

  it('continues to the layout frames when fonts exceed the wait timeout', async () => {
    vi.useFakeTimers()
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: new Promise<void>(() => {}) },
    })

    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback)
      return frames.length
    })

    const progress: string[] = []
    const waiting = waitForWebFontsAndLayout().then(() => {
      progress.push('settled')
    })
    await vi.advanceTimersByTimeAsync(2000)
    await Promise.resolve()
    progress.push(`timeout-frames:${String(frames.length)}`)

    const firstFrame = frames.shift()
    if (firstFrame === undefined) throw new Error('first frame was not queued')
    firstFrame(0)
    await Promise.resolve()
    progress.push(`next-frame:${String(frames.length)}`)

    const secondFrame = frames.shift()
    if (secondFrame === undefined)
      throw new Error('second frame was not queued')
    secondFrame(0)
    await waiting

    expect(progress.join('|')).toEqual('timeout-frames:1|next-frame:1|settled')
  })
})
