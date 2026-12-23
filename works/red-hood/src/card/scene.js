/** Paints the printable card with the same models as the story: its own set, its own camera, rendered at print size. */
const SIZE = 2048

export default async function ({ THREE, kit, assets, renderer, root }) {
  const [girl, wolf, house, butterflyA, butterflyB, ...caps] = await Promise.all(
    ['girl', 'wolf', 'cottage', 'butterfly', 'butterfly', 'mushroom', 'mushroom', 'mushroom', 'mushroom'].map((n) => assets.glb(`models/${n}.glb`)))
  const set = new THREE.Scene()
  set.fog = new THREE.Fog('#b4dcb8', 3.5, 7.6)
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 30)
  camera.position.set(0, 0.62, 2.75)
  camera.lookAt(0, 0.50, 0)

  const sky = document.createElement('canvas')
  sky.width = sky.height = 512
  const g = sky.getContext('2d')
  const wash = g.createRadialGradient(270, 190, 10, 256, 230, 380)
  for (const [at, c] of [[0, '#fff8cf'], [0.25, '#f5efae'], [0.5, '#b8dfae'], [0.78, '#5fae9b'], [1, '#1f6a68']]) wash.addColorStop(at, c)
  g.fillStyle = wash
  g.fillRect(0, 0, 512, 512)
  set.background = new THREE.CanvasTexture(sky)
  set.background.colorSpace = THREE.SRGBColorSpace

  set.add(new THREE.HemisphereLight('#fff6dc', '#7d9a62', 1.9))
  const sun = new THREE.DirectionalLight('#ffeec2', 2.6)
  sun.position.set(-1.3, 2.1, 3.4)
  sun.castShadow = true
  sun.shadow.mapSize.set(4096, 4096)
  Object.assign(sun.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5, near: 0.1, far: 9 })
  sun.shadow.bias = -0.0008
  sun.shadow.normalBias = 0.01
  const rim = new THREE.DirectionalLight('#fff0b0', 1.6)
  rim.position.set(0.6, 1.6, -3)
  set.add(sun, rim)

  // Rolling ground with a path that winds back to the house.
  const rise = (x, z) => 0.05 * Math.sin(x * 2.1 + 1) + 0.04 * Math.cos(z * 1.7) - 0.04 + Math.max(0, -z - 0.6) * 0.11
  const bend = (z) => 0.05 + 0.24 * Math.sin((z - 1.2) * 1.25) + (z < -0.8 ? (z + 0.8) * -0.12 : 0)
  const land = new THREE.PlaneGeometry(9, 9, 220, 220).rotateX(-Math.PI / 2)
  const p = land.attributes.position
  const tint = new Float32Array(p.count * 3)
  const [grassy, deep, sand] = ['#7fb548', '#3f8a45', '#dcb777'].map((c) => new THREE.Color(c))
  const c = new THREE.Color()
  for (let i = 0; i < p.count; i++) {
    const [x, z] = [p.getX(i), p.getZ(i)]
    p.setY(i, rise(x, z))
    const wide = 0.16 + z * 0.03
    const path = 1 - kit.smooth(Math.abs(x - bend(z)), wide * 0.7, wide * 1.15)
    c.copy(grassy).lerp(deep, 0.5 + 0.5 * Math.sin(x * 5 + z * 3)).lerp(sand, path).toArray(tint, i * 3)
  }
  land.setAttribute('color', new THREE.BufferAttribute(tint, 3))
  land.computeVertexNormals()
  const floor = new THREE.Mesh(land, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }))
  floor.receiveShadow = true
  set.add(floor)
  const put = (o, x, z, s = 1, turn = 0, sink = 0) => {
    o.position.set(x, rise(x, z) - sink, z)
    o.scale.setScalar(s)
    o.rotation.y = turn
    set.add(o)
    return o
  }

  const PALETTES = [['#1f5b57', '#3f9a88', '#a6dcc0'], ['#2a6a4c', '#5fae72', '#cdeb9b'], ['#3c7440', '#86b84e', '#eef08f'], ['#1c4f5e', '#3a8b92', '#9fdccb']]
  const WOODS = [[-1.08, 0.35, 1.9, 0.52], [1.10, 0.25, 1.95, 0.50], [-0.86, -0.55, 1.75, 0.42], [1.02, -0.75, 1.7, 0.42], [-1.55, -1.2, 2.0, 0.5], [1.75, -1.4, 2.1, 0.5],
    [-0.62, -1.75, 1.7, 0.36], [0.98, -2.0, 1.7, 0.36], [-1.25, -2.4, 2.0, 0.42], [1.7, -2.7, 2.1, 0.44], [0.10, -3.0, 1.7, 0.38], [-0.45, -3.2, 1.8, 0.4]]
  WOODS.forEach(([x, z, height, crown], i) => put(kit.tree({ height, crown, seed: i + 3, leaves: PALETTES[i % 4], density: 190 }), x, z))
  const SHRUBS = [[-1.12, 0.72, 0.17], [1.02, 0.80, 0.16], [-0.98, 0.15, 0.17], [0.80, -0.30, 0.13], [-0.62, -0.75, 0.14], [0.98, -1.1, 0.16], [-0.95, -1.4, 0.18], [0.72, -1.7, 0.13]]
  SHRUBS.forEach(([x, z, crown], i) => put(kit.bush({ crown, seed: i + 20, leaves: PALETTES[(i + 1) % 4], density: 110 }), x, z))
  const FERNS = [[-0.80, 0.98, 0.30], [0.77, 1.05, 0.28], [-0.55, 0.30, 0.22], [0.86, 0.35, 0.26], [0.45, -0.45, 0.18]]
  FERNS.forEach(([x, z, size], i) => put(kit.fern({ size, seed: i + 2 }), x, z))

  const meadow = { radius: [1.5, 1.7], center: [0, 0.1] }
  const clear = ([x, z]) => Math.abs(x - bend(z)) > 0.15 + z * 0.03
  const lift = (spots) => spots.filter(clear).map(([x, z]) => [x, z, rise(x, z)])
  set.add(kit.grass({ at: lift(kit.scatter(meadow, 3600, 0.02, kit.random(4))), height: 0.085, colors: ['#2f7f3d', '#76b346', '#dcec7c'] }))
  const beds = [['daisy', 80, ['#ffffff', '#fff3c9'], 21], ['poppy', 60, ['#e4502e', '#f0b72f'], 22], ['tulip', 60, ['#f29bb2', '#f7c4cf'], 23], ['bell', 46, ['#6c7fd8', '#4f9fd6'], 24]]
  for (const [kind, count, colors, seed] of beds) {
    const f = kit.flowers({ kind, at: lift(kit.scatter(meadow, count, 0.07, kit.random(seed))), colors, size: 0.075, height: 0.12, seed })
    f.grow(1)
    set.add(f)
  }
  caps.forEach((m, i) => put(m.scene, [-0.62, 0.60, -0.47, 0.52][i], [0.86, 0.62, 0.99, 0.94][i], [0.34, 0.36, 0.2, 0.2][i], i))

  const lamp = house.scene.getObjectByName('cottage').material
  lamp.emissiveIntensity = 1.8
  put(house.scene, 0.14, -1.35, 0.80, -0.12)
  put(girl.scene, -0.27, 0.56, 0.72, 0.30)
  girl.play('wave', { fade: 0, from: 0.55 })
  put(wolf.scene, 0.55, -0.20, 0.66, -0.42)
  wolf.play('peek', { fade: 0, from: 1.2 })
  for (const [m, x, y, z, s, turn] of [[butterflyA, 0.17, 0.60, 0.8, 0.05, 0.7], [butterflyB, -0.66, 0.62, 0.8, 0.045, -0.6]]) {
    m.play('flap', { fade: 0, from: 0.12 })
    m.scene.position.set(x, y, z)
    m.scene.rotation.set(0.7, turn, 0.2)
    m.scene.scale.setScalar(s)
    set.add(m.scene)
  }
  for (const m of [girl, wolf, butterflyA, butterflyB]) m.mixer.update(0.001)
  const beams = kit.beams({ height: 2.6, width: 1.6, count: 6, strength: 0.16 })
  beams.position.set(0, 0, -0.7)
  const motes = kit.fireflies({ area: { radius: [0.95, 1.1] }, count: 90, size: 0.03, height: [0.1, 1.3], color: '#fff2a8' })
  set.add(beams, motes)

  let frames = 0
  return {
    update() {
      if (++frames !== 20) return
      const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { samples: 4, type: THREE.HalfFloatType })
      renderer.setRenderTarget(target)
      renderer.render(set, camera)
      // Tone mapping only happens on the way to the screen, so pass the picture through a plain quad.
      const out = new THREE.WebGLRenderTarget(SIZE, SIZE)
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        uniforms: { map: { value: target.texture } },
        vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }',
        fragmentShader: `uniform sampler2D map; varying vec2 at;
          vec3 shoulder(vec3 c) { float top = max(c.r, max(c.g, c.b)); if (top < .72) return c; float to = 1. - .0784 / (top + .28 - .72); return c * to / top; }
          void main() { vec3 c = shoulder(texture2D(map, at).rgb * 1.04); gl_FragColor = vec4(mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(.41666)) - .055, step(.0031308, c)), 1.); }`,
      }))
      const flat = new THREE.Scene()
      flat.add(quad)
      renderer.setRenderTarget(out)
      renderer.render(flat, camera)
      const px = new Uint8Array(SIZE * SIZE * 4)
      renderer.readRenderTargetPixels(out, 0, 0, SIZE, SIZE, px)
      renderer.setRenderTarget(null)
      const sheet = document.createElement('canvas')
      sheet.width = sheet.height = SIZE
      const ink = sheet.getContext('2d')
      const image = ink.createImageData(SIZE, SIZE)
      for (let y = 0; y < SIZE; y++) image.data.set(px.subarray((SIZE - 1 - y) * SIZE * 4, (SIZE - y) * SIZE * 4), y * SIZE * 4)
      ink.putImageData(image, 0, 0)
      globalThis.card = sheet.toDataURL('image/png')
    },
  }
}
