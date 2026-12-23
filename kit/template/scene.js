/**
 * 起始場景：紙面打開，長出一座小島，一隻小鳥出來打招呼。
 * 整個場景都是程式畫的，不需要任何模型檔。照著改成你的故事。
 *
 * 座標：圖片寬度是 1，原點在圖片中心，x 向右、y 離開紙面、z 向圖片下緣。
 */
export default async function (ctx) {
  const { THREE, root, card, kit, onTap, night } = ctx
  const { ease, clamp, mix } = kit

  // The island is designed for a square picture and shrinks on a flat one.
  const fit = Math.min(1, card.height)

  // --- 紙面與小島 -------------------------------------------------------------

  const page = kit.page({ hole: [0.42 * fit, 0.42 * fit], inside: '#6b4a32' })
  root.add(page)

  const island = kit.group()
  island.scale.setScalar(fit)
  root.add(island)

  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.4, 0.3, 0.16, 48),
    new THREE.MeshStandardMaterial({ color: '#8a6242', roughness: 1 }),
  )
  soil.position.y = -0.09
  const lawn = new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#7fb050', roughness: 1 }),
  )
  lawn.scale.y = 0.12
  lawn.position.y = -0.012
  soil.receiveShadow = lawn.receiveShadow = true
  island.add(soil, lawn)
  const ground = kit.terrain(lawn)

  // --- 植物 -------------------------------------------------------------------

  /** Everything here pops up on its own beat, `at` seconds after the page opens. */
  const popups = []
  const stand = (object, x, z, at, size = 1) => {
    object.position.set(x, ground(x, z), z)
    island.add(object)
    popups.push({ object, at, size, jump: 0 })
    return object
  }

  const trees = [
    stand(kit.tree({ height: 0.42, seed: 3 }), -0.2, -0.16, 1.5),
    stand(kit.tree({ height: 0.32, crown: 0.13, seed: 8 }), 0.21, -0.17, 1.7),
    stand(kit.bush({ crown: 0.09, seed: 5 }), 0.27, 0.05, 1.9),
  ]

  const grass = kit.grass({ at: ground.lift(kit.scatter({ radius: [0.36, 0.36] }, 360, 0.018, kit.random(2))), height: 0.045 })
  const daisies = kit.flowers({ kind: 'daisy', at: ground.lift([[-0.26, 0.1], [-0.2, 0.17], [-0.29, 0.02], [0.2, 0.2], [0.26, 0.15]]) })
  const tulips = kit.flowers({ kind: 'tulip', at: ground.lift([[-0.12, 0.27], [-0.05, 0.31], [0.12, 0.28]]), colors: ['#e8557d', '#f08a4b'] })
  const fireflies = kit.fireflies({ area: { radius: [0.34, 0.34] }, count: 40, height: [0.05, 0.4] })
  fireflies.level = 0
  const petals = kit.burst({ look: 'petal', colors: ['#ffd1dc', '#ffe9a8', '#ffffff'], count: 60 })
  island.add(grass, daisies, tulips, fireflies, petals)

  // --- 小鳥 -------------------------------------------------------------------

  const paint = (color, roughness = 0.8) => new THREE.MeshStandardMaterial({ color, roughness })
  const ball = (size, color, at, stretch = [1, 1, 1]) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(size, 28, 20), paint(color))
    mesh.position.set(...at)
    mesh.scale.set(...stretch)
    mesh.castShadow = true
    return mesh
  }

  const bird = kit.group()
  const figure = kit.group() // Jumps when tapped, wherever the story has the bird.
  const body = kit.group()
  const wings = [-1, 1].map((side) => {
    const wing = kit.group()
    wing.position.set(side * 0.052, 0.075, -0.004)
    wing.add(ball(0.034, '#e79a35', [side * 0.004, -0.018, -0.008], [0.35, 0.95, 0.8]))
    body.add(wing)
    return { wing, side }
  })
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.028, 16), paint('#e2622b', 0.6))
  beak.position.set(0, 0.078, 0.066)
  beak.rotation.x = Math.PI / 2
  const tuft = ball(0.012, '#e79a35', [0, 0.133, 0], [0.6, 1.5, 0.6])
  const eyes = [-1, 1].flatMap((side) => [
    ball(0.0085, '#2b2320', [side * 0.025, 0.09, 0.051]),
    ball(0.003, '#ffffff', [side * 0.0275, 0.0935, 0.0585]),
    ball(0.009, '#f59b7c', [side * 0.041, 0.071, 0.042], [1, 0.7, 0.5]),
  ])
  const feet = [-1, 1].map((side) => ball(0.013, '#e2622b', [side * 0.022, 0.006, 0.012], [0.9, 0.45, 1.3]))
  const round = eyes.map((eye) => eye.scale.y)
  body.add(ball(0.062, '#f9c74f', [0, 0.068, 0], [1, 1.02, 0.95]), ball(0.044, '#fdf0c4', [0, 0.055, 0.025], [0.95, 0.95, 0.9]), beak, tuft, ...eyes)
  figure.add(body, ...feet)
  bird.add(figure, kit.contact(0.06))
  stand(bird, 0, 0.1, 99, 1.35)
  const home = popups[popups.length - 1]

  let wave = 0
  let hop = 0
  let leap = 1
  /** Hops along a line, turning towards where it goes. */
  const goTo = (cue, x, z, seconds) => {
    const from = bird.position.clone()
    bird.rotation.y = Math.atan2(x - from.x, z - from.z)
    return cue.run(seconds, (k) => {
      const [nx, nz] = [mix(from.x, x, k), mix(from.z, z, k)]
      hop = Math.abs(Math.sin(k * Math.PI * Math.round(seconds * 2.5)))
      bird.position.set(nx, ground(nx, nz) + hop * 0.045, nz)
    })
  }

  // --- 互動 -------------------------------------------------------------------

  onTap(bird, () => {
    // Not kit.perform: a new performance would break off the one of the chapter.
    wave = 1.4
    leap = 0
  })
  trees.forEach((tree) => onTap(tree, () => {
    const p = popups.find((x) => x.object === tree)
    p.jump = 1
    petals.fire(tree.position.x, 0.28, tree.position.z, 16, 0.3)
  }))
  onTap(lawn, (p) => {
    const at = island.worldToLocal(root.localToWorld(p.clone()))
    petals.fire(at.x, at.y + 0.02, at.z, 12, 0.35)
    for (const f of [daisies, tulips]) f.poke(at.x, at.z)
  })

  // --- 每一格 -----------------------------------------------------------------

  let grown = 0
  return {
    tall: 0.6,

    update(dt, t) {
      grown += dt
      page.open = ease.inOut(clamp((grown - 0.4) / 1))
      island.position.y = mix(-0.3, 0, ease.out(clamp((grown - 0.5) / 1.1)))
      grass.scale.y = Math.max(1e-3, ease.out(clamp((grown - 1.3) / 1)))
      daisies.grow(clamp((grown - 1.8) / 1.4))
      tulips.grow(clamp((grown - 2.1) / 1.4))
      for (const p of popups) {
        p.jump = Math.max(0, p.jump - dt * 2)
        const k = ease.back(clamp((grown - p.at) / 0.7)) * p.size
        const squash = Math.sin(p.jump * Math.PI * 3) * p.jump * 0.2
        p.object.scale.set(k * (1 - squash) + 1e-4, k * (1 + squash) + 1e-4, k * (1 - squash) + 1e-4)
      }
      leap = Math.min(1, leap + dt / 0.55)
      figure.position.y = Math.sin(leap * Math.PI) * 0.1
      const lid = t % 3.4 < 0.13 ? 0.12 : 1
      eyes.forEach((eye, i) => i % 3 < 2 && (eye.scale.y = round[i] * lid))
      // Breathing, beating wings, and a squash whenever the feet touch the ground.
      wave = Math.max(0, wave - dt)
      const breath = Math.sin(t * 3) * 0.018
      body.scale.set(1 - breath * 0.6 - hop * 0.05, 1 + breath + hop * 0.08, 1 - breath * 0.6 - hop * 0.05)
      wings.forEach(({ wing, side }) => (wing.rotation.z = side * (0.12 + (wave > 0 ? 0.9 + Math.sin(t * 22) * 0.5 : hop * 0.7))))
    },

    chapters: [
      {
        name: '小島醒來',
        text: ['紙張打開了，裡面藏著一座小島。', '有一隻小鳥住在這裡。點牠一下，跟牠打招呼。'],
        length: 9,
        enter() {
          kit.perform(async (cue) => {
            await cue(2.6)
            home.at = grown
            petals.fire(0, 0.06, 0.1, 30, 0.45)
            await cue(0.8)
            wave = 1.6
          })
        },
      },
      {
        name: '晚安',
        text: ['天色暗下來，螢火蟲出來散步。', '小鳥跳回樹下，準備睡覺。'],
        length: 9,
        enter() {
          home.at = Math.min(home.at, grown)
          night(1, 3)
          kit.perform(async (cue) => {
            await goTo(cue, 0.1, 0.02, 1)
            await goTo(cue, -0.1, 0.05, 1.4)
            hop = 0
            const turned = bird.rotation.y
            await cue.run(0.4, (k) => (bird.rotation.y = mix(turned, 0.4, ease.inOut(k))))
            wave = 1
          })
        },
        update(dt) {
          fireflies.level = Math.min(1, fireflies.level + dt * 0.4)
        },
      },
    ],
  }
}
