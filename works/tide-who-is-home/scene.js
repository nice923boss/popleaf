/**
 * A slice of tidal flat grows out of a poster on the wall. Four chapters: the tide goes out, the
 * mudskipper's outing, the fiddler crab's outing, the tide comes back.
 *
 * Everything lives in `stage`: x right, y up along the wall (leaning towards the visitor, so the top
 * of the mud can be seen), z towards the visitor. Same units as the models in src/tide.py.
 */
export default async function (ctx) {
  const { THREE, root, assets, kit, onTap, play, say, night, calm, lite } = ctx
  const { ease, clamp, mix, smooth } = kit
  const TILT = 0.42

  const [mudGlb, fishGlb, crabGlb, treeGlb, snailGlb, sea] = await Promise.all([
    assets.glb('models/mud.glb'), assets.glb('models/skipper.glb'), assets.glb('models/crab.glb'),
    assets.glb('models/mangrove.glb'), assets.glb('models/snail.glb'), assets.texture('images/sea.jpg'),
  ])
  const [bubbling, splat, click] = await Promise.all(['bubbles', 'splat', 'click'].map((n) => assets.sound(`sounds/${n}.mp3`)))

  // --- 紙面、背景、泥灘 -----------------------------------------------------------

  const page = kit.page({ center: [0, 0.02], hole: [0.43, 0.395], inside: '#5b4a58' })
  root.add(page)

  const wall = kit.group()
  wall.rotation.x = -Math.PI / 2
  root.add(wall)

  sea.colorSpace = THREE.SRGBColorSpace
  // A bowl whose sides and top come forward to just behind the paper, inside the edge of the poster:
  // it fills the hole for a child who looks up or walks past, and never shows outside the poster.
  const bowl = new THREE.PlaneGeometry(0.97, 0.9, 40, 32)
  const [bend, paint] = [bowl.getAttribute('position'), bowl.getAttribute('uv')]
  for (let i = 0; i < bend.count; i++) {
    const [x, y] = [bend.getX(i), bend.getY(i)]
    paint.setXY(i, 0.5 + x / 1.7, (y + 0.45) / 1.077)
    bend.setZ(i, 0.39 * Math.max(Math.abs(x / 0.485) ** 5, clamp((y - 0.05) / 0.4) ** 4))
  }
  const painting = new THREE.Mesh(bowl, new THREE.MeshBasicMaterial({ map: sea, toneMapped: false }))
  painting.position.set(0, 0.225, -0.42)
  wall.add(painting)

  const stage = kit.group()
  wall.add(stage)

  const mud = mudGlb.scene
  mud.traverse((o) => o.isMesh && (o.receiveShadow = true))
  stage.add(mud)

  const DOOR = { fish: [-0.235, 0.17], crab: [0.235, 0.17] }
  const creek = (z) => 0.035 + 0.1 * Math.sin((z + 0.05) * 9)
  /** The top of the mud: the same formula as height() in src/tide.py. */
  const ground = (x, z) => {
    let y = 0.012 * Math.sin(x * 9 + z * 5) + 0.008 * Math.sin(x * 17 - z * 13) + 0.0022 * Math.sin(z * 95 + Math.sin(x * 14) * 2.2)
    y += 0.045 * clamp((Math.abs(x) - 0.27) / 0.18) ** 2
    y -= 0.062 * Math.exp(-(((x - creek(z)) / (0.05 + 0.018 * Math.max(-1, Math.min(1, z / 0.2)))) ** 4))
    for (const hx of [-0.235, 0.235]) y += 0.026 * Math.exp(-(((Math.hypot(x - hx, z - 0.165) - 0.075) / 0.03) ** 2))
    return y - 0.024 * Math.exp(-((((x + 0.215) / 0.085) ** 2 + ((z + 0.045) / 0.055) ** 2) ** 2))
  }

  // --- 潮水 ---------------------------------------------------------------------

  const [HIGH, LOW] = [0.064, -0.026]
  const tide = { level: HIGH, from: HIGH, to: HIGH, k: 1, seconds: 1 }
  const [NX, NZ] = lite ? [56, 30] : [92, 52]
  const [WX, Z0, Z1] = [0.428, -0.352, 0.206]
  const count = (NX + 1) * (NZ + 1)
  const wet = {
    at: new Float32Array((count + (NX + 1) * 2) * 3), tint: new Float32Array((count + (NX + 1) * 2) * 4),
    floor: new Float32Array(count),
  }
  const faces = []
  for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) {
    const n = j * (NX + 1) + i
    const [x, z] = [mix(-WX, WX, i / NX), mix(Z0, Z1, j / NZ)]
    wet.at[n * 3] = x
    wet.at[n * 3 + 2] = z
    wet.floor[n] = ground(x, z)
    if (i < NX && j < NZ) faces.push(n, n + NX + 1, n + 1, n + 1, n + NX + 1, n + NX + 2)
  }
  for (let i = 0; i <= NX; i++) {
    const [a, b] = [count + i, count + NX + 1 + i]
    for (const n of [a, b]) {
      wet.at[n * 3] = mix(-WX, WX, i / NX)
      wet.at[n * 3 + 2] = Z1 + 0.001
    }
    if (i < NX) faces.push(a, b, a + 1, a + 1, b, b + 1)
  }
  const waterShape = new THREE.BufferGeometry()
  waterShape.setAttribute('position', new THREE.BufferAttribute(wet.at, 3).setUsage(THREE.DynamicDrawUsage))
  waterShape.setAttribute('color', new THREE.BufferAttribute(wet.tint, 4).setUsage(THREE.DynamicDrawUsage))
  waterShape.setIndex(faces)
  const up = new Float32Array(wet.at.length)
  for (let n = 0; n < up.length / 3; n++) up[n * 3 + (n < count ? 1 : 2)] = 1
  waterShape.setAttribute('normal', new THREE.BufferAttribute(up, 3))
  const water = new THREE.Mesh(waterShape, new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, depthWrite: false, roughness: 0.7, side: THREE.DoubleSide }))
  water.frustumCulled = false
  water.renderOrder = 3
  water.raycast = () => {}
  stage.add(water)

  const [shallow, deep, foam] = ['#8fd3c8', '#3f9db2', '#fffdf2'].map((c) => new THREE.Color(c))
  const flood = (t) => {
    const quiet = calm ? 0.3 : 1
    for (let n = 0; n < count; n++) {
      const [x, z] = [wet.at[n * 3], wet.at[n * 3 + 2]]
      const y = tide.level + quiet * (0.0034 * Math.sin(x * 21 + t * 1.7) + 0.003 * Math.sin(z * 30 - t * 2.3 + x * 8))
      const depth = y - wet.floor[n]
      const k = clamp(depth / 0.055)
      // Foam at the edge, and small painted ripples further out.
      const edge = clamp(1 - Math.abs(depth - 0.007) / 0.0065) * 0.85
      const crest = clamp((Math.sin(z * 74 + Math.sin(x * 13 + t * 0.6) * 2.4 - t * 1.4) - 0.86) * 7) * clamp(Math.sin(x * 23 + z * 41) * 2) * k * 0.7
      const f = Math.max(edge, crest)
      wet.at[n * 3 + 1] = y
      wet.tint[n * 4] = mix(mix(shallow.r, deep.r, k), foam.r, f)
      wet.tint[n * 4 + 1] = mix(mix(shallow.g, deep.g, k), foam.g, f)
      wet.tint[n * 4 + 2] = mix(mix(shallow.b, deep.b, k), foam.b, f)
      wet.tint[n * 4 + 3] = clamp(depth / 0.005) * mix(0.62, 0.8, Math.max(k, f))
    }
    for (let i = 0; i <= NX; i++) {
      const top = NZ * (NX + 1) + i
      const [a, b] = [count + i, count + NX + 1 + i]
      const y = wet.at[top * 3 + 1]
      wet.at[a * 3 + 1] = Math.max(y, wet.floor[top])
      wet.at[b * 3 + 1] = wet.floor[top] - 0.002
      for (const n of [a, b]) {
        wet.tint[n * 4] = n === a ? shallow.r : deep.r
        wet.tint[n * 4 + 1] = n === a ? shallow.g : deep.g
        wet.tint[n * 4 + 2] = n === a ? shallow.b : deep.b
        wet.tint[n * 4 + 3] = y > wet.floor[top] ? 0.72 : 0
      }
    }
    waterShape.attributes.position.needsUpdate = waterShape.attributes.color.needsUpdate = true
  }
  const flow = (to, seconds) => Object.assign(tide, { from: tide.level, to, k: 0, seconds })

  // --- 岸邊的植物與小東西 -----------------------------------------------------------

  const popups = []
  const pop = (object, x, z, at, size = 1, sink = 0) => {
    object.position.set(x, ground(x, z) - sink, z)
    object.traverse((o) => o.isMesh && (o.castShadow = true))
    stage.add(object)
    popups.push({ object, at, size })
    return object
  }
  const mangrove = (scale, seed) => {
    const tree = kit.group()
    const wood = seed === 1 ? treeGlb.scene : treeGlb.scene.clone()
    tree.add(wood)
    for (const [x, y, z, r, s] of [[0, 0.45, 0, 0.13, 1], [-0.1, 0.41, 0.03, 0.095, 2], [0.1, 0.42, 0.02, 0.1, 3]]) {
      const leaves = kit.bush({ crown: r, seed: seed * 7 + s, leaves: ['#1f6b57', '#3f9068', '#a9bd4f'] })
      leaves.position.set(x, y - r * 0.6, z)
      tree.add(leaves)
    }
    return { tree, scale }
  }
  const trees = [[-0.29, -0.235, 0.52, 1, 1.5], [0.325, -0.26, 0.45, 2, 1.8]].map(([x, z, scale, seed, at]) => pop(mangrove(scale, seed).tree, x, z, at, scale, 0.01))

  const scatter = kit.random(6)
  const tufts = []
  for (const [cx, cz, n] of [[-0.395, 0.02, 24], [0.4, -0.1, 24], [-0.36, -0.2, 12], [0.19, -0.31, 14]]) {
    for (let i = 0; i < n; i++) {
      const [x, z] = [cx + scatter.range(-0.028, 0.028), cz + scatter.range(-0.035, 0.035)]
      tufts.push([x, z, ground(x, z)])
    }
  }
  const reeds = kit.grass({ at: tufts, height: 0.11, colors: ['#3f7f55', '#7ea848', '#c9b64f'], seed: 4 })
  stage.add(reeds)

  const snail = pop(snailGlb.scene, -0.355, 0.145, 2.1, 0.62)
  snail.rotation.y = -0.5
  let twirl = 0

  // Pellets: the leftovers of the crab's dinner, and the crumbs around every door.
  const pelletShape = new THREE.IcosahedronGeometry(1, 2)
  const pellets = new THREE.InstancedMesh(pelletShape, new THREE.MeshStandardMaterial({ color: '#8a5f52', roughness: 1 }), 48)
  pellets.castShadow = true
  pellets.frustumCulled = false
  pellets.raycast = () => {}
  stage.add(pellets)
  const crumbs = []
  for (const hx of [-0.235, 0.235]) for (let i = 0; i < 12; i++) {
    const a = scatter.range(1.75, 4.55)
    const r = scatter.range(0.1, 0.135)
    crumbs.push({ x: hx + Math.cos(a) * r, z: 0.165 + Math.sin(a) * r * 0.9, size: scatter.range(0.005, 0.009), grown: 1 })
  }
  for (const c of crumbs) if (c.z > 0.19) c.z = 0.19
  const meal = []
  const spare = new THREE.Object3D()
  const drawPellets = () => {
    for (let i = 0; i < 48; i++) {
      const c = i < crumbs.length ? crumbs[i] : meal[i - crumbs.length]
      const k = c ? Math.max(1e-4, ease.back(clamp(c.grown)) * c.size) : 1e-4
      spare.position.set(c?.x ?? 0, c ? ground(c.x, c.z) + k * 0.6 : -0.2, c?.z ?? 0)
      spare.scale.setScalar(k)
      spare.updateMatrix()
      pellets.setMatrixAt(i, spare.matrix)
    }
    pellets.instanceMatrix.needsUpdate = true
  }

  // The plug the crab pulls over its door.
  const plug = new THREE.Mesh(new THREE.SphereGeometry(0.062, 28, 18), new THREE.MeshStandardMaterial({ color: '#8b6152', roughness: 1 }))
  plug.position.set(0.235, 0.012, 0.165)
  plug.scale.setScalar(1e-4)
  plug.castShadow = true
  stage.add(plug)

  const mudDrops = kit.burst({ look: 'spark', colors: ['#7a5548', '#a07a5e', '#5f4a55'], count: 120, size: 0.02, gravity: 1.6 })
  const drops = kit.burst({ look: 'spark', colors: ['#bfeae6', '#7cc3c0', '#ffffff'], count: 160, size: 0.02, gravity: 1.5 })
  stage.add(mudDrops, drops)

  // Bubbles are little balls that swell at a door and pop.
  const bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshStandardMaterial({ color: '#e9fbf7', roughness: 0.7, transparent: true, opacity: 0.72, depthWrite: false }), 30)
  bubbles.frustumCulled = false
  bubbles.renderOrder = 4
  bubbles.raycast = () => {}
  stage.add(bubbles)
  const foamBalls = Array.from({ length: 30 }, () => ({ x: 0, z: 0, age: 9, size: 0, wait: 0 }))
  let nextBall = 0
  const chance = kit.random(12)
  const bubble = ([x, z], n = 7) => {
    for (let i = 0; i < n; i++) {
      Object.assign(foamBalls[nextBall], { x: x + chance.range(-0.035, 0.035), z: z + chance.range(-0.03, 0.03), age: -i * 0.13, size: chance.range(0.008, 0.017) })
      nextBall = (nextBall + 1) % foamBalls.length
    }
    play(bubbling, { volume: 0.5 })
  }
  const drawBubbles = (dt) => {
    foamBalls.forEach((b, i) => {
      b.age += dt
      const k = clamp(b.age / 1.1)
      const alive = b.age > 0 && b.age < 1.1
      spare.position.set(b.x + Math.sin(b.age * 7 + i) * 0.004, Math.max(tide.level, 0) + 0.012 + k * 0.085, b.z)
      spare.scale.setScalar(alive ? b.size * ease.out(clamp(k * 3)) * (k > 0.9 ? 1.35 : 1) + 1e-4 : 1e-4)
      spare.updateMatrix()
      bubbles.setMatrixAt(i, spare.matrix)
    })
    bubbles.instanceMatrix.needsUpdate = true
  }

  // --- 角色 ---------------------------------------------------------------------

  /** One animal: a model, where it stands, and which clip it falls back to. */
  const animal = (glb, scale, rest) => {
    const object = kit.group()
    object.rotation.order = 'YXZ'
    object.add(glb.scene)
    glb.scene.traverse((o) => o.isMesh && (o.castShadow = true))
    const shadow = kit.contact(0.34, 0.5)
    object.add(shadow)
    stage.add(object)
    const me = {
      object, glb, scale, shadow, size: 1, yaw: 0, face: 0, pitch: 0, left: 0, resting: rest,
      put(x, y, z, size = 1) {
        object.position.set(x, y, z)
        me.size = size
        shadow.visible = y > -0.05
      },
      stand: (x, z) => me.put(x, ground(x, z), z),
      look(yaw, now) {
        me.face = yaw
        if (now) me.yaw = yaw
      },
      rest(clip, fade = 0.25) {
        me.resting = clip
        me.left = 0
        glb.play(clip, { fade, loop: true })
      },
      act(clip, speed = 1) {
        me.left = (glb.clips.find((c) => c.name === clip).duration - 0.12) / speed
        glb.play(clip, { fade: 0.12, loop: false, speed })
        return me.left
      },
      /** Moves along the mud; `sideways` animals keep facing the visitor. */
      async go(cue, x, z, seconds, { clip = 'walk', speed = 1, sideways = false, surge = 0 } = {}) {
        const [a, b] = [object.position.x, object.position.z]
        if (!sideways) {
          me.face = Math.atan2(x - a, z - b)
          await cue(0.3)
        }
        me.left = 0
        glb.play(clip, { fade: 0.15, loop: true, speed })
        await cue.run(seconds, (k) => {
          const s = k * seconds * speed
          const step = surge ? k - (Math.sin(s * Math.PI * 2) * surge) / (Math.PI * 2 * seconds * speed) : k
          me.stand(mix(a, x, clamp(step)), mix(b, z, clamp(step)))
        })
        me.rest(me.resting, 0.2)
      },
      step(dt) {
        if (me.left > 0 && (me.left -= dt) <= 0) me.rest(me.resting, 0.2)
        let d = (me.face - me.yaw) % (Math.PI * 2)
        if (d > Math.PI) d -= Math.PI * 2
        if (d < -Math.PI) d += Math.PI * 2
        me.yaw += d * Math.min(1, dt * 7)
        object.rotation.y = me.yaw
        object.rotation.x = me.pitch
        object.scale.setScalar(Math.max(1e-4, me.size * scale))
      },
    }
    me.rest(rest, 0)
    return me
  }

  const fish = animal(fishGlb, 0.36, 'idle')
  const crab = animal(crabGlb, 0.34, 'idle')
  // Small neighbours of the crab.
  const neighbours = await Promise.all([[-0.005, 0.125, 0.15], [-0.375, 0.055, 0.14], [0.065, -0.2, 0.12]].map(async ([x, z, scale], i) => {
    const one = animal(await assets.glb('models/crab.glb'), scale, 'idle')
    if (i === 1) one.glb.scene.scale.x = -1   // Some wave with the other claw.
    one.stand(x, z)
    one.size = 1e-4
    one.look([0.25, 0.4, 0][i], true)
    one.home = [x, z]
    one.out = 0
    return one
  }))
  let company = 0

  // How big each one is drawn in its room and in its doorway.
  const SMALL = { fish: 0.64, crab: 0.58 }
  const ROOM = { fish: [-0.222, -0.272, 0.185], crab: [0.215, -0.3, 0.18] }
  const inRoom = (who, name, yaw, clip) => {
    who.pitch = 0
    who.look(yaw, true)
    who.put(...ROOM[name], SMALL[name])
    who.rest(clip, 0)
  }
  /** From the room up through the tunnel, until the eyes look over the rim. */
  const climb = async (cue, who, name, seconds, peek) => {
    const [x, , z] = ROOM[name]
    const [dx, dz] = DOOR[name]
    const size = SMALL[name]
    const y = ROOM[name][1]
    who.look(0)
    await cue.run(seconds, (k) => {
      const e = ease.inOut(k)
      who.put(mix(x, dx, smooth(e, 0, 0.5)), mix(y, peek, e), mix(z, dz, e), size - 0.08 * Math.sin(e * Math.PI))
      who.pitch = name === 'fish' ? -1.2 * Math.sin(clamp(e * 1.05) * Math.PI) : 0
    })
    who.pitch = 0
  }
  /** Leaps out of the door (or into it, when `into` is set) in an arc. */
  const leap = async (cue, who, name, x, z, into) => {
    const [dx, dz] = DOOR[name]
    const a = who.object.position.clone()
    const s = who.size
    const [tx, ty, tz, ts] = into ? [dx, -0.1, dz, 0.5] : [x, ground(x, z), z, 1]
    await cue.run(0.62, (k) => {
      who.put(mix(a.x, tx, k), mix(a.y, ty, k) + Math.sin(k * Math.PI) * 0.17, mix(a.z, tz, k), mix(s, ts, into ? smooth(k, 0.3, 0.9) : ease.out(k)))
      who.pitch = who === fish ? Math.sin(k * Math.PI * 2) * -0.5 : 0
    })
    who.pitch = 0
    ;(into || tide.level > 0 ? drops : mudDrops).fire(tx, Math.max(ty, 0) + 0.02, tz, 16, 0.4)
    play(splat, { volume: 0.4 })
  }
  const settle = (who, name, yaw) => inRoom(who, name, yaw, 'hide')

  const shout = (who, clip, line) => {
    const p = who.object.position
    if (p.y < -0.12) {
      bubble(DOOR[who === fish ? 'fish' : 'crab'], 6)
      say(who === fish ? '噓，牠在泥洞裡休息。' : '叩叩叩，門關起來囉！', 2.5)
      return
    }
    if (who.left <= 0) who.act(clip)
    mudDrops.fire(p.x, p.y + 0.02, p.z, 14, 0.35)
    if (line) say(line, 2.5)
  }
  onTap(fish.object, () => {
    shout(fish, 'jump', '啪！尾巴一彈，跳好高！')
    play(splat, { volume: 0.5 })
  })
  onTap(crab.object, () => {
    shout(crab, 'wave', '大螯舉高高：「你好！」')
    play(click, { volume: 0.5 })
  })
  neighbours.forEach((n) => onTap(n.object, () => {
    n.act('wave', 1.2)
    play(click, { volume: 0.4, rate: 1.3 })
  }))
  onTap(snail, () => {
    twirl = 1
    say('小海螺也在慢慢散步。', 2.5)
  })
  trees.forEach((tree) => onTap(tree, () => {
    popups.find((p) => p.object === tree).shake = 1
    say('紅樹林的根，像高蹺站在泥裡。', 2.8)
  }))
  const spot = new THREE.Vector3()
  onTap(mud, (p) => {
    stage.worldToLocal(root.localToWorld(spot.copy(p)))
    for (const [name, door] of Object.entries(DOOR)) {
      const inHole = Math.abs(spot.x - door[0]) < 0.16 && spot.y < -0.14
      if (inHole || Math.hypot(spot.x - door[0], spot.z - door[1]) < 0.1) {
        bubble(door, 8)
        if (chapter === 0) say(name === 'fish' ? '咕嚕！洞裡有人醒著。' : '沙沙沙，誰在挖泥巴？', 2.5)
        return
      }
    }
    const under = tide.level > ground(spot.x, spot.z)
    ;(under ? drops : mudDrops).fire(spot.x, Math.max(spot.y, under ? tide.level : -1) + 0.01, spot.z, 14, 0.35)
    play(splat, { volume: 0.35 })
  })

  // --- 每一格 -------------------------------------------------------------------

  let chapter = 0
  let grown = 0
  const bed = -0.5
  inRoom(fish, 'fish', 0.7, 'hide')
  inRoom(crab, 'crab', 0, 'hide')
  flood(0)
  drawPellets()

  return {
    tall: 0.5,

    update(dt, t) {
      grown += dt
      page.open = ease.inOut(clamp((grown - 0.2) / 0.7))
      // Small and upright it fits through the hole; it grows and leans forward once it is out.
      const rise = ease.out(clamp((grown - 0.55) / 0.8))
      const settle = ease.inOut(clamp((grown - 0.95) / 0.7))
      stage.position.set(0, mix(-0.06, -0.03, settle), mix(bed, 0.085, rise))
      stage.scale.setScalar(mix(0.72, 1, settle))
      stage.rotation.x = mix(0, TILT, settle)

      if (tide.k < 1) {
        tide.k = Math.min(1, tide.k + dt / tide.seconds)
        tide.level = mix(tide.from, tide.to, ease.inOut(tide.k))
      }
      flood(t)

      reeds.scale.y = Math.max(1e-3, ease.out(clamp((grown - 1.4) / 1)))
      for (const p of popups) {
        p.shake = Math.max(0, (p.shake ?? 0) - dt * 1.4)
        const k = ease.back(clamp((grown - p.at) / 0.8)) * p.size
        const s = Math.sin(p.shake * Math.PI * 5) * p.shake * 0.1
        p.object.scale.set(k * (1 - s) + 1e-4, k * (1 + s) + 1e-4, k * (1 - s) + 1e-4)
      }
      twirl = Math.max(0, twirl - dt * 0.8)
      snail.rotation.y = -0.5 + ease.inOut(1 - twirl) * Math.PI * 2
      snail.position.x = -0.355 + Math.sin(t * 0.12) * 0.02

      fish.step(dt)
      crab.step(dt)
      for (const n of neighbours) {
        n.out += (company - n.out) * Math.min(1, dt * 2.5)
        n.size = Math.max(1e-4, n.out)
        n.object.position.y = ground(...n.home) - (1 - n.out) * 0.05
        n.object.visible = n.out > 0.02
        n.step(dt)
      }
      for (const m of meal) m.grown = Math.min(1, m.grown + dt * 3)
      drawPellets()
      drawBubbles(dt)
    },

    chapters: [
      {
        name: '潮水退了',
        text: ['嘩啦，海水慢慢退遠了。', '泥灘露出來，洞口咕嚕咕嚕冒泡泡。', '泥巴底下，有誰在等退潮？'],
        length: 14,
        enter() {
          chapter = 0
          kit.perform(async (cue) => {
            await cue(1.6)
            flow(LOW, 6)
            await cue(3.6)
            bubble(DOOR.fish)
            await cue(1.3)
            bubble(DOOR.crab)
            await cue(1.4)
            await climb(cue, fish, 'fish', 1.3, -0.045)
            fish.look(0.5)
            await cue(0.7)
            await climb(cue, crab, 'crab', 1.2, -0.07)
            crab.look(-0.4)
            await cue(0.9)
            fish.look(-0.3)
            bubble(DOOR.crab, 4)
          })
        },
      },
      {
        name: '溼溼滑滑的鄰居',
        text: ['彈塗魚出門了！牠是魚，卻會在泥上走。', '胸鰭當拐杖；身體溼溼的，皮膚能呼吸。', '左搖搖、右晃晃，牠在刮泥上的矽藻吃。', '豎起背鰭跳一跳：「看，我在這裡！」'],
        length: 21,
        enter() {
          chapter = 1
          flow(LOW, 1.5)
          company = 0
          crab.put(0.235, -0.07, 0.17, SMALL.crab)
          crab.look(-0.5)
          crab.rest('hide')
          fish.rest('idle')
          fish.look(0.3)
          fish.put(-0.235, -0.045, 0.17, SMALL.fish)
          kit.perform(async (cue) => {
            await cue(0.5)
            await leap(cue, fish, 'fish', -0.18, 0.06)
            await cue(0.5)
            await fish.go(cue, -0.02, 0.1, 2, { surge: 0.8 })
            fish.look(0.2)
            await cue(0.9)
            await fish.go(cue, -0.2, -0.035, 2, { surge: 0.8 })
            fish.look(0.75)
            await cue(0.35)
            fish.act('roll')
            await cue(0.45)
            drops.fire(-0.2, 0.01, -0.02, 34, 0.45)
            play(splat, { volume: 0.5 })
            await cue(0.6)
            drops.fire(-0.22, 0.01, -0.02, 26, 0.4)
            await cue(1)
            await fish.go(cue, -0.14, 0.05, 1, { surge: 0.8 })
            fish.look(0.35)
            fish.rest('graze')
            await cue(4.4)
            fish.rest('idle')
            fish.look(1.2)   // Side on, so the raised fins show.
            await cue(0.4)
            await cue(fish.act('flare'))
            await cue(fish.act('jump'))
            mudDrops.fire(-0.14, 0.02, 0.05, 22, 0.4)
            play(splat, { volume: 0.5 })
          })
        },
      },
      {
        name: '大螯揮一揮',
        text: ['招潮蟹橫著走出來。公蟹有一隻特大的螯！', '牠揮呀揮大螯，好像在招呼潮水。', '其實牠在說：「這是我家，歡迎來作客！」', '小螯挖泥送進嘴，吐出一顆顆小泥球。'],
        length: 21,
        enter() {
          chapter = 2
          flow(LOW, 1.5)
          fish.pitch = 0
          fish.stand(-0.185, 0.03)
          fish.size = 1
          fish.look(0.6)
          fish.rest('idle')
          crab.put(0.235, -0.07, 0.17, SMALL.crab)
          crab.look(0)
          crab.rest('idle')
          meal.length = 0
          kit.perform(async (cue) => {
            await cue(0.4)
            await leap(cue, crab, 'crab', 0.25, 0.06)
            await cue(0.2)
            await crab.go(cue, 0.31, 0.03, 0.9, { sideways: true })
            company = 1
            await crab.go(cue, 0.23, 0.04, 1.3, { sideways: true })
            await cue(0.3)
            for (let i = 0; i < 4; i++) {
              play(click, { volume: 0.4 })
              crab.act('wave')
              await cue(0.5)
              neighbours[i % 3].act('wave', 1.2)
              if (i === 2) fish.act('flare')
              await cue(1.75)
            }
            crab.rest('feed')
            for (let i = 0; i < 6; i++) {
              await cue(0.75)
              meal.push({ x: 0.15 + (i % 3) * 0.021, z: 0.118 + Math.floor(i / 3) * 0.022 + (i % 2) * 0.006, size: 0.0085 + (i % 2) * 0.0015, grown: 0 })
            }
            crab.rest('idle')
          })
        },
      },
      {
        name: '潮水回來了',
        text: ['嘩，潮水回來了，大家快回家！', '招潮蟹躲進洞，拉一團泥把門塞好。', '彈塗魚也溜進泥洞，等下一次退潮。', '走在木棧道上，找找看哪個洞有人在家？'],
        length: 20,
        enter() {
          chapter = 3
          company = 1
          fish.pitch = 0
          fish.stand(-0.185, 0.03)
          fish.size = 1
          fish.look(0.5)
          fish.rest('idle')
          crab.stand(0.23, 0.04)
          crab.size = 1
          crab.look(0)
          crab.rest('idle')
          plug.scale.setScalar(1e-4)
          night(0.3, 12)
          kit.perform(async (cue) => {
            flow(-0.004, 5)
            await cue(1.2)
            crab.act('wave', 1.3)
            await cue(1.8)
            company = 0
            await crab.go(cue, 0.24, 0.1, 0.8, { sideways: true })
            await leap(cue, crab, 'crab', 0, 0, true)
            await cue.run(0.6, (k) => crab.put(mix(0.235, ROOM.crab[0], k), mix(-0.1, ROOM.crab[1], ease.in(k)), mix(0.17, ROOM.crab[2], k), 0.52))
            settle(crab, 'crab', -0.35)
            play(splat, { volume: 0.4 })
            await cue.run(0.7, (k) => {
              plug.scale.set(ease.back(k) + 1e-4, ease.back(k) * 0.62 + 1e-4, ease.back(k) * 0.72 + 1e-4)
            })
            flow(HIGH, 8)
            fish.look(1.4)
            await cue(1.2)
            await fish.go(cue, -0.2, 0.08, 0.8, { surge: 0.8 })
            await leap(cue, fish, 'fish', 0, 0, true)
            await cue.run(0.7, (k) => {
              fish.pitch = 1.1 * Math.sin(k * Math.PI)
              fish.put(mix(-0.235, ROOM.fish[0], k), mix(-0.1, ROOM.fish[1], ease.in(k)), mix(0.17, ROOM.fish[2], k), mix(0.5, SMALL.fish, k))
            })
            settle(fish, 'fish', 0.8)
            await cue(2.5)
            bubble(DOOR.fish, 8)
            await cue(3.4)
            bubble(DOOR.fish, 5)
          })
        },
      },
    ],
  }
}
