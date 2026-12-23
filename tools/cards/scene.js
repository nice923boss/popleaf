/** Paints the printable cards of the sample works that have no model files. Each has its own set, camera and light. */
export default async function ({ THREE, kit, renderer }) {
  const paint = (color, roughness = 0.85, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...more })
  const mesh = (geometry, material, at = [0, 0, 0]) => {
    const m = new THREE.Mesh(geometry, material)
    m.position.set(...at)
    m.castShadow = m.receiveShadow = true
    return m
  }
  const ball = (size, color, at, stretch = [1, 1, 1]) => {
    const m = mesh(new THREE.SphereGeometry(size, 40, 28), paint(color), at)
    m.scale.set(...stretch)
    return m
  }
  const canvas = (w, h, draw) => {
    const c = document.createElement('canvas')
    Object.assign(c, { width: w, height: h })
    draw(c.getContext('2d'), w, h)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }
  const wash = (g, h, stops) => {
    const w = g.createLinearGradient(0, 0, 0, h)
    for (const [at, c] of stops) w.addColorStop(at, c)
    return w
  }
  const light = (set, { sky, earth, soft, color, strong, from, reach = 2.6 }) => {
    const sun = new THREE.DirectionalLight(color, strong)
    sun.position.set(...from)
    sun.castShadow = true
    sun.shadow.mapSize.set(4096, 4096)
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1, far: 12 })
    sun.shadow.bias = -0.0006
    sun.shadow.normalBias = 0.01
    set.add(new THREE.HemisphereLight(sky, earth, soft), sun)
  }

  const bird = (wave = 0) => {
    const g = kit.group()
    const body = kit.group()
    for (const side of [-1, 1]) {
      const wing = kit.group()
      wing.position.set(side * 0.052, 0.075, -0.004)
      wing.add(ball(0.034, '#e79a35', [side * 0.004, -0.018, -0.008], [0.35, 0.95, 0.8]))
      wing.rotation.z = side * (0.25 + wave)
      body.add(wing, ball(0.0085, '#2b2320', [side * 0.025, 0.09, 0.051]), ball(0.003, '#ffffff', [side * 0.025 + 0.0025, 0.0935, 0.0585]),
        ball(0.009, '#f59b7c', [side * 0.041, 0.071, 0.042], [1, 0.7, 0.5]))
      g.add(ball(0.013, '#e2622b', [side * 0.022, 0.006, 0.012], [0.9, 0.45, 1.3]))
    }
    const beak = mesh(new THREE.ConeGeometry(0.012, 0.028, 24), paint('#e2622b', 0.7), [0, 0.078, 0.066])
    beak.rotation.x = Math.PI / 2
    body.add(ball(0.062, '#f9c74f', [0, 0.068, 0], [1, 1.02, 0.95]), ball(0.044, '#fdf0c4', [0, 0.055, 0.025], [0.95, 0.95, 0.9]), beak, ball(0.012, '#e79a35', [0, 0.133, 0], [0.6, 1.5, 0.6]))
    g.add(body)
    return g
  }
  const owl = (raise = 0) => {
    const g = kit.group()
    for (const side of [-1, 1]) {
      const wing = kit.group()
      wing.position.set(side * 0.05, 0.088, -0.006)
      wing.add(ball(0.045, '#8b5e3c', [side * 0.006, -0.036, -0.006], [0.32, 1, 0.72]))
      wing.rotation.z = side * (0.1 + raise)
      g.add(wing, ball(0.027, '#fbeed2', [side * 0.025, 0.112, 0.036], [1, 1, 0.55]), ball(0.0135, '#2b2320', [side * 0.025, 0.112, 0.054], [1, 1, 0.6]),
        ball(0.0042, '#ffffff', [side * 0.025 + 0.004, 0.117, 0.0625]), ball(0.014, '#8b5e3c', [side * 0.036, 0.155, 0.012], [0.6, 1.5, 0.6]),
        ball(0.012, '#f0a43a', [side * 0.022, 0.006, 0.03], [0.9, 0.5, 1.2]))
    }
    const beak = mesh(new THREE.ConeGeometry(0.009, 0.024, 24), paint('#f0a43a', 0.6), [0, 0.099, 0.066])
    beak.rotation.x = 2.5
    g.add(ball(0.06, '#a8744a', [0, 0.075, 0], [1, 1.25, 0.92]), ball(0.045, '#f0d9b0', [0, 0.06, 0.02], [0.95, 1.1, 0.9]), beak)
    for (const [x, y] of [[-0.016, 0.066], [0, 0.07], [0.016, 0.066], [-0.009, 0.05], [0.009, 0.05], [0, 0.034]]) g.add(ball(0.0052, '#a8744a', [x, y, 0.0605 - Math.abs(y - 0.06) * 0.25], [1, 0.8, 0.4]))
    return g
  }
  const butterfly = (color, at, s, turn) => {
    const g = kit.group()
    const shape = new THREE.Shape()
    shape.moveTo(0, -0.012)
    shape.bezierCurveTo(0.02, -0.034, 0.036, -0.012, 0.02, 0)
    shape.bezierCurveTo(0.046, 0.008, 0.034, 0.038, 0.014, 0.028)
    shape.quadraticCurveTo(0.004, 0.02, 0, 0.01)
    for (const side of [1, -1]) {
      const wing = new THREE.Mesh(new THREE.ShapeGeometry(shape, 12), paint(color, 0.8, { side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.3 }))
      wing.scale.x = side
      wing.rotation.y = side * -0.5
      g.add(wing)
    }
    g.add(ball(0.0035, '#4a3a35', [0, 0.004, 0], [1, 6, 1]))
    g.position.set(...at)
    g.scale.setScalar(s)
    g.rotation.set(-0.3, turn * 0.5, turn)
    return g
  }
  const land = (set, rise, colors, size = 9) => {
    const plane = new THREE.PlaneGeometry(size, size, 220, 220).rotateX(-Math.PI / 2)
    const p = plane.attributes.position
    const tint = new Float32Array(p.count * 3)
    const [a, b] = colors.map((c) => new THREE.Color(c))
    const c = new THREE.Color()
    for (let i = 0; i < p.count; i++) {
      const [x, z] = [p.getX(i), p.getZ(i)]
      p.setY(i, rise(x, z))
      c.copy(a).lerp(b, 0.5 + 0.5 * Math.sin(x * 5 + z * 3)).toArray(tint, i * 3)
    }
    plane.setAttribute('color', new THREE.BufferAttribute(tint, 3))
    plane.computeVertexNormals()
    const floor = new THREE.Mesh(plane, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }))
    floor.receiveShadow = true
    set.add(floor)
    return (o, x, z, s = 1, turn = 0) => {
      o.position.set(x, rise(x, z), z)
      o.scale.setScalar(s)
      o.rotation.y = turn
      set.add(o)
      return o
    }
  }
  const beds = (set, rise, area, list) => list.forEach(([kind, count, colors, size], i) => {
    const f = kit.flowers({ kind, at: kit.scatter(area, count, 0.06, kit.random(31 + i)).map(([x, z]) => [x, z, rise(x, z)]), colors, size, height: size * 1.5, seed: i + 5 })
    f.grow(1)
    set.add(f)
  })

  // --- 小鳥的捉迷藏：白天的草地 -------------------------------------------------

  const glade = () => {
    const set = new THREE.Scene()
    set.fog = new THREE.Fog('#cfeaf0', 3.2, 8)
    const camera = new THREE.PerspectiveCamera(26, 1.56, 0.05, 30)
    camera.position.set(0, 0.72, 2.7)
    camera.lookAt(0, 0.34, 0)
    set.background = canvas(1024, 656, (g, w, h) => {
      g.fillStyle = wash(g, h, [[0, '#6fc0e4'], [0.35, '#bfe6ef'], [0.6, '#fdf3cf']])
      g.fillRect(0, 0, w, h)
      g.fillStyle = '#ffffff'
      for (const [x, y, s] of [[120, 90, 1], [560, 60, 0.7], [880, 120, 1.1]]) for (const [dx, dy, r] of [[-46, 8, 24], [-14, -8, 34], [24, -2, 30], [54, 10, 20]]) {
        g.beginPath()
        g.arc(x + dx * s, y + dy * s, r * s, 0, 7)
        g.fill()
      }
    })
    light(set, { sky: '#ffffff', earth: '#8fb06a', soft: 1.9, color: '#ffeec2', strong: 2.7, from: [-1.6, 2.6, 2.6] })
    const rise = (x, z) => 0.03 * Math.sin(x * 2.3 + 1) + 0.03 * Math.cos(z * 1.9) - 0.03 + Math.max(0, -z - 0.7) * 0.1
    const put = land(set, rise, ['#8cc653', '#5aa348'])
    const greens = [['#2c7a41', '#5fb04f', '#c9e67a'], ['#3b8a4a', '#86c257', '#eef29a'], ['#256b52', '#4fa277', '#b7e3a1']]
    ;[[-0.98, -0.1, 1.05, 0.40, 3], [1.02, -0.5, 0.95, 0.33, 8], [-0.45, -1.7, 1.1, 0.36, 5], [0.42, -1.9, 1.2, 0.38, 6], [1.5, -2.2, 1.4, 0.5, 7], [-1.6, -2, 1.4, 0.5, 9], [0.0, -3, 1.3, 0.42, 4], [-0.95, -3, 1.4, 0.42, 11], [1.0, -3.3, 1.4, 0.42, 12]]
      .forEach(([x, z, height, crown, seed], i) => put(kit.tree({ height, crown, seed, leaves: greens[i % 3], density: 200 }), x, z))
    ;[[0.74, 0.38, 0.2, 5], [-0.62, -0.55, 0.15, 9], [0.25, -0.9, 0.16, 7], [1.2, 0.7, 0.16, 4]].forEach(([x, z, crown, seed], i) => put(kit.bush({ crown, seed, leaves: greens[(i + 1) % 3], density: 150 }), x, z))
    const ribbon = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0.05, 0.1], [-0.06, 0.13, 0.2], [-0.12, 0.07, 0.24], [-0.17, 0.09, 0.27], [-0.21, 0.02, 0.29]].map((p) => new THREE.Vector3(...p))), 40, 0.012, 10), paint('#d8344a'))
    put(ribbon, 0.72, 0.42)
    put(bird(0.9), -0.13, 0.62, 2.5, 0.25)
    put(bird(0.4), 0.9, 0.1, 1.9, -0.45).position.y += 0.13
    const stump = kit.group()
    stump.add(mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.14, 40), paint('#8a5f3d', 1), [0, 0.06, 0]))
    ;[['#e2bd86', 0.122], ['#c99a62', 0.095], ['#e2bd86', 0.088], ['#c99a62', 0.058], ['#e2bd86', 0.05]].forEach(([c, r], i) => stump.add(mesh(new THREE.CylinderGeometry(r, r, 0.004, 40), paint(c, 1), [0, 0.131 + i * 0.001, 0])))
    put(stump, 0.33, 0.52)
    for (const [x, y, z] of [[-0.68, 0.66, 0.2], [-0.86, 0.72, 0.24], [-0.74, 0.55, 0.12], [-0.98, 0.86, 0.2]]) set.add(ball(0.035, '#d93c35', [x, y, z]))
    for (const [x, z] of [[-0.62, 0.55], [-0.5, 0.68]]) put(ball(0.036, '#d93c35', [0, 0, 0]), x, z).position.y += 0.035
    ;[['#f7a6c1', [0.2, 0.66, 0.5], 2.1, 0.4], ['#8f8ff0', [-0.42, 0.62, 0.4], 1.8, -0.5], ['#ff9f6e', [0.52, 0.52, 0.6], 1.6, -0.3], ['#ffd166', [-0.62, 0.42, 0.7], 1.5, 0.6]].forEach((b) => set.add(butterfly(...b)))
    const meadow = { radius: [1.7, 1.5], center: [0, 0.25] }
    set.add(kit.grass({ at: kit.scatter(meadow, 3400, 0.02, kit.random(4)).filter(([x, z]) => Math.hypot(x - 0.33, z - 0.52) > 0.17).map(([x, z]) => [x, z, rise(x, z)]), height: 0.07, colors: ['#3b8f3f', '#86c24a', '#e2ef86'] }))
    beds(set, rise, { radius: [1.3, 0.9], center: [0, 0.55] }, [['daisy', 60, ['#ffffff', '#fff3c9'], 0.07], ['tulip', 44, ['#e8557d', '#f08a4b'], 0.065], ['bell', 34, ['#6c7fd8', '#a07fe0'], 0.065]])
    return [set, camera, 2000, 1282]
  }

  // --- 貓頭鷹的窗：月夜 ---------------------------------------------------------

  const night = () => {
    const set = new THREE.Scene()
    set.fog = new THREE.Fog('#31508a', 3, 9)
    const camera = new THREE.PerspectiveCamera(30, 0.7143, 0.05, 30)
    camera.position.set(0, 0.8, 3.1)
    camera.lookAt(0, 0.72, 0)
    set.background = canvas(1000, 1400, (g, w, h) => {
      g.fillStyle = wash(g, h, [[0, '#131b4b'], [0.35, '#2b4185'], [0.62, '#6d7fb8'], [0.8, '#f0b98c']])
      g.fillRect(0, 0, w, h)
      const r = kit.random(12)
      for (let i = 0; i < 240; i++) {
        const [x, y, s] = [r() * w, r() * h * 0.62, 1 + r() ** 3 * 5]
        g.fillStyle = `rgba(255,${240 - r() * 40 | 0},${190 + r() * 60 | 0},${0.45 + r() * 0.55})`
        g.beginPath()
        for (let k = 0; k < 8; k++) g.lineTo(x + Math.cos(k * Math.PI / 4) * s * (k % 2 ? 0.45 : 1.5), y + Math.sin(k * Math.PI / 4) * s * (k % 2 ? 0.45 : 1.5))
        g.fill()
      }
      const glow = g.createRadialGradient(520, 610, 200, 520, 610, 470)
      glow.addColorStop(0, 'rgba(255,240,190,.75)')
      glow.addColorStop(1, 'rgba(255,240,190,0)')
      g.fillStyle = glow
      g.fillRect(0, 0, w, h)
      g.fillStyle = '#fff1c4'
      g.beginPath()
      g.arc(520, 610, 262, 0, 7)
      g.fill()
      g.fillStyle = '#f0d596'
      for (const [x, y, s] of [[400, 520, 38], [470, 430, 22], [650, 500, 46], [700, 640, 26], [360, 680, 28], [590, 790, 34], [440, 780, 18], [620, 400, 16], [300, 590, 15]]) {
        g.beginPath()
        g.arc(x, y, s, 0, 7)
        g.fill()
      }
    })
    light(set, { sky: '#a9bdf5', earth: '#43507a', soft: 1.7, color: '#ffe2a8', strong: 2.6, from: [1.4, 2.4, 3] })
    const rise = (x, z) => 0.05 * Math.sin(x * 2.4) + 0.05 * Math.cos(z * 1.6) - 0.05 + Math.max(0, -z - 0.6) * 0.09
    const put = land(set, rise, ['#3f7a62', '#2b5a5c'])
    const blues = [['#16404f', '#2c7270', '#7fc3a0'], ['#1c3560', '#3a62a0', '#93b7de'], ['#2d3f6e', '#5a6fae', '#c1b6e6']]
    ;[[-0.55, -1.2, 0.75, 0.24, 5], [0.62, -1.4, 0.85, 0.27, 6], [0.05, -2, 0.7, 0.26, 7], [-1.05, -2.2, 1.1, 0.36, 9], [1.15, -2.4, 1.15, 0.36, 4]]
      .forEach(([x, z, height, crown, seed], i) => put(kit.tree({ height, crown, seed, leaves: blues[i % 3], density: 190 }), x, z))
    ;[[-0.62, 0.5, 0.17, 5], [0.66, 0.42, 0.18, 9], [-0.3, -0.4, 0.14, 3], [0.35, -0.3, 0.13, 8]].forEach(([x, z, crown, seed], i) => put(kit.bush({ crown, seed, leaves: blues[i % 3], density: 150 }), x, z))
    // The branch comes in from the left edge and carries three owls.
    const curve = new THREE.CatmullRomCurve3([[-1.05, 0.5, 0.42], [-0.5, 0.56, 0.5], [0, 0.6, 0.5], [0.42, 0.68, 0.46], [0.8, 0.8, 0.4]].map((p) => new THREE.Vector3(...p)))
    const bark = new THREE.TubeGeometry(curve, 90, 0.036, 14)
    set.add(mesh(bark, paint('#6b4733', 1)))
    const twig = (points, r) => set.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 30, r, 10), paint('#6b4733', 1)))
    twig([[-0.45, 0.6, 0.62], [-0.36, 0.5, 0.68], [-0.22, 0.45, 0.7]], 0.014)
    twig([[0.4, 0.7, 0.6], [0.5, 0.6, 0.64], [0.6, 0.57, 0.62]], 0.014)
    const tuft = (x, y, z, crown, seed) => {
      const b = kit.bush({ crown, seed, leaves: blues[seed % 3], density: 170 })
      b.position.set(x, y, z)
      set.add(b)
    }
    ;[[-0.2, 0.4, 0.7, 0.07, 3], [0.62, 0.52, 0.62, 0.07, 4], [0.74, 0.79, 0.5, 0.12, 6], [-0.76, 0.5, 0.55, 0.12, 7], [-0.62, 1.3, 0.4, 0.2, 12], [-0.42, 1.42, 0.4, 0.17, 3], [0.66, 1.3, 0.4, 0.18, 7], [0.46, 1.44, 0.4, 0.15, 5]].forEach((t) => tuft(...t))
    const seat = (g, u, s, turn) => {
      const p = curve.getPointAt(u)
      g.position.set(p.x, p.y + 0.03, p.z + 0.015)
      g.scale.setScalar(s)
      g.rotation.y = turn
      set.add(g)
    }
    seat(owl(0), 0.53, 2.3, -0.02)
    seat(owl(0.4), 0.335, 1.25, 0.3)
    seat(owl(0), 0.735, 1.4, -0.3)
    const flies = kit.fireflies({ area: { radius: [0.75, 0.8], center: [0, 0.2] }, count: 70, size: 0.035, height: [0.08, 0.6], color: '#ffe58a' })
    set.add(flies)
    set.add(kit.grass({ at: kit.scatter({ radius: [1.3, 1.5], center: [0, 0.2] }, 2600, 0.02, kit.random(4)).map(([x, z]) => [x, z, rise(x, z)]), height: 0.08, colors: ['#1f5a55', '#3f9075', '#a5d79a'] }))
    beds(set, rise, { radius: [0.8, 0.8], center: [0, 0.5] }, [['daisy', 36, ['#ffffff', '#dfe6ff'], 0.07], ['bell', 34, ['#9a8cf0', '#7fb0f5'], 0.07], ['poppy', 22, ['#f3a24b', '#ef7f6a'], 0.07]])
    return [set, camera, 1428, 1999]
  }

  // --- 小鳥的小島：海面 ---------------------------------------------------------

  const sea = () => {
    const set = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 30)
    camera.position.set(0, 2.15, 2.75)
    camera.lookAt(0, 0.06, 0.02)
    set.background = new THREE.Color('#2f9fc0')
    light(set, { sky: '#ffffff', earth: '#8fd0d8', soft: 1.7, color: '#fff0c8', strong: 2.7, from: [-1.7, 3, 1.6] })
    const ISLES = [[0, 0.05, 0.62, 0.52], [-0.98, -0.72, 0.26, 0.19], [0.98, -0.66, 0.24, 0.18], [0.86, 0.78, 0.17, 0.13]]
    const water = canvas(2048, 2048, (g, w) => {
      const at = (x, z) => [(x / 5 + 0.5) * w, (z / 5 + 0.5) * w]
      g.fillStyle = '#2f9fc0'
      g.fillRect(0, 0, w, w)
      const wobble = (x, z, rx, rz, seed) => {
        g.beginPath()
        for (let i = 0; i <= 90; i++) {
          const a = (i / 90) * Math.PI * 2
          const k = 1 + 0.05 * Math.sin(a * 5 + seed) + 0.035 * Math.sin(a * 9 + seed * 2)
          g.lineTo(...at(x + Math.cos(a) * rx * k, z + Math.sin(a) * rz * k))
        }
        g.closePath()
      }
      ;[['#41b1c8', 0.55], ['#5fc6d0', 0.36], ['#8adcd8', 0.2]].forEach(([c, more], n) => ISLES.forEach(([x, z, rx, rz], i) => {
        const m = more * (i ? 0.5 : 1)
        wobble(x, z, rx + m, rz + m, i + n)
        g.fillStyle = c
        g.fill()
      }))
      g.lineCap = g.lineJoin = 'round'
      g.strokeStyle = '#f4fffb'
      ISLES.forEach(([x, z, rx, rz], i) => [[0.05, 9], [0.13, 4]].forEach(([m, lw], n) => {
        wobble(x, z, rx + m, rz + m, i * 2 + n)
        g.lineWidth = lw
        g.stroke()
      }))
      const r = kit.random(8)
      for (let i = 0; i < 420; i++) {
        const [x, y, s] = [r() * w, r() * w, 14 + r() * 26]
        g.strokeStyle = r() > 0.5 ? 'rgba(255,255,255,.8)' : 'rgba(18,96,140,.6)'
        g.lineWidth = 3.5 + r() * 2
        g.beginPath()
        g.moveTo(x - s, y)
        g.quadraticCurveTo(x - s / 2, y - s * 0.55, x, y)
        g.quadraticCurveTo(x + s / 2, y + s * 0.4, x + s, y - s * 0.1)
        g.stroke()
      }
    })
    water.anisotropy = 16
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(5, 5).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: water, roughness: 1 }))
    floor.receiveShadow = true
    set.add(floor)
    const greens = [['#2c7a41', '#5fb04f', '#c9e67a'], ['#256b52', '#4fa277', '#b7e3a1'], ['#b7552f', '#ec9440', '#ffd873']]
    ISLES.forEach(([x, z, rx, rz], i) => {
      const g = kit.group()
      g.position.set(x, 0, z)
      const sand = mesh(new THREE.SphereGeometry(1, 64, 20, 0, Math.PI * 2, 0, Math.PI / 2), paint('#f3d79a', 1))
      sand.scale.set(rx + 0.02, 0.045, rz + 0.02)
      const lawn = mesh(new THREE.SphereGeometry(1, 64, 20, 0, Math.PI * 2, 0, Math.PI / 2), paint('#86c24f', 1))
      lawn.scale.set(rx * 0.86, 0.09, rz * 0.84)
      g.add(sand, lawn)
      set.add(g)
      g.updateMatrixWorld(true)
      const top = kit.terrain(lawn)
      const stand = (o, px, pz, s = 1, turn = 0) => {
        o.position.set(px, top(px, pz), pz)
        o.scale.setScalar(s)
        o.rotation.y = turn
        g.add(o)
      }
      const clear = ([px, pz]) => i || Math.hypot(px, pz - 0.14) > 0.1
      g.add(kit.grass({ at: top.lift(kit.scatter({ radius: [rx * 0.8, rz * 0.78] }, i ? 160 : 620, 0.02, kit.random(i + 2)).filter(clear)), height: 0.05, colors: ['#3b8f3f', '#86c24a', '#e2ef86'] }))
      if (i) return stand(kit.tree({ height: 0.34 - i * 0.03, crown: 0.14 - i * 0.015, seed: i + 5, leaves: greens[i % 3], density: 190 }), 0, 0)
      stand(kit.tree({ height: 0.55, crown: 0.22, seed: 3, leaves: greens[0], density: 220 }), -0.27, -0.14)
      stand(kit.tree({ height: 0.44, crown: 0.17, seed: 8, leaves: greens[2], density: 220 }), 0.28, -0.16)
      stand(kit.bush({ crown: 0.1, seed: 5, leaves: greens[1], density: 180 }), 0.38, 0.1)
      stand(kit.bush({ crown: 0.08, seed: 7, leaves: greens[0], density: 180 }), -0.4, 0.12)
      stand(bird(0.8), 0, 0.14, 2.3, 0.1)
      for (const [kind, spots, colors] of [['daisy', [[-0.3, 0.2], [-0.22, 0.28], [0.24, 0.26], [0.17, 0.32], [-0.12, -0.06]], ['#ffffff']], ['tulip', [[-0.14, 0.33], [0.3, 0.2], [-0.33, 0.27], [0.12, -0.04]], ['#e8557d', '#f08a4b']]]) {
        const f = kit.flowers({ kind, at: top.lift(spots), colors, size: 0.075, height: 0.09 })
        f.grow(1)
        g.add(f)
      }
    })
    const boat = (x, z, hull, sail, turn, s) => {
      const g = kit.group()
      const h = mesh(new THREE.SphereGeometry(0.13, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), paint(hull), [0, 0.07, 0])
      h.scale.set(1, 0.62, 0.5)
      const deck = mesh(new THREE.CylinderGeometry(0.128, 0.128, 0.008, 40), paint('#f0d3a0'), [0, 0.072, 0])
      deck.scale.z = 0.5
      const shape = new THREE.Shape()
      shape.moveTo(0, 0)
      shape.quadraticCurveTo(0.13, 0.05, 0.12, 0.01)
      shape.quadraticCurveTo(0.09, 0.17, 0, 0.27)
      const cloth = mesh(new THREE.ShapeGeometry(shape, 16), paint(sail, 0.9, { side: THREE.DoubleSide }), [0.008, 0.11, 0])
      const jib = mesh(new THREE.ShapeGeometry(shape, 16), paint('#ffffff', 0.9, { side: THREE.DoubleSide }), [-0.008, 0.11, 0])
      jib.scale.set(-0.7, 0.8, 1)
      g.add(h, deck, mesh(new THREE.CylinderGeometry(0.005, 0.006, 0.32, 12), paint('#7a5236'), [0, 0.23, 0]), cloth, jib)
      g.position.set(x, 0, z)
      g.rotation.y = turn
      g.scale.setScalar(s)
      set.add(g)
    }
    boat(-0.78, 0.66, '#d8483e', '#ffd35c', 0.35, 1.25)
    boat(0.36, -1.02, '#3d6fb4', '#ff9f6e', -0.4, 1)
    for (const [x, z, s] of [[-0.42, 0.95, 0.05], [-0.3, 1.0, 0.032], [1.12, 0.1, 0.05], [1.02, 0.17, 0.03], [-1.12, 0.02, 0.055], [-1.0, 0.1, 0.03]]) set.add(mesh(new THREE.IcosahedronGeometry(s, 1), paint('#8d8f9c', 1), [x, s * 0.4, z]))
    return [set, camera, 2048, 2048]
  }

  const print = ([set, camera, w, h]) => {
    const target = new THREE.WebGLRenderTarget(w, h, { samples: 4, type: THREE.HalfFloatType })
    renderer.setRenderTarget(target)
    renderer.render(set, camera)
    // Tone mapping only happens on the way to the screen, so pass the picture through a plain quad.
    const out = new THREE.WebGLRenderTarget(w, h)
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { map: { value: target.texture } },
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `uniform sampler2D map; varying vec2 at;
        vec3 shoulder(vec3 c) { float top = max(c.r, max(c.g, c.b)); if (top < .72) return c; float to = 1. - .0784 / (top + .28 - .72); return c * to / top; }
        void main() { vec3 c = shoulder(texture2D(map, at).rgb * 1.04); gl_FragColor = vec4(mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(.41666)) - .055, step(.0031308, c)), 1.); }`,
    }))
    renderer.setRenderTarget(out)
    renderer.render(new THREE.Scene().add(quad), camera)
    const px = new Uint8Array(w * h * 4)
    renderer.readRenderTargetPixels(out, 0, 0, w, h, px)
    renderer.setRenderTarget(null)
    const sheet = document.createElement('canvas')
    Object.assign(sheet, { width: w, height: h })
    const ink = sheet.getContext('2d')
    const image = ink.createImageData(w, h)
    for (let y = 0; y < h; y++) image.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4)
    ink.putImageData(image, 0, 0)
    target.dispose()
    out.dispose()
    return sheet.toDataURL('image/png')
  }

  const sets = { 'library-bird': glade(), 'owl-window': night(), 'bird-island': sea() }
  let frames = 0
  return {
    update() {
      if (++frames === 20) globalThis.cards = Object.fromEntries(Object.entries(sets).map(([name, set]) => [name, print(set)]))
    },
  }
}
