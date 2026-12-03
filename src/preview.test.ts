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
    const clientWidth = 45
    const checkedSizes: { scrollWidth: number; clientWidth: number }[] = []
    Object.defineProperty(component, 'scrollWidth', {
      get: () => scrollWidth,
      configurable: true,
    })
    Object.defineProperty(component, 'clientWidth', {
      get: () => {
        checkedSizes.push({ scrollWidth, clientWidth })
        return clientWidth
      },
      configurable: true,
    })
    Object.defineProperty(component, 'clientHeight', {
      value: 20,
      configurable: true,
    })
    const initialSize = {
      scrollWidth: component.scrollWidth,
      clientWidth: component.clientWidth,
    }
    checkedSizes.length = 0

    let resizeObserverCallback: ResizeObserverCallback | undefined
    class TestResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        resizeObserverCallback = callback
      }

      observe(target: Element): void {
        void target
      }

      unobserve(target: Element): void {
        void target
      }

      disconnect(): void {}
    }
    vi.stubGlobal('ResizeObserver', TestResizeObserver)
    const resizeObserver = new ResizeObserver(() => {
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

    const finalSize = { scrollWidth, clientWidth }
    const checkResult = () => ({
      initialSize,
      finalSize,
      checkedSizes,
      framesBeforeFontsReady,
      frameCount,
      result: 'passed',
    })
    expect(checkResult()).toEqual({
      initialSize: { scrollWidth: 49, clientWidth: 45 },
      finalSize: { scrollWidth: 45, clientWidth: 45 },
      checkedSizes: [{ scrollWidth: 45, clientWidth: 45 }],
      framesBeforeFontsReady: 0,
      frameCount: 2,
      result: 'passed',
    })
  })
})
