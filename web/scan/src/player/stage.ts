/** A table to look at scenes on without a camera. */
import {
  CanvasTexture, Color, CustomBlending, Group, Mesh, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, ShaderMaterial, Shape, ShapeGeometry, SphereGeometry, SRGBColorSpace,
  type Texture, BackSide, ExtrudeGeometry, Quaternion, Vector3,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { random } from '../kit/ease.ts'
import { NIGHT, type View } from './view.ts'

function paper(): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d') as CanvasRenderingContext2D
  g.fillStyle = '#f3ead8'
  g.fillRect(0, 0, 256, 256)
  const rand = random(5)
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rand() < 0.5 ? 'rgba(120,96,60,.05)' : 'rgba(255,255,255,.16)'
    g.fillRect(rand() * 256, rand() * 256, 1 + rand() * 2, 1)
  }
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.wrapS = t.wrapT = RepeatWrapping
  t.repeat.set(9, 9)
  return t
}

/** Lets the table melt into the background instead of ending in a line. */
function fade(): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d') as CanvasRenderingContext2D
  const r = g.createRadialGradient(128, 128, 18, 128, 128, 120)
  r.addColorStop(0, '#fff')
  r.addColorStop(1, '#000')
  g.fillStyle = r
  g.fillRect(0, 0, 256, 256)
  return new CanvasTexture(c)
}

function rounded(w: number, h: number, r: number) {
  const s = new Shape()
  const [x, y] = [w / 2, h / 2]
  s.moveTo(-x + r, -y).lineTo(x - r, -y).quadraticCurveTo(x, -y, x, -y + r).lineTo(x, y - r).quadraticCurveTo(x, y, x - r, y)
  s.lineTo(-x + r, y).quadraticCurveTo(-x, y, -x, y - r).lineTo(-x, -y + r).quadraticCurveTo(-x, -y, -x + r, -y)
  return s
}

export class Stage {
  private group = new Group()
  private card?: Group
  private controls: OrbitControls
  private paper = paper()
  private touched = false
  private turn = 0
  private tall = 0.8
  private depth = 1
  private far = 2

