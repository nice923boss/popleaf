/** How well a picture can be recognised, in words and as a map. */
const WORDS: [number, string, string][] = [
  [4.5, 'good', '非常好認'],
  [3.5, 'good', '好認'],
  [2, 'fair', '勉強能認'],
  [0, 'poor', '認不出來'],
]
export const level = (stars: number) => WORDS.find(([min]) => stars >= min) ?? WORDS[3]

const HEAT_N = 24

/** Shades the areas of a picture that are hard to recognise. */
export function drawHeat(canvas: HTMLCanvasElement, heat: string) {
  canvas.width = canvas.height = HEAT_N
  const g = canvas.getContext('2d')
  if (!g) return
  const img = g.createImageData(HEAT_N, HEAT_N)
  Uint8Array.from(atob(heat), (c) => c.charCodeAt(0)).forEach((v, i) => {
    const weak = 1 - Math.min(1, v / 90)
    img.data.set([217, 68, 42, weak * weak * 190], i * 4)
  })
  g.putImageData(img, 0, 0)
}
