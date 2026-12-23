/**
 * 貼牆的起始場景：海報打開一扇窗，窗台往外伸出來，貓頭鷹飛到觀眾面前。
 * 整個場景都是程式畫的，不需要任何模型檔。照著改成你的故事。
 *
 * 平台的座標不變（原點在圖片中心，寬度是 1，y 朝觀眾）。這裡用 `wall` 轉一次，
 * 之後 `wall` 裡面就是平常的站立世界：x 向右、y 沿著牆往上、z 朝觀眾。
 */
export default async function (ctx) {
  const { THREE, root, card, kit, onTap, night } = ctx
  const { ease, clamp, mix } = kit

  // Designed for a poster at least as tall as it is wide; shrinks on a flat one.
  const fit = Math.min(1, card.height)
  /** How far the ledge leans towards the visitor. Seen straight on, a level floor is only a line. */
  const TILT = 0.38

  // --- 窗 ---------------------------------------------------------------------

  const page = kit.page({ hole: [0.42 * fit, 0.4 * fit], inside: '#5d6f8f' })
  root.add(page)

  const wall = kit.group()
  wall.rotation.x = -Math.PI / 2
  wall.scale.setScalar(fit)
  root.add(wall)

  // The sky is a bowl: its rim comes forward to just behind the paper, so looking in from the side or
  // from below never shows its edge. It stays narrower than the poster, or it would stick out behind it.
  const bowl = new THREE.PlaneGeometry(0.94, 0.92, 36, 36)
  const at = bowl.getAttribute('position')
  const tint = new Float32Array(at.count * 3)
  const [low, high, mixed] = [new THREE.Color('#ffe3b3'), new THREE.Color('#7fb7d8'), new THREE.Color()]
  for (let i = 0; i < at.count; i++) {
    const [x, y] = [at.getX(i) / 0.47, at.getY(i) / 0.46]
    at.setZ(i, -0.3 + 0.28 * Math.max(Math.abs(x) ** 5, Math.abs(y) ** 5))
    mixed.lerpColors(low, high, clamp((y + 0.7) / 1.3)).toArray(tint, i * 3)
  }
  bowl.setAttribute('color', new THREE.BufferAttribute(tint, 3))
  bowl.computeVertexNormals()
  wall.add(new THREE.Mesh(bowl, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })))

  // --- 窗台 -------------------------------------------------------------------

  const ledge = kit.group()
  wall.add(ledge)
  const soil = new THREE.Mesh(
    new THREE.SphereGeometry(0.33, 48, 20, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#8a6242', roughness: 1 }),
  )
  soil.scale.set(1, 0.42, 0.72)
  const lawn = new THREE.Mesh(
    new THREE.SphereGeometry(0.335, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#7fb050', roughness: 1 }),
  )
  lawn.scale.set(1, 0.12, 0.72)
  soil.receiveShadow = lawn.receiveShadow = true
  ledge.add(soil, lawn)
  const ground = kit.terrain(lawn)

  const popups = []
  const stand = (object, x, z, when) => {
    object.position.set(x, ground(x, z), z)
    ledge.add(object)
    popups.push({ object, at: when, jump: 0 })
    return object
  }
  const tree = stand(kit.tree({ height: 0.38, crown: 0.13, seed: 3 }), -0.17, -0.04, 1.7)
  const bushes = [stand(kit.bush({ crown: 0.07, seed: 5 }), 0.22, -0.02, 1.9), stand(kit.bush({ crown: 0.055, seed: 9 }), 0.12, -0.12, 2)]
  const grass = kit.grass({ at: ground.lift(kit.scatter({ radius: [0.3, 0.21] }, 220, 0.018, kit.random(2))), height: 0.04 })
  const poppies = kit.flowers({ kind: 'poppy', at: ground.lift([[-0.24, 0.07], [-0.12, 0.18], [0.06, 0.2], [0.19, 0.12]]) })
  const fireflies = kit.fireflies({ area: { radius: [0.28, 0.2] }, count: 36, height: [0.05, 0.42] })
  fireflies.level = 0
  const leaves = kit.burst({ look: 'petal', colors: ['#8fbf5a', '#d9c36a', '#ffffff'], count: 60 })
  ledge.add(grass, poppies, fireflies, leaves)

  // --- 貓頭鷹 -----------------------------------------------------------------

  const ball = (size, color, [x, y, z], [sx, sy, sz] = [1, 1, 1]) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(size, 28, 20), new THREE.MeshStandardMaterial({ color, roughness: 0.85 }))
    mesh.position.set(x, y, z)
    mesh.scale.set(sx, sy, sz)
    mesh.castShadow = true
    return mesh
  }
  const owl = kit.group()
  const body = kit.group()
  const wings = [-1, 1].map((side) => {
    const wing = kit.group()
    wing.position.set(side * 0.05, 0.088, -0.006)
    wing.add(ball(0.045, '#8b5e3c', [side * 0.006, -0.036, -0.006], [0.32, 1, 0.72]))
    body.add(wing)
    return { wing, side }
  })
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.009, 0.024, 16), new THREE.MeshStandardMaterial({ color: '#f0a43a', roughness: 0.6 }))
  beak.position.set(0, 0.099, 0.066)
  beak.rotation.x = 2.5
  const lids = []
  for (const side of [-1, 1]) {
    const eye = kit.group()
    eye.position.set(side * 0.025, 0.112, 0.044)
    eye.add(ball(0.0125, '#2b2320', [0, 0, 0.011], [1, 1, 0.6]), ball(0.004, '#ffffff', [0.004, 0.005, 0.0185]))
    lids.push(eye)
    body.add(ball(0.027, '#fbeed2', [side * 0.025, 0.112, 0.036], [1, 1, 0.55]), eye, ball(0.014, '#8b5e3c', [side * 0.036, 0.155, 0.012], [0.6, 1.5, 0.6]), ball(0.012, '#f0a43a', [side * 0.022, 0.006, 0.03], [0.9, 0.5, 1.2]))
  }
  body.add(ball(0.06, '#a8744a', [0, 0.075, 0], [1, 1.25, 0.92]), ball(0.045, '#f0d9b0', [0, 0.06, 0.02], [0.95, 1.1, 0.9]), beak)
  owl.add(body)
  owl.scale.setScalar(1.25)
  ledge.add(owl)

  const PERCH = [0.03, 0.09]
  const home = new THREE.Vector3(PERCH[0], ground(...PERCH), PERCH[1])
  /** Behind the ledge, out of sight. */
  const hollow = new THREE.Vector3(0.05, -0.14, -0.26)
  owl.position.copy(hollow)
  owl.visible = false
  let flap = 0
  let hello = 0
  /** Flies along a curve and turns to where it goes. */
  const fly = (cue, points, seconds) => {
    const curve = new THREE.CatmullRomCurve3([owl.position.clone(), ...points.map((p) => (p.isVector3 ? p.clone() : new THREE.Vector3(...p)))])
    const before = new THREE.Vector3()
    return cue.run(seconds, (k) => {
      before.copy(owl.position)
      curve.getPointAt(ease.inOut(k), owl.position)
      const [dx, dz] = [owl.position.x - before.x, owl.position.z - before.z]
      // Always a little towards the visitor: the back of a bird tells nothing.
      owl.rotation.y += (Math.atan2(dx, Math.abs(dz) + 0.004) * 0.7 * (1 - k) - owl.rotation.y) * 0.2
      flap = 1 - ease.in(k) * 0.9
      if (k >= 1) flap = owl.rotation.y = 0
    })
  }

  // --- 互動 -------------------------------------------------------------------

  onTap(owl, () => (hello = 1.3))
  for (const plant of [tree, ...bushes]) onTap(plant, () => {
    popups.find((p) => p.object === plant).jump = 1
    leaves.fire(plant.position.x, plant === tree ? 0.28 : 0.1, plant.position.z, 14, 0.3)
  })
  onTap(lawn, (p) => {
    // The point arrives in the space of `root`.
    const spot = ledge.worldToLocal(root.localToWorld(p.clone()))
    poppies.poke(spot.x, spot.z)
    leaves.fire(spot.x, spot.y + 0.02, spot.z, 10, 0.3)
  })

  // --- 每一格 -----------------------------------------------------------------

  let grown = 0
  return {
    tall: 0.5,

    update(dt, t) {
      grown += dt
      page.open = ease.inOut(clamp((grown - 0.3) / 0.9))
      // Small and level it fits through the hole; it leans and grows once it is out.
      const out = ease.out(clamp((grown - 0.7) / 0.9))
      const lean = ease.inOut(clamp((grown - 1.1) / 0.7))
      ledge.position.set(0, -0.19, mix(-0.5, 0.1, out))
      ledge.scale.setScalar(mix(0.7, 1, lean))
      ledge.rotation.x = TILT * lean
      grass.scale.y = Math.max(1e-3, ease.out(clamp((grown - 1.5) / 0.9)))
      poppies.grow(clamp((grown - 2) / 1.2))
      for (const p of popups) {
        p.jump = Math.max(0, p.jump - dt * 2)
        const k = ease.back(clamp((grown - p.at) / 0.7))
        const squash = Math.sin(p.jump * Math.PI * 3) * p.jump * 0.16
        p.object.scale.set(k * (1 - squash) + 1e-4, k * (1 + squash) + 1e-4, k * (1 - squash) + 1e-4)
      }
      hello = Math.max(0, hello - dt)
      const breath = Math.sin(t * 2.6) * 0.015
      body.scale.set(1 - breath, 1 + breath, 1 - breath)
      body.rotation.z = Math.sin(hello * 5) * 0.16
      const beat = flap * (0.9 + Math.sin(t * 19) * 0.75) + (hello > 0 ? 0.6 + Math.sin(t * 20) * 0.35 : 0)
      wings.forEach(({ wing, side }) => (wing.rotation.z = side * (0.1 + beat)))
      for (const eye of lids) eye.scale.y = t % 3.7 < 0.13 ? 0.12 : 1
    },

    chapters: [
      {
        name: '窗戶打開',
        text: ['海報打開了一扇窗。', '貓頭鷹飛出來看你。點牠一下，跟牠打招呼。'],
        length: 9,
        enter() {
          kit.perform(async (cue) => {
            owl.visible = false
            owl.position.copy(hollow)
            await cue(2.3)
            owl.visible = true
            await fly(cue, [[-0.02, 0.3, 0.05], [0.12, 0.26, 0.2], home], 2)
            leaves.fire(home.x, home.y + 0.02, home.z, 16, 0.3)
            hello = 1.3
          })
        },
      },
      {
        name: '夜裡出門',
        text: ['天黑了，貓頭鷹才要開始上班。', '牠繞了一圈，又回到窗台。'],
        length: 10,
        enter() {
          owl.visible = true
          owl.position.copy(home)
          owl.rotation.y = 0
          night(1, 3)
          kit.perform(async (cue) => {
            await cue(2.4)
            await fly(cue, [[0.22, 0.24, 0.16], [0, 0.36, 0.26], [-0.2, 0.3, 0.2], [-0.06, 0.16, 0.16], home], 4)
            hello = 1.3
          })
        },
        update(dt) {
          fireflies.level = Math.min(1, fireflies.level + dt * 0.4)
        },
      },
    ],
  }
}