  constructor(private view: View, private wall: boolean) {
    const sky = new Mesh(
      new SphereGeometry(30, 24, 12),
      new ShaderMaterial({
        side: BackSide, depthWrite: false,
        uniforms: { night: view.picture.night, top: { value: new Color('#dfe9dc').convertLinearToSRGB() }, low: { value: new Color('#f8f1e3').convertLinearToSRGB() } },
        vertexShader: 'varying float up; void main() { up = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform vec3 top, low; uniform float night; varying float up; ${NIGHT} void main() { gl_FragColor = vec4(dusk(mix(low, top, smoothstep(-.1, .8, up)), night), 1.0); }`,
      }),
    )
    sky.renderOrder = -20
    const table = new Mesh(new PlaneGeometry(24, 24), new MeshStandardMaterial({ map: this.paper, alphaMap: fade(), blending: CustomBlending, roughness: 1 }))
    // Blended, yet drawn with the solid things: holes in the page must come after it.
    table.renderOrder = -16
    table.rotation.x = -Math.PI / 2
    table.position.y = -0.022
    table.receiveShadow = true
    this.group.add(sky, table)
    // A poster hangs upright: up the wall is towards the top of the picture. The controls keep the axis they start with.
    view.camera.up.set(0, wall ? 0 : 1, wall ? -1 : 0)
    this.controls = new OrbitControls(view.camera, view.canvas)
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, enablePan: false, minDistance: 0.9, maxDistance: 6, minPolarAngle: wall ? Math.PI * 0.2 : 0, maxPolarAngle: Math.PI * (wall ? 0.75 : 0.485) })
    if (wall) Object.assign(this.controls, this.side())
    this.controls.addEventListener('start', () => (this.touched = true))
    this.controls.enabled = false
  }

  /** Nobody looks from behind the wall. Angles around the wall's upright axis; straight in front is `front`. */
  private side() {
    const front = this.around(new Vector3(0, 1, 0))
    return { minAzimuthAngle: front - 1.2, maxAzimuthAngle: front + 1.2 }
  }

  /** The controls' own angle for a direction. */
  private around(direction: Vector3) {
    const turned = direction.clone().applyQuaternion(new Quaternion().setFromUnitVectors(this.view.camera.up, new Vector3(0, 1, 0)))
    return Math.atan2(turned.x, turned.z)
  }

  /** Shows the picture lying on the table; a blank sheet when it is not public. */
  setPicture(aspect: number, picture: Texture | null, tall = 0.8) {
    this.depth = aspect
    if (!this.touched) this.frame(tall)
    this.card?.removeFromParent()
    const card = new Group()
    const shape = rounded(1, aspect, 0.012)
    const body = new Mesh(new ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: false }), new MeshStandardMaterial({ color: '#fffaf0', roughness: 0.9 }))
    body.rotation.x = -Math.PI / 2
    body.position.y = -0.021
    body.castShadow = body.receiveShadow = true
    body.renderOrder = -15
    card.add(body)
    if (picture) {
      const map = picture.clone()
      map.colorSpace = SRGBColorSpace
      const face = new Mesh(new ShapeGeometry(shape), new MeshStandardMaterial({ map, roughness: 0.82 }))
      const [p, uv] = [face.geometry.getAttribute('position'), face.geometry.getAttribute('uv')]
      for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) + 0.5, p.getY(i) / aspect + 0.5)
      face.rotation.x = -Math.PI / 2
      face.receiveShadow = true
      face.renderOrder = -14
      card.add(face)
    }
    this.card = card
    this.group.add(card)
  }

  enter() {
    const { view, controls } = this
    view.scene.add(this.group)
    // Nothing from the camera is on screen here, so pages fall back to the picture itself.
    view.picture.map.value = null
    this.frame()
    controls.enabled = true
    this.touched = false
  }

  leave() {
    this.group.removeFromParent()
    this.controls.enabled = false
  }

  /** Fits a scene of this height between the buttons. */
  frame(tall = this.tall) {
    this.tall = tall
    const { camera, canvas } = this.view
    camera.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight)
    camera.fov = camera.aspect < 1 ? 46 : 36
    camera.updateProjectionMatrix()
    const from = this.wall ? new Vector3(0.3, 1, 0.12) : new Vector3(0.3, 0.52, 1)
    const middle = this.wall ? new Vector3(0, tall * 0.3, 0.05) : new Vector3(0, tall * 0.36, 0.06)
    const [x, z] = [0.56, this.depth / 2]
    const corners = [-x, x].flatMap((cx) => [new Vector3(cx, 0, -z), new Vector3(cx, 0, z), new Vector3(cx * 0.8, tall, -z * 0.6), new Vector3(cx * 0.6, tall, z * 0.2)])
    const p = new Vector3()
    // On its side a phone has its buttons at the right, so the scene may go lower.
    const low = canvas.clientHeight < 520 && camera.aspect > 1 ? -0.74 : -0.56
    for (let far = 1.1; far < 6; far += 0.05) {
      camera.position.copy(from).normalize().multiplyScalar(far).add(middle)
      camera.lookAt(middle)
      camera.updateMatrix()
      camera.updateMatrixWorld(true)
      if (corners.every((c) => (p.copy(c).project(camera), Math.abs(p.x) < 0.95 && p.y < 0.8 && p.y > low))) break
    }
    this.controls.target.copy(middle)
    this.far = camera.position.distanceTo(middle)
  }

  /** From where the viewer stands: `turn` to the right and `up` in degrees. On a wall 0, 0 is straight in front. */
  look(turn: number, up: number, near: number) {
    const { controls, view: { camera } } = this
    const [a, b] = [(turn * Math.PI) / 180, (up * Math.PI) / 180]
    const [side, high, front] = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)]
    camera.position.set(side, this.wall ? front : high, this.wall ? -high : front).multiplyScalar(this.far * near).add(controls.target)
    this.touched = true
    this.update(0)
  }

  resize() {
    if (!this.touched) return this.frame()
    const { camera, canvas } = this.view
    camera.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight)
    camera.fov = camera.aspect < 1 ? 46 : 36
    camera.updateProjectionMatrix()
  }

  update(dt: number) {
    if (!this.touched) {
      this.turn += dt
      this.controls.autoRotate = this.turn > 4
      this.controls.autoRotateSpeed = Math.sin(this.turn * 0.18) * 0.9
    } else {
      this.controls.autoRotate = false
    }
    const { camera } = this.view
    this.controls.update(dt)
    // The controls aim from the matrix, which still holds the place before this move.
    camera.updateMatrix()
    camera.lookAt(this.controls.target)
    camera.updateMatrix()
    camera.updateMatrixWorld(true)
  }
}

