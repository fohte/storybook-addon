function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve()
    })
  })
}

const WEB_FONT_WAIT_TIMEOUT_MS = 2000
let lastFontsReady: Promise<FontFaceSet> | undefined
let lastFontWait: Promise<void> | undefined

function waitForWebFonts(): Promise<void> {
  const fontsReady = document.fonts.ready
  if (fontsReady === lastFontsReady && lastFontWait !== undefined) {
    return lastFontWait
  }

  lastFontsReady = fontsReady
  let timeoutId: number | undefined
  lastFontWait = Promise.race([
    fontsReady.then(() => true),
    new Promise<boolean>((resolve) => {
      timeoutId = window.setTimeout(() => {
        resolve(false)
      }, WEB_FONT_WAIT_TIMEOUT_MS)
    }),
  ])
    .finally(() => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId)
    })
    .then((fontReady) => {
      if (!fontReady) {
        console.warn(
          `[storybook-addon] web fonts did not finish loading within ${String(WEB_FONT_WAIT_TIMEOUT_MS)}ms; continuing story checks`,
        )
      }
    })
  return lastFontWait
}

export async function waitForWebFontsAndLayout(): Promise<void> {
  await waitForWebFonts()

  // Font loading can change measured text widths and trigger observer-driven
  // state updates. Two frames let the new layout and its resulting render commit.
  await nextFrame()
  await nextFrame()
}
