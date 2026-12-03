function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve()
    })
  })
}

export async function waitForWebFontsAndLayout(): Promise<void> {
  await document.fonts.ready

  // Font loading can change measured text widths and trigger observer-driven
  // state updates. Two frames let the new layout and its resulting render commit.
  await nextFrame()
  await nextFrame()
}
