/**
 * Little Red Riding Hood, retold: the wolf is only hungry.
 * Units: the picture is 1 wide, x to the right, y out of the page, z towards the bottom edge.
 */
const PATH = [[-0.20, 0.47], [-0.15, 0.33], [-0.03, 0.22], [0.05, 0.10], [0.03, -0.02], [0.10, -0.10], [0.185, -0.155]]
const POND = [0.285, 0.245]
const HOUSE = [0.235, -0.285]
const GIRL = 0.46
const WOLF = 0.44

export default async function ({ root, card, assets, kit, THREE, onTap, play, night, calm }) {
  const { ease, clamp, mix, smooth } = kit
  const [groundModel, houseModel, girlModel, wolfModel, bun, ...rest] = await Promise.all([
    assets.glb('models/ground.glb'), assets.glb('models/cottage.glb'), assets.glb('models/girl.glb'), assets.glb('models/wolf.glb'), assets.glb('models/bun.glb'),
    assets.glb('models/mushroom.glb'), assets.glb('models/mushroom.glb'), assets.glb('models/mushroom.glb'),
    assets.glb('models/butterfly.glb'), assets.glb('models/butterfly.glb'), assets.glb('models/butterfly.glb'),
  ])
  const mushrooms = rest.slice(0, 3).map((m) => m.scene)
  const names = ['day', 'evening', 'sneak', 'birds', 'crickets', 'pop', 'bubble', 'twinkle', 'chimes', 'paper', 'whoosh', 'boing', 'bell']
  // The sound files are licensed and not part of the repository: without them the scene plays silently.
  const sounds = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await assets.sound(`audio/${n}.mp3`).catch(() => null)])))
  const sound = (name, o) => sounds[name] ? play(sounds[name], o) : { stop() {} }
  const sfx = (name, volume = 0.6, o = {}) => sound(name, { volume, ...o })

  // The island rises out of the printed page.
  const page = kit.page({ center: [0, 0.01], hole: [0.44, 0.425], inside: '#3a2a1c' })
  const island = kit.group()
  const fit = Math.min(1, card.height)
  island.scale.setScalar(fit)
  root.add(page, island)
  island.add(groundModel.scene)
  const ground = kit.terrain(groundModel.scene)

  const pond = kit.water({ radius: [0.122, 0.106] })
  pond.position.set(POND[0], -0.006, POND[1])
  island.add(pond)

  // Things that pop up one after another. `s` is the final size, `at` the second they appear.
  const popups = []
  const stand = (object, x, z, { s = 1, at = 0, turn = 0, sink = 0 } = {}) => {
    object.position.set(x, ground(x, z) - sink, z)
    object.rotation.y = turn
    object.scale.setScalar(1e-4)
    island.add(object)
    popups.push({ object, s, at })
    return object
  }

  const TEAL = ['#1f5b57', '#3f9a88', '#a6dcc0']
  const MINT = ['#2a6a4c', '#5fae72', '#cdeb9b']
  const SUN = ['#3c7440', '#86b84e', '#eef08f']
  const trees = [
    stand(kit.tree({ height: 0.64, crown: 0.145, seed: 1, leaves: MINT }), -0.37, -0.16, { at: 1.5 }),
    stand(kit.tree({ height: 0.84, crown: 0.175, seed: 2, leaves: TEAL }), -0.23, -0.35, { at: 1.75 }),
    stand(kit.tree({ height: 0.74, crown: 0.160, seed: 3, leaves: SUN }), 0.01, -0.40, { at: 2.0 }),
    stand(kit.tree({ height: 0.56, crown: 0.130, seed: 5, leaves: TEAL }), 0.41, -0.20, { at: 2.25 }),
  ]
  stand(kit.bush({ crown: 0.075, seed: 4, leaves: MINT }), -0.43, 0.02, { at: 2.3 })
  stand(kit.bush({ crown: 0.060, seed: 7, leaves: SUN }), 0.44, 0.06, { at: 2.4 })
  stand(kit.bush({ crown: 0.055, seed: 9, leaves: TEAL }), 0.09, -0.33, { at: 2.4 })
  stand(kit.fern({ size: 0.12, seed: 2 }), -0.31, 0.29, { at: 2.5 })
  stand(kit.fern({ size: 0.10, seed: 3 }), 0.40, 0.11, { at: 2.55 })
  stand(kit.fern({ size: 0.11, seed: 5 }), -0.11, -0.29, { at: 2.6 })
  const house = stand(houseModel.scene, HOUSE[0], HOUSE[1], { s: 0.38, at: 2.1, turn: -0.12, sink: 0.004 })
  mushrooms.forEach((m, i) => stand(m, [-0.40, 0.33, -0.02][i], [0.17, 0.02, 0.385][i], { s: [0.19, 0.14, 0.12][i], at: 2.7 + i * 0.1, turn: i * 2.1 }))

  // Grass everywhere except on the path, in the pond and under the house.
  const trail = new THREE.CatmullRomCurve3(PATH.map(([x, z]) => new THREE.Vector3(x, 0, z))).getSpacedPoints(60)
  const free = (path, pool = 1.45) => ([x, z]) =>
    trail.every((p) => Math.hypot(p.x - x, p.z - z) > path) && Math.hypot((x - POND[0]) / 1.12, z - POND[1]) > 0.098 * pool * 0.9 && Math.hypot(x - HOUSE[0], z - HOUSE[1]) > 0.17
  const meadow = { radius: [0.44, 0.42] }
  const grass = kit.grass({ at: ground.lift(kit.scatter(meadow, 420, 0.018, kit.random(5)).filter(free(0.045))), height: 0.042, colors: ['#3f8a3f', '#7fb84a', '#d7ea7a'] })
  island.add(grass)
  const bed = (kind, count, colors, o) => {
    const at = ground.lift(kit.scatter(o.area ?? meadow, count, 0.05, kit.random(o.seed)).filter(free(0.06, 1.6)))
    const f = kit.flowers({ kind, at, colors, size: o.size ?? 0.04, height: o.height ?? 0.06, seed: o.seed })
    f.grow(0)
    island.add(f)
    return f
  }
  const flowers = [
    bed('daisy', 16, ['#ffffff', '#fff3c9'], { seed: 11 }),
    bed('poppy', 13, ['#e4502e', '#f0b72f'], { seed: 12 }),
    bed('tulip', 10, ['#f29bb2', '#f7c4cf'], { seed: 13, height: 0.075, area: { radius: [0.15, 0.13], center: [-0.24, 0.13] } }),
    bed('bell', 9, ['#6c7fd8', '#4f9fd6'], { seed: 14 }),
  ]

  const beams = kit.beams({ height: 1.25, width: 0.5, count: 4, strength: 0.22 })
  const motes = kit.dust({ area: { radius: [0.42, 0.4] }, count: 46, size: 0.012, height: [0.05, 0.6] })
  const flies = kit.fireflies({ area: { radius: [0.44, 0.42] }, count: 90, size: 0.034, height: [0.03, 0.62], color: '#ffe27a' })
  beams.level = motes.level = flies.level = 0
  const petals = kit.burst({ look: 'petal', colors: ['#f29bb2', '#ffffff', '#f0b72f', '#e4502e'] })
  const sparks = kit.burst({ look: 'spark', colors: ['#fff3b0', '#ffd45e', '#ffffff'] })
  const scraps = kit.burst({ look: 'paper', colors: ['#fbf6ea', '#e9dfc6', '#ffffff'] })
  island.add(beams, motes, flies, petals, sparks, scraps)

  // Characters.
  const girl = kit.actor(girlModel, { ground, scale: GIRL, stride: { walk: 0.44, skip: 0.396 } })
  const wolf = kit.actor(wolfModel, { ground, scale: WOLF, stride: { walk: 0.578, sneak: 0.466 } })
  const shades = [[girl, 0.075], [wolf, 0.095]].map(([who, r]) => {
    const shade = kit.contact(r, 0.4)
    shade.position.y = 0.004
    who.object.add(shade)
    island.add(who.object)
    who.object.visible = false
    return shade
  })
  // A soft ring under the wolf says "touch me" while the story waits for the bun.
  const ring = kit.halo(0.2, '#ffd45e', 0.9)
  ring.position.y = 0.04
  ring.visible = false
  wolf.object.add(ring)
  /** Springs a character up from the ground. */
  const appear = async (who, cue) => {
    const { x, y, z } = who.object.position
    who.object.visible = true
    sfx('pop', 0.7)
    sparks.fire(x, y + 0.05, z, 26, 0.5)
    await cue.run(0.75, (k) => {
      const s = ease.back(k)
      who.object.scale.set(mix(1.25, 1, k) * s + 1e-4, s + 1e-4, mix(1.25, 1, k) * s + 1e-4)
    })
  }
  const show = (who) => {
    who.object.visible = true
    who.object.scale.setScalar(1)
  }

  // Butterflies circle a place of their own and land on the girl's flowers.
  const butterflies = rest.slice(3).map((m, i) => {
    m.play('flap', { speed: 0.9 + i * 0.12 })
    m.scene.visible = false
    island.add(m.scene)
    return { o: m.scene, seed: i * 2.4, size: [0.030, 0.025, 0.022][i], home: new THREE.Vector3([-0.24, 0.12, 0.3][i], [0.24, 0.3, 0.2][i], [0.13, 0.05, 0.2][i]), aim: new THREE.Vector3(), out: 0 }
  })
  const flutter = (b, t, dt) => {
    const k = t * 0.55 + b.seed
    b.aim.set(b.home.x + Math.sin(k * 1.3) * 0.13, b.home.y + Math.sin(k * 2.9) * 0.05, b.home.z + Math.cos(k) * 0.11)
    const [dx, dz] = [b.aim.x - b.o.position.x, b.aim.z - b.o.position.z]
    b.o.position.lerp(b.aim, 1 - Math.exp(-dt * 3))
    b.o.rotation.set(-0.35, Math.atan2(dx, dz), Math.sin(k * 5) * 0.2)
    b.out = Math.min(1, b.out + dt)
    b.o.scale.setScalar(b.size * ease.back(b.out) + 1e-4)
  }

  // The bun travels from her hand to his mouth.
  bun.scene.visible = false
  island.add(bun.scene)
  const [here, spot] = [new THREE.Vector3(), new THREE.Vector3()]
  const bone = (model, name) => island.worldToLocal(model.scene.getObjectByName(name).getWorldPosition(spot))
  const hold = (model, name, y = 0) => {
    here.copy(bone(model, name))
    bun.scene.position.set(here.x, here.y + y, here.z)
  }
  let bunIn = null

  // Lights in the house.
  const lamp = houseModel.scene.getObjectByName('cottage').material
  const glow = new THREE.PointLight('#ffc46b', 0, 0.9, 1.6)
  glow.position.set(0.17, 0.2, -0.1)
  island.add(glow)
  // The fireflies light the faces from close in front; short range, so little of it lands on the table.
  const fill = new THREE.PointLight('#ffdcab', 0, 0.5, 1)
  fill.position.set(0.12, 0.26, 0.24)
  island.add(fill)
  let light = 0.35
  const setLight = (k) => {
    light = k
    lamp.emissiveIntensity = k * 2.2
    glow.intensity = k * k * 0.5
  }
  setLight(0.2)

  // Music follows the mood.
  let music = {}
  const tune = (name, volume = 0.4) => {
    if (music.name === name) return
    music.voice?.stop(1.2)
    music = { name, voice: sound(name, { volume, loop: true }) }
  }
  let air = {}
  const ambience = (name, volume) => {
    if (air.name === name) return
    air.voice?.stop(1.5)
    air = { name, voice: sound(name, { volume, loop: true }) }
  }

  let grown = 0
  const finish = () => {
    grown = 9
    page.open = 1
    show(girl)
  }
  let friends = false
  let waiting = false

  const share = () => kit.perform(async (cue) => {
    waiting = false
    friends = true
    tune('day')
    const face = wolf.object.position
    girl.turn([face.x, face.z + 0.26])
    girl.rest('offering')
    girl.act('offer')
    await cue(0.45)
    bun.scene.visible = true
    bunIn = [girlModel, 'hand_r', 0.02]
    sfx('bubble', 0.8)
    await cue.run(0.35, (k) => bun.scene.scale.setScalar(0.105 * ease.back(k) + 1e-4))
    await cue(0.9)
    const from = bun.scene.position.clone()
    bunIn = null
    girl.rest('idle')
    sfx('whoosh', 0.35)
    await cue.run(0.85, (k) => {
      const to = bone(wolfModel, 'jaw')
      bun.scene.position.lerpVectors(from, to, k)
      bun.scene.position.y += Math.sin(k * Math.PI) * 0.12
      bun.scene.rotation.y = k * 6
      if (k > 0.7) wolf.act('eat', { loop: true, fade: 0.15 })
    })
    for (let i = 0; i < 3; i++) {
      sfx('bubble', 0.6, { rate: 0.8 + i * 0.15 })
      bun.scene.scale.multiplyScalar(0.68)
      const mouth = bone(wolfModel, 'jaw')
      scraps.fire(mouth.x, mouth.y, mouth.z, 5, 0.25)
      await cue(0.42)
    }
    bun.scene.visible = false
    wolf.rest('happy')
    girl.act('joy', { loop: true })
    sfx('chimes', 0.5)
    const p = wolf.object.position
    petals.fire(p.x, p.y + 0.5, p.z, 50, 0.7)
    await cue(2.6)
    girl.rest('idle')
  })

  onTap(root, (p) => {
    const at = island.worldToLocal(root.localToWorld(p.clone()))
    if (waiting && Math.hypot(at.x - wolf.object.position.x, at.z - wolf.object.position.z) < 0.25) return share()
    if (Math.hypot((at.x - POND[0]) / 1.12, at.z - POND[1]) < 0.1 && at.y < 0.05) {
      pond.poke(at.x, at.z)
      sfx('bubble', 0.5, { rate: 0.7 })
      return
    }
    petals.fire(at.x, at.y + 0.03, at.z, 14, 0.4)
    flowers.forEach((f) => f.poke(at.x, at.z))
    sfx('twinkle', 0.25, { rate: 0.9 + Math.random() * 0.4 })
  })
  onTap(girl.object, () => {
    if (waiting) return share()
    if (girl.walking) return
    girl.act('joy')
    sfx('boing', 0.4, { rate: 1.3 })
  })
  onTap(wolf.object, () => {
    if (waiting) return share()
    if (!friends || wolf.walking) return
    wolf.act('hello')
    sfx('boing', 0.4, { rate: 0.8 })
  })
  onTap(house, () => {
    setLight(light > 0.5 ? 0.2 : 1)
    sfx('bell', 0.4)
  })
  mushrooms.forEach((m) => onTap(m, () => {
    popups.find((x) => x.object === m).jump = 1
    sfx('boing', 0.5, { rate: 1.5 })
  }))
  trees.forEach((tree) => onTap(tree, (p) => {
    popups.find((x) => x.object === tree).jump = 0.5
    const at = island.worldToLocal(root.localToWorld(p.clone()))
    petals.fire(at.x, at.y, at.z, 18, 0.3)
    sfx('twinkle', 0.2, { rate: 0.8 })
  }))

  return {
    tall: 0.92,
    update(dt, t) {
      // The page tears open, the island rises, and everything grows on it.
      grown += dt
      page.open = ease.inOut(clamp((grown - 0.7) / 1.1))
      page.shine = Math.max(page.shine - dt * 0.8, grown < 1.2 ? smooth(grown, 0, 0.7) : 0)
      const rise = ease.out(clamp((grown - 0.8) / 1.2))
      island.position.y = mix(-0.32, 0, rise)
      grass.scale.y = Math.max(1e-3, ease.out(clamp((grown - 1.6) / 1.2)))
      for (const p of popups) {
        p.jump = Math.max(0, (p.jump ?? 0) - dt * 2)
        const k = ease.back(clamp((grown - p.at) / 0.8))
        const squash = Math.sin(p.jump * Math.PI * 3) * p.jump * 0.25
        p.object.scale.set(p.s * k * (1 - squash) + 1e-4, p.s * k * (1 + squash) + 1e-4, p.s * k * (1 - squash) + 1e-4)
      }
      flowers.forEach((f, i) => f.grow(clamp((grown - 2.4 - i * 0.25) / 1.6)))
      for (const b of butterflies) if (b.o.visible) flutter(b, t, dt)
      if (bunIn) hold(...bunIn)
      ring.visible = waiting
      if (waiting) ring.scale.setScalar(1 + Math.sin(t * 4) * 0.18)
      shades.forEach((s) => (s.visible = grown > 2))
    },
    chapters: [
      {
        name: '出發', length: 11,
        text: ['森林邊，住著一個愛穿紅斗篷的小女孩。', '今天，小紅帽要帶點心去看外婆。'],
        enter() {
          sfx('chimes', 0.5)
          page.ripple(0, 0, 1)
          girl.stand(-0.10, 0.27, 0)
          kit.perform(async (cue) => {
            await cue(0.75)
            sfx('paper', 0.9)
            scraps.fire(0, 0.02, 0, 40, 0.7)
            page.ripple(0, 0, 1.4)
            await cue(0.6)
            ambience('birds', 0.35)
            tune('day')
            for (let i = 0; i < 5; i++) {
              sfx('pop', 0.35, { rate: 0.8 + i * 0.12 })
              await cue(0.25)
            }
            await cue(0.9)
            await appear(girl, cue)
            girl.act('hello')
            await cue(3.2)
            girl.act('look')
          })
        },
        update(dt) {
          beams.level = Math.min(1, beams.level + (grown > 2.5 ? dt * 0.6 : 0))
          motes.level = beams.level
        },
      },
      {
        name: '採花', length: 13,
        text: ['路邊開滿了花，蝴蝶也飛來了。', '「採一束送給外婆！」', '咦，樹後面好像有誰在看？'],
        enter() {
          finish()
          beams.level = motes.level = 1
          butterflies.forEach((b) => {
            b.o.visible = true
            b.o.position.copy(b.home)
          })
          wolf.stand(-0.20, -0.42, 0.35)
          kit.perform(async (cue) => {
            await cue(girl.go([[-0.14, 0.20], [-0.19, 0.12]], { clip: 'skip', speed: 0.17, then: -0.5 }))
            await cue(0.3)
            girl.act('pick')
            await cue(1.9)
            sfx('twinkle', 0.4)
            petals.fire(-0.21, 0.08, 0.18, 22, 0.35)
            await cue(2.0)
            // The wolf looks round the tree while she admires her flowers.
            tune('sneak', 0.35)
            wolf.rest('peek')
            show(wolf)
            await cue(wolf.go([[-0.12, -0.34], [-0.10, -0.21]], { clip: 'sneak', speed: 0.12, then: [-0.19, 0.12] }))
            girl.act('look')
          })
        },
      },
      {
        name: '遇見大野狼', length: 9,
        text: ['大野狼跳了出來！', '可是他的肚子咕嚕咕嚕叫，原來是餓壞了。', '點一下大野狼，把麵包分給他。'],
        enter() {
          finish()
          show(wolf)
          tune('sneak', 0.35)
          kit.perform(async (cue) => {
            const meet = cue(girl.go([[-0.06, 0.20], [0.09, 0.16]], { speed: 0.2, then: [-0.22, 0.34] }))
            await cue(wolf.go([[-0.14, -0.06], [-0.19, 0.07]], { speed: 0.2, then: [0.09, 0.27] }))
            wolf.rest('hungry')
            await meet
            girl.act('gasp')
            sfx('boing', 0.5, { rate: 0.7 })
            await cue(2.3)
            girl.rest('afraid')
            await cue(1.8)
            girl.rest('idle')
            waiting = true
          })
        },
        update(dt, t) {
          // Nobody has to find out how it works for the story to go on.
          if (waiting && t > 16) share()
        },
        leave() {
          waiting = false
          bunIn = null
          bun.scene.visible = false
        },
      },
      {
        name: '一起回家', length: 14,
        text: ['原來，大野狼只是想要一個朋友。', '天黑了，螢火蟲替他們照路。', '外婆家的燈亮著，今晚多了一位客人。'],
        enter() {
          finish()
          show(wolf)
          friends = true
          tune('evening', 0.45)
          ambience('crickets', 0.3)
          night(1, 4)
          girl.rest('idle')
          wolf.rest('idle')
          butterflies.forEach((b) => (b.o.visible = false))
          kit.perform(async (cue) => {
            const first = cue(girl.go([[0.08, 0.09], [0.13, 0.01]], { speed: 0.06, then: -0.1 }))
            await cue(1.2)
            const second = cue(wolf.go([[-0.11, 0.0], [-0.05, -0.05]], { speed: 0.08, then: 0.3 }))
            await cue(1.5)
            sfx('bell', 0.45)
            void cue.run(1.6, (k) => setLight(mix(0.2, 1, k)))
            await first
            await second
            girl.act('wave', { loop: true })
            wolf.act('hello')
            sfx('chimes', 0.45)
            sparks.fire(0.05, 0.5, -0.05, calm ? 16 : 46, 0.6)
            await cue(4)
            girl.rest('idle')
            wolf.rest('happy')
          })
        },
        update(dt) {
          beams.level = Math.max(0, beams.level - dt * 0.5)
          motes.level = beams.level
          flies.level = Math.min(1, flies.level + dt * 0.35)
          fill.intensity = flies.level * 0.5
        },
      },
    ],
    dispose() {
      music.voice?.stop(0.4)
      air.voice?.stop(0.4)
    },
  }
}
