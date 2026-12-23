/** `?debug=1`: numbers and the outline of the found picture, for tuning and tests. */
import { h } from './dom.ts'
import type { Player } from './player/ui.ts'

export function attachDebug(player: Player) {
  const { engine } = player
  const box = h('pre', { class: 'debug' })
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('class', 'debug-outline')
  svg.innerHTML = '<polygon fill="none" stroke="#ff2f6d" stroke-width="2"/>'
  player.root.append(svg, box)
  Object.assign(window, { popleaf: player })
  const draw = () => {
    if (!player.root.isConnected) return
    requestAnimationFrame(draw)
    const r = engine.last
    const s = engine.stats
    const on = s.mode === 'camera' && s.inSight
    svg.firstElementChild?.setAttribute('points', on ? engine.outline().map((p) => p.map((v) => v.toFixed(1)).join()).join(' ') : '')
    box.textContent = [
      `${s.mode} ${['searching', 'tracking', 'coasting'][r?.state ?? 0]} q=${r?.quality.toFixed(2) ?? '-'} in=${r?.inliers ?? '-'}`,
      `track ${s.track?.toFixed(1) ?? '-'}ms read ${s.read?.toFixed(1) ?? '-'}ms ${s.fps?.toFixed(0) ?? '-'}fps f=${r?.focal.toFixed(0) ?? '-'}±${r?.focalSigma.toFixed(1) ?? '-'}`,
      `${s.size?.join('x')} @${s.ratio} calls ${s.calls} tris ${s.triangles} tex ${s.textures}`,
    ].join('\n')
  }
  draw()
}
