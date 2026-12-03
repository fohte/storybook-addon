function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve()
    })
  })
}

const WEB_FONT_WAIT_TIMEOUT_MS = 2000

function waitForWebFonts(): Promise<void> {
  let timeoutId: number | undefined
  return Promise.race([
    document.fonts.ready.then(() => undefined),
    new Promise<void>((resolve) => {
      timeoutId = window.setTimeout(() => {
        resolve()
      }, WEB_FONT_WAIT_TIMEOUT_MS)
    }),
  ]).finally(() => {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId)
  })
}

export async function waitForWebFontsAndLayout(): Promise<void> {
  await waitForWebFonts()

  // Font loading can change measured text widths and trigger observer-driven
  // state updates. Two frames let the new layout and its resulting render commit.
  await nextFrame()
  await nextFrame()
}
