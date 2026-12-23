/**
 * 小鳥的捉迷藏：紙面打開，小鳥帶觀眾找出藏在草叢裡的東西。
 * 座標：圖片寬度是 1，原點在圖片中心，x 向右、y 離開紙面、z 向圖片下緣。
 */
export default async function (ctx) {
  const { THREE, root, card, assets, camera, kit, onTap, say, play, night, next, lite, calm } = ctx
  const { ease, clamp, mix } = kit

  const [chirp, pop, chime] = await Promise.all(['chirp', 'pop', 'chime'].map((n) => assets.sound(`audio/${n}.wav`)))

  // Laid out for this 1560 x 1000 card (height 0.641); everything shrinks on a flatter one.
  const fit = Math.min(1, card.height / 0.641)

  // --- 紙面與小島 -------------------------------------------------------------

  const page = kit.page({ hole: [0.44 * fit, 0.28 * fit], inside: '#6b4a32' })
  root.add(page)
  const island = kit.group()
  island.scale.setScalar(fit)
  root.add(island)

  const paint = (color, roughness = 0.85) => new THREE.MeshStandardMaterial({ color, roughness })
  const [RX, RZ] = [0.41, 0.255]
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.8, 0.14, 56), paint('#8a6242', 1))
  soil.scale.set(RX, 1, RZ)
  soil.position.y = -0.08
  const lawn = new THREE.Mesh(new THREE.SphereGeometry(1, 56, 16, 0, Math.PI * 2, 0, Math.PI / 2), paint('#8cc653', 1))
  lawn.scale.set(RX, 0.045, RZ)
  lawn.position.y = -0.012
  soil.receiveShadow = lawn.receiveShadow = true
  island.add(soil, lawn)
  const ground = kit.terrain(lawn)

  // --- 植物與道具 ---------------------------------------------------------------

  const popups = []
  const stand = (object, x, z, at, size = 1) => {
    object.position.set(x, ground(x, z), z)
    island.add(object)
    const p = { object, at, size, jump: 0 }
    popups.push(p)
    return p
  }
  const ball = (size, color, at, stretch = [1, 1, 1]) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(size, 24, 18), paint(color))
    mesh.position.set(...at)
    mesh.scale.set(...stretch)
    mesh.castShadow = true
    return mesh
  }

  // Leaves are placed in the shader, so their geometry cannot be picked: a hidden ball takes the tap.
  const unseen = new THREE.MeshBasicMaterial({ visible: false })
  const pickable = (plant, y, radius) => {
    plant.traverse((part) => part.name === 'crown' && (part.raycast = () => {}))
    const area = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), unseen)
    area.position.y = y
    plant.add(area)
    return plant
  }

  const BUSH = [0.27, 0.05]
  const STUMP = [0.09, 0.13]
  const bigTree = stand(pickable(kit.tree({ height: 0.36, crown: 0.135, seed: 3 }), 0.24, 0.14), -0.23, -0.1, 1.2)
  const smallTree = stand(pickable(kit.tree({ height: 0.27, crown: 0.09, seed: 8 }), 0.19, 0.1), 0.17, -0.14, 1.4)

  const thicket = kit.group()
  thicket.add(pickable(kit.bush({ crown: 0.085, seed: 5 }), 0.06, 0.095))
  // The clue: a red ribbon sticks out of the bush.
  const ribbon = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0.03, 0.03], [-0.03, 0.045, 0.085], [-0.045, 0.02, 0.105], [-0.06, 0.006, 0.115]].map((p) => new THREE.Vector3(...p))), 20, 0.0055, 8),
    paint('#d8344a'),
  )
  ribbon.castShadow = true
  thicket.add(ribbon)
  const bush = stand(thicket, ...BUSH, 1.6)

  const stumpGroup = kit.group()
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.058, 0.05, 28), paint('#8a5f3d', 1))
  trunk.position.y = 0.02
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.004, 28), paint('#e2bd86', 1))
  top.position.y = 0.046
  trunk.castShadow = true
  trunk.receiveShadow = top.receiveShadow = true
  stumpGroup.add(trunk, top)
  stand(stumpGroup, ...STUMP, 1.8)
  const stumpTop = ground(...STUMP) + 0.049

  const clear = ([x, z]) => Math.hypot(x - STUMP[0], z - STUMP[1]) > 0.07 && Math.hypot(x + 0.23, z + 0.1) > 0.03
  const spots = kit.scatter({ radius: [0.37, 0.22] }, lite ? 150 : 300, 0.018, kit.random(2)).filter(clear)
  const grass = kit.grass({ at: ground.lift(spots), height: 0.035 })
  const daisies = kit.flowers({ kind: 'daisy', at: ground.lift([[-0.3, 0.06], [-0.25, 0.11], [-0.33, 0.0], [0.19, 0.17], [-0.05, -0.17]]), size: 0.04, height: 0.06 })
  const tulips = kit.flowers({ kind: 'tulip', at: ground.lift([[-0.16, 0.18], [-0.09, 0.21], [0.0, 0.22]]), colors: ['#e8557d', '#f08a4b'], height: 0.06 })
  const fireflies = kit.fireflies({ area: { radius: [0.36, 0.22] }, count: lite ? 20 : 40, height: [0.05, 0.32] })
  fireflies.level = 0
  const petals = kit.burst({ look: 'petal', colors: ['#ffd1dc', '#ffe9a8', '#ffffff'], count: 90 })
  const sparks = kit.burst({ look: 'spark', colors: ['#ffe28a', '#fff6d8'], count: 90 })
  island.add(grass, daisies, tulips, fireflies, petals, sparks)

  // --- 小鳥 -------------------------------------------------------------------

  const bird = kit.group()
  const body = kit.group()
  const wings = [-1, 1].map((side) => {
    const wing = kit.group()
    wing.position.set(side * 0.052, 0.075, -0.004)
    wing.add(ball(0.034, '#e79a35', [side * 0.004, -0.018, -0.008], [0.35, 0.95, 0.8]))
    body.add(wing)
    return { wing, side }
  })
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.028, 16), paint('#e2622b', 0.7))
  beak.position.set(0, 0.078, 0.066)
  beak.rotation.x = Math.PI / 2
  const lids = [-1, 1].map((side) => {
    const eye = kit.group()
    eye.position.set(side * 0.025, 0.09, 0.051)
    eye.add(ball(0.0085, '#2b2320', [0, 0, 0]), ball(0.003, '#ffffff', [side * 0.0025, 0.0035, 0.0075]))
    return eye
  })
  const cheeks = [-1, 1].map((side) => ball(0.009, '#f59b7c', [side * 0.041, 0.071, 0.042], [1, 0.7, 0.5]))
  const tail = ball(0.02, '#e79a35', [0, 0.055, -0.066], [0.8, 0.5, 1.2])
  tail.rotation.x = 0.6
  const feet = [-1, 1].map((side) => ball(0.013, '#e2622b', [side * 0.022, 0.006, 0.012], [0.9, 0.45, 1.3]))
  body.add(ball(0.062, '#f9c74f', [0, 0.068, 0], [1, 1.02, 0.95]), ball(0.044, '#fdf0c4', [0, 0.055, 0.025], [0.95, 0.95, 0.9]), beak, tail, ball(0.012, '#e79a35', [0, 0.133, 0], [0.6, 1.5, 0.6]), ...lids, ...cheeks)
  bird.add(body, ...feet, kit.contact(0.06))
  const HOME = [-0.06, 0.08]
  const NEAR_BUSH = [0.15, 0.0]
  const BEHIND_STUMP = [0.05, 0.0] // the way round, so the bird never walks through the stump
  const home = stand(bird, ...HOME, 99, 1.05)

  // --- 藏起來的東西 -------------------------------------------------------------

  // A closed book is two halves on top of each other; opening swings the upper half over the spine.
  const [BW, BD, BH, BC] = [0.075, 0.1, 0.012, 0.003]
  const slab = (w, h, d, color, x, y, z = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paint(color))
    mesh.position.set(x, y, z)
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
  const half = (sign) => {
    const g = kit.group()
    g.add(slab(BW + 0.004, BC, BD + 0.008, '#d8344a', BW / 2 + 0.001, sign * (BH - BC / 2)), slab(BW, BH - BC, BD, '#fff4dc', BW / 2, (sign * (BH - BC)) / 2))
    for (let i = 0; i < 5; i++) g.add(slab(BW * (i === 4 ? 0.4 : 0.7), 0.0006, 0.004, '#b9a58a', BW * (i === 4 ? 0.36 : 0.5), 0.0001 * sign, -0.032 + i * 0.016))
    return g
  }
  const starShape = new THREE.Shape()
  for (let i = 0; i < 10; i++) {
    const [r, a] = [i % 2 ? 0.0095 : 0.022, (i * Math.PI) / 5 + Math.PI / 2]
    starShape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r)
  }
  const star = new THREE.Mesh(new THREE.ExtrudeGeometry(starShape, { depth: 0.002, bevelEnabled: false }), paint('#ffd25c'))
  star.rotation.x = -Math.PI / 2
  star.position.set(BW / 2, BH, 0)
  const book = kit.group()
  const lower = half(-1)
  const upper = half(1)
  upper.add(star)
  book.add(lower, upper)
  island.add(book)
  const setBook = (k) => {
    upper.rotation.z = k * Math.PI
    lower.position.x = upper.position.x = (-BW / 2) * (1 - k)
  }
  setBook(0)
  book.scale.setScalar(1e-4)
  const REST = [STUMP[0], stumpTop + BH, STUMP[1]]
  book.position.set(BUSH[0], 0.05, BUSH[1])
  const glow = kit.halo(0.13, '#ffdf8a', 0.9)
  glow.position.set(STUMP[0], stumpTop + 0.002, STUMP[1])
  glow.visible = false
  island.add(glow)

  // --- 蘋果與蝴蝶 ---------------------------------------------------------------

  const apple = kit.group()
  apple.add(ball(0.021, '#d93c35', [0, 0.02, 0], [1, 0.92, 1]), ball(0.007, '#5f9a3c', [0.007, 0.043, 0], [1.4, 0.4, 0.8]))
  apple.position.set(-0.28, 0.2, 0.01)
  apple.scale.setScalar(1e-4)
  island.add(apple)
  const appleFloor = ground(-0.28, 0.01)
  let appleTime = -1

  const wingShape = new THREE.Shape()
  wingShape.moveTo(0, -0.012)
  wingShape.bezierCurveTo(0.02, -0.034, 0.036, -0.012, 0.02, 0)
  wingShape.bezierCurveTo(0.046, 0.008, 0.034, 0.038, 0.014, 0.028)
  wingShape.quadraticCurveTo(0.004, 0.02, 0, 0.01)
  const wingGeometry = new THREE.ShapeGeometry(wingShape, 8).rotateX(-Math.PI / 2)
  const butterflies = ['#f7a6c1', '#8fd0f0', '#ffd166', '#c5a3f0', '#ff9f6e', '#a5e08f'].map((color, i) => {
    const g = kit.group()
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.8, side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.25 })
    const flaps = [1, -1].map((side) => {
      const mesh = new THREE.Mesh(wingGeometry, material)
      mesh.scale.x = side
      g.add(mesh)
      return mesh
    })
    g.add(ball(0.0035, '#4a3a35', [0, 0, 0], [1, 1, 5]))
    g.scale.setScalar(1e-4)
    island.add(g)
    return { g, flaps, i, from: null, born: 0 }
  })
  const release = (b, x, y, z, delay) => {
    b.from = [x, y, z]
    b.born = clock + delay
  }

  // --- 演出 -------------------------------------------------------------------

  let clock = 0
  let chapter = 0
  let wave = 0
  let hop = 0
  let bounce = 0 // a tap makes the bird jump without breaking the story that is playing
  let lookAt = null // null looks at the viewer
  let heading = 0
  let found = false
  let landed = false
  let bookOpen = 0
  let lit = 0

  const placeBird = ([x, z]) => {
    bird.position.set(x, ground(x, z), z)
    hop = 0
  }
  const goTo = async (cue, [x, z], seconds) => {
    const [fx, fz] = [bird.position.x, bird.position.z]
    lookAt = [x, z]
    const beats = Math.max(1, Math.round(seconds * 2.5))
    await cue.run(seconds, (k) => {
      const [nx, nz] = [mix(fx, x, k), mix(fz, z, k)]
      hop = Math.abs(Math.sin(k * Math.PI * beats))
      bird.position.set(nx, ground(nx, nz) + hop * 0.04, nz)
    })
    hop = 0
  }
  const flyBook = async (cue) => {
    const [x, y, z] = [book.position.x, book.position.y, book.position.z]
    const s = book.scale.x
    await cue.run(0.9, (k) => {
      const e = ease.inOut(k)
      book.position.set(mix(x, REST[0], e), mix(y, REST[1], e) + Math.sin(k * Math.PI) * 0.16, mix(z, REST[2], e))
      book.rotation.y = (1 - e) * -Math.PI * 2
      book.scale.setScalar(mix(s, 1, clamp(k * 3)) + 1e-4)
    })
    landed = true
    play(pop, { volume: 0.6 })
    sparks.fire(REST[0], REST[1] + 0.01, REST[2], 16, 0.3)
  }
  const reveal = async (cue) => {
    found = true
    say('草叢在動，裡面有東西！', 3.5)
    await goTo(cue, NEAR_BUSH, 1)
    lookAt = BUSH
    bush.jump = 1
    play(pop, { volume: 0.7 })
    petals.fire(BUSH[0], 0.12, BUSH[1], 24, 0.4)
    await cue(0.5)
    ribbon.visible = false
    lookAt = STUMP
    play(chime, { volume: 0.7 })
    await flyBook(cue)
    wave = 1.4
    await cue(1.6)
    next()
  }

  // --- 互動 -------------------------------------------------------------------

  onTap(bird, () => {
    wave = 1.4
    bounce = 1
    play(chirp, { volume: 0.6 })
  })
  onTap(bigTree.object, () => {
    bigTree.jump = 1
    petals.fire(-0.23, 0.26, -0.1, 14, 0.3)
    play(pop, { volume: 0.5 })
    if (chapter === 2 && !found) {
      if (appleTime < 0) appleTime = 0
      say('掉下一顆蘋果！不是這個。', 3)
    }
  })
  onTap(smallTree.object, () => {
    smallTree.jump = 1
    petals.fire(0.17, 0.2, -0.14, 14, 0.3)
    play(pop, { volume: 0.5 })
    if (chapter === 2 && !found) {
      if (!butterflies[0].from) release(butterflies[0], 0.17, 0.2, -0.1, 0)
      say('飛出一隻蝴蝶！不是這個。', 3)
    }
  })
  onTap(bush.object, () => {
    if (chapter === 2 && !found) return void kit.perform(reveal)
    bush.jump = 1
    play(pop, { volume: 0.5 })
  })
  onTap(book, () => {
    if (chapter !== 3 || bookOpen < 1) return
    sparks.fire(REST[0], REST[1] + 0.02, REST[2], 30, 0.5)
    for (const b of butterflies) b.born = Math.min(b.born, clock - 1)
    bounce = 1
    play(chime, { volume: 0.5 })
  })
  onTap(lawn, (p) => {
    const at = island.worldToLocal(root.localToWorld(p.clone()))
    petals.fire(at.x, at.y + 0.02, at.z, 10, 0.3)
    for (const f of [daisies, tulips]) f.poke(at.x, at.z)
  })

  // --- 每一格 -----------------------------------------------------------------

  const eye = new THREE.Vector3()
  return {
    tall: 0.45,

    update(dt, t) {
      clock += dt
      page.open = ease.inOut(clamp((clock - 0.2) / 1))
      island.position.y = mix(-0.3, 0, ease.out(clamp((clock - 0.3) / 1))) * fit
      grass.scale.y = Math.max(1e-3, ease.out(clamp((clock - 1.1) / 1)))
      daisies.grow(clamp((clock - 1.5) / 1.3))
      tulips.grow(clamp((clock - 1.8) / 1.3))
      for (const p of popups) {
        p.jump = Math.max(0, p.jump - dt * 1.6)
        const k = ease.back(clamp((clock - p.at) / 0.7)) * p.size
        const squash = Math.sin(p.jump * Math.PI * 3) * p.jump * 0.2
        p.object.scale.set(k * (1 - squash) + 1e-4, k * (1 + squash) + 1e-4, k * (1 - squash) + 1e-4)
      }

      // The bird: breath, blink, wings, and a head that finds the viewer.
      wave = Math.max(0, wave - dt)
      bounce = Math.max(0, bounce - dt / 0.55)
      const lift = Math.max(hop, Math.sin(bounce * Math.PI))
      const breath = Math.sin(t * 3) * 0.018
      body.scale.set(1 - breath * 0.6 - lift * 0.05, 1 + breath + lift * 0.08, 1 - breath * 0.6 - lift * 0.05)
      body.position.y = Math.sin(bounce * Math.PI) * 0.07
      feet.forEach((f) => (f.position.y = 0.006 + body.position.y))
      const flap = calm ? 0.2 : 0.5
      wings.forEach(({ wing, side }) => (wing.rotation.z = side * (0.12 + (wave > 0 ? 0.9 + Math.sin(t * 22) * flap : lift * 0.7))))
      const blink = t % 3.4 < 0.14 ? 0.12 : 1
      lids.forEach((l) => (l.scale.y = blink))
      tail.rotation.x = 0.6 + Math.sin(t * 3 - 0.8) * 0.08 + lift * 0.4
      if (lookAt) eye.set(lookAt[0], 0, lookAt[1])
      else island.worldToLocal(camera.getWorldPosition(eye))
      const want = Math.atan2(eye.x - bird.position.x, eye.z - bird.position.z)
      heading += Math.atan2(Math.sin(want - heading), Math.cos(want - heading)) * Math.min(1, dt * 9)
      bird.rotation.y = heading

      if (chapter === 2 && !found && !calm) thicket.rotation.z = Math.max(0, Math.sin(t * 1.6) - 0.75) * Math.sin(t * 26) * 0.16
      else thicket.rotation.z = 0

      // The apple drops, bounces twice and stays.
      if (appleTime >= 0) {
        appleTime += dt
        const s = appleTime
        const drop = 0.2 - 1.4 * s * s
        const T = Math.sqrt((0.2 - appleFloor) / 1.4)
        const u = clamp((s - T) / 0.5)
        apple.position.y = s < T ? drop : appleFloor + Math.abs(Math.sin(u * Math.PI * 2)) * 0.05 * (1 - u)
        apple.rotation.z = Math.min(s, T + 0.5) * 1.1 - (T + 0.5) * 1.1
        apple.scale.setScalar(clamp(s * 8) + 1e-4)
      }

      for (const b of butterflies) {
        if (!b.from) continue
        const age = clock - b.born
        if (age < 0) continue
        const k = ease.out(clamp(age / 2.2))
        const a = b.i * 1.047 + age * 0.55
        const [ox, oz] = [Math.cos(a) * (0.13 + b.i * 0.02), Math.sin(a) * (0.1 + b.i * 0.012)]
        b.g.position.set(mix(b.from[0], ox, k), mix(b.from[1], 0.24 + (b.i % 3) * 0.045 + Math.sin(age * 2 + b.i) * 0.015, k), mix(b.from[2], oz, k))
        b.g.rotation.y = -a + Math.PI
        b.g.scale.setScalar(clamp(age * 2) + 1e-4)
        const f = 0.5 + Math.sin(age * (calm ? 5 : 13) + b.i) * 0.65
        b.flaps[0].rotation.z = f
        b.flaps[1].rotation.z = -f
      }

      lit = Math.min(1, lit + (chapter === 3 ? dt * 0.4 : 0))
      fireflies.level = lit
      glow.visible = bookOpen > 0
      glow.scale.setScalar(bookOpen + 1e-4)
      setBook(bookOpen)
    },

    chapters: [
      {
        name: '小鳥醒來',
        text: ['卡片打開了，小鳥醒來了！', '點一點小鳥，跟牠打招呼。'],
        length: 8,
        enter() {
          chapter = 1
          kit.perform(async (cue) => {
            await cue(1.9)
            home.at = clock
            petals.fire(HOME[0], 0.08, HOME[1], 24, 0.4)
            play(chirp, { volume: 0.6 })
            await cue(0.8)
            wave = 1.8
          })
        },
      },
      {
        name: '藏起來的東西',
        text: ['小鳥說：有東西藏起來了！', '點點看大樹、小樹和草叢。', '線索是：一條紅色的緞帶。'],
        length: 15,
        enter() {
          chapter = 2
          home.at = Math.min(home.at, clock)
          placeBird(HOME)
          lookAt = null
          kit.perform(async (cue) => {
            await cue(2.5)
            await goTo(cue, [-0.16, 0.03], 1)
            lookAt = [-0.23, -0.1]
            await cue(2.5)
            await goTo(cue, [0.09, -0.04], 1.6)
            lookAt = [0.17, -0.14]
            await cue(2.5)
            await goTo(cue, HOME, 1)
            lookAt = null
            wave = 1
            await cue(3)
            if (!found) await reveal(cue)
          })
        },
      },
      {
        name: '打開它',
        text: ['找到了，是一本小書！', '翻開書，故事就飛出來了。', '去書架上，找一本你的書吧。'],
        length: 12,
        enter() {
          chapter = 3
          found = true
          ribbon.visible = false
          home.at = Math.min(home.at, clock)
          lookAt = STUMP
          kit.perform(async (cue) => {
            if (!landed) await flyBook(cue)
            if (bird.position.x > 0.02) await goTo(cue, BEHIND_STUMP, 0.5)
            await goTo(cue, [-0.07, 0.12], 0.9)
            lookAt = STUMP
            night(0.6, 3)
            await cue(0.8)
            play(chime, { volume: 0.7 })
            await cue.run(1, (k) => (bookOpen = ease.inOut(k)))
            sparks.fire(REST[0], REST[1] + 0.02, REST[2], 40, 0.5)
            butterflies.forEach((b, i) => b.from || release(b, REST[0], REST[1] + 0.02, REST[2], i * 0.35))
            await cue(3)
            lookAt = null
            wave = 1.8
            play(chirp, { volume: 0.6 })
          })
        },
      },
    ],
  }
}
