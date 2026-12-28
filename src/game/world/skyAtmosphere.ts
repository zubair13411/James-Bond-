import * as THREE from 'three';
import type { AtmosphereParams } from './graphicsConfig';

export interface SkyDomeController {
  mesh: THREE.Mesh;
  update: (params: AtmosphereParams, elapsedSec: number, centerPos: THREE.Vector3) => void;
  dispose: () => void;
}

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uMidColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uCloudCoverage;
  uniform float uCloudDarkness;
  uniform float uNightFactor;
  uniform float uTime;

  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.05 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float elev = clamp(dir.y, 0.0, 1.0);

    vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.32, elev));
    col = mix(col, uTopColor, smoothstep(0.24, 0.92, elev));

    // Sun halo & disc scattering
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float sunVis = (1.0 - uCloudDarkness * 0.78) * (1.0 - uNightFactor * 0.85);
    col += uSunColor * pow(sunDot, 12.0) * 0.32 * sunVis;
    col += uSunColor * pow(sunDot, 220.0) * 1.15 * sunVis;

    // Subtle drifting overcast/cumulus clouds above horizon
    if (dir.y > 0.01) {
      vec2 cloudUv = dir.xz / (dir.y + 0.24) * 1.15 + vec2(uTime * 0.012, uTime * 0.005);
      float n = fbm(cloudUv);
      float thresh = mix(0.66, 0.22, uCloudCoverage);
      float cloudMask = smoothstep(thresh, thresh + 0.3, n) * smoothstep(0.01, 0.14, dir.y);
      vec3 cloudBase = mix(vec3(0.92, 0.94, 0.97), vec3(0.38, 0.42, 0.48), uCloudDarkness);
      cloudBase = mix(cloudBase, uSunColor, pow(sunDot, 4.0) * 0.32 * (1.0 - uNightFactor));
      cloudBase = mix(cloudBase, vec3(0.14, 0.18, 0.25), uNightFactor * 0.78);
      col = mix(col, cloudBase, cloudMask * mix(0.38, 0.76, uCloudCoverage));
    }

    // Subtle night starfield on clear nights
    if (uNightFactor > 0.35 && dir.y > 0.14) {
      vec2 starCell = floor(dir.xz / (dir.y + 0.1) * 90.0);
      float starRand = hash(starCell);
      if (starRand > 0.993) {
        float starFade = smoothstep(0.14, 0.48, dir.y) * (1.0 - uCloudCoverage * 0.9) * uNightFactor;
        col += vec3(0.85, 0.9, 1.0) * starFade * (starRand - 0.993) * 110.0;
      }
    }

    // Horizon haze blend so geometry at horizon matches FogExp2 seamlessly
    col = mix(uHorizonColor, col, smoothstep(0.0, 0.18, elev + 0.02));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createSkyDome(): SkyDomeController {
  const uniforms = {
    uTopColor: { value: new THREE.Color(0x222c4a) },
    uMidColor: { value: new THREE.Color(0x5c4f63) },
    uHorizonColor: { value: new THREE.Color(0x886f62) },
    uSunColor: { value: new THREE.Color(0xffb570) },
    uSunDir: { value: new THREE.Vector3(0.6, 0.25, 0.6).normalize() },
    uCloudCoverage: { value: 0.6 },
    uCloudDarkness: { value: 0.35 },
    uNightFactor: { value: 0.2 },
    uTime: { value: 0.0 },
  };

  const geo = new THREE.SphereGeometry(520, 28, 16);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'dynamic-sky-dome';
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;

  return {
    mesh,
    update(params: AtmosphereParams, elapsedSec: number, centerPos: THREE.Vector3) {
      uniforms.uTopColor.value.setHex(params.skyTopHex);
      uniforms.uMidColor.value.setHex(params.skyMidHex);
      uniforms.uHorizonColor.value.setHex(params.skyHorizonHex);
      uniforms.uSunColor.value.setHex(params.sunHex);
      uniforms.uSunDir.value
        .set(params.sunAzimuth * 1.0, Math.max(0.05, params.sunElevation), 0.58)
        .normalize();
      uniforms.uCloudCoverage.value = params.cloudCoverage;
      uniforms.uCloudDarkness.value = params.cloudDarkness;
      uniforms.uNightFactor.value = params.nightFactor;
      uniforms.uTime.value = elapsedSec;
      mesh.position.set(centerPos.x, 0, centerPos.z);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
