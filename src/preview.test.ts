import { afterEach, describe, expect, it, vi } from 'vitest'

import { afterEach as storybookAfterEach } from '#preview.js'

const originalDocumentFonts = Object.getOwnPropertyDescriptor(document, 'fonts')

afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  if (originalDocumentFonts === undefined) {
    Reflect.deleteProperty(document, 'fonts')
  } else {
    Object.defineProperty(document, 'fonts', originalDocumentFonts)
  }
})

describe('preview afterEach', () => {
  it('waits for fonts and ResizeObserver layout updates before checking overflow', async () => {
    let resolveFonts: () => void = () => {}
    const fontsReady = new Promise<void>((resolve) => {
      resolveFonts = resolve
    })
    Object.defineProperty(document, 'fonts', {
      value: { ready: fontsReady },
      configurable: true,
    })

    const root = document.createElement('div')
    const component = document.createElement('span')
    root.append(component)
    document.body.append(root)

    let scrollWidth = 49
    Object.defineProperty(component, 'scrollWidth', {
      get: () => scrollWidth,
      configurable: true,
    })
    Object.defineProperty(component, 'clientWidth', {
      value: 45,
      configurable: true,
    })
    Object.defineProperty(component, 'clientHeight', {
      value: 20,
      configurable: true,
    })

    let resizeObserverCallback: ResizeObserverCallback | undefined
    class TestResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        resizeObserverCallback = callback
      }

      observe(): void {}

      unobserve(): void {}

      disconnect(): void {}
    }
    vi.stubGlobal('ResizeObserver', TestResizeObserver)
    const resizeObserver = new TestResizeObserver(() => {
      scrollWidth = 45
    })
    resizeObserver.observe(component)

    let frameCount = 0
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frameCount += 1
      callback(frameCount)
      if (frameCount === 1) {
        resizeObserverCallback?.([], resizeObserver)
      }
      return frameCount
    })

    const checkPromise: unknown = Reflect.apply(storybookAfterEach, undefined, [
      { parameters: {}, canvasElement: root },
    ])
    await Promise.resolve()
    await Promise.resolve()
    const framesBeforeFontsReady = frameCount

    resolveFonts()
    await checkPromise

    const checkResult = () => ({
      initialSize: { scrollWidth: 49, clientWidth: 45 },
      framesBeforeFontsReady,
      frameCount,
      result: 'passed',
    })
    expect(checkResult()).toEqual({
      initialSize: { scrollWidth: 49, clientWidth: 45 },
      framesBeforeFontsReady: 0,
      frameCount: 2,
      result: 'passed',
    })
  })
})
