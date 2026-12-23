/** Still water with moving light lines and rings where it is touched. */
import { CircleGeometry, Color, Mesh, MeshStandardMaterial, Vector4, type ColorRepresentation } from 'three'

export interface WaterOptions {
  /** Half sizes of the pond. */
  radius?: [number, number]
  deep?: ColorRepresentation
  shallow?: ColorRepresentation
  /** Colour of the light lines and the rim. */
  foam?: ColorRepresentation
  opacity?: number
}

export interface Water extends Mesh {
  /** Starts rings at a point, in the space the water was placed in. */
  poke(x: number, z: number): void
}

const RINGS = 4

export function water(time: { value: number }, o: WaterOptions = {}): Water {
  const { radius = [0.1, 0.1], opacity = 0.9 } = o
  const rings = Array.from({ length: RINGS }, () => new Vector4(0, 0, -100, 0))
  const uniforms = {
    waterTime: time, waterRings: { value: rings },
    waterDeep: { value: new Color(o.deep ?? '#1f7f93') }, waterShallow: { value: new Color(o.shallow ?? '#7ed3cf') }, waterFoam: { value: new Color(o.foam ?? '#f3fff8') },
  }
  const material = new MeshStandardMaterial({ roughness: 0.12, metalness: 0, transparent: opacity < 1, opacity })
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 waterAt; varying vec2 waterOut;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nwaterAt = position.xz; waterOut = uv * 2.0 - 1.0;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 waterAt; varying vec2 waterOut;
        uniform float waterTime; uniform vec4 waterRings[${RINGS}]; uniform vec3 waterDeep, waterShallow, waterFoam;
        vec2 waterHash(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
        float waterCells(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          float a = 8.0, b = 8.0;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec2 g = vec2(x, y);
            vec2 q = g + .5 + .42 * sin(waterTime * .8 + 6.283 * waterHash(i + g)) - f;
            float d = dot(q, q);
            if (d < a) { b = a; a = d; } else if (d < b) b = d;
          }
          return sqrt(b) - sqrt(a);
        }
        float waterRing() {
          float sum = 0.0;
          for (int i = 0; i < ${RINGS}; i++) {
            float age = waterTime - waterRings[i].z;
            float d = distance(waterAt, waterRings[i].xy) - age * .06;
            sum += exp(-d * d * 60000.0) * max(0.0, 1.0 - age / 1.8) * step(0.0, age) + .5 * exp(-(d + .014) * (d + .014) * 60000.0) * max(0.0, 1.0 - age / 1.8) * step(.25, age);
          }
          return sum;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float edge = length(waterOut);
        float net = smoothstep(.085, .02, waterCells(waterAt * 34.0 + .25 * sin(waterTime * .5)));
        vec3 body = mix(waterDeep, waterShallow, smoothstep(.35, 1.0, edge));
        body = mix(body, waterFoam, net * (.28 + .22 * edge) + smoothstep(.93, .985, edge + .012 * sin(waterTime * 1.4 + waterOut.x * 9.0)) * .6);
        diffuseColor.rgb = mix(body, waterFoam, min(1.0, waterRing()));`)
  }
  material.customProgramCacheKey = () => 'popleaf-water'
  const mesh = new Mesh(new CircleGeometry(1, 56).rotateX(-Math.PI / 2).scale(radius[0], 1, radius[1]), material)
  mesh.receiveShadow = true
  let turn = 0
  return Object.assign(mesh, {
    poke(x: number, z: number) {
      rings[turn++ % RINGS].set(x - mesh.position.x, z - mesh.position.z, time.value, 0)
    },
  })
}
