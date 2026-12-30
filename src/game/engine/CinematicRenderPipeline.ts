import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import {
  ScreenSpaceRaymarchPass,
  VelocityBufferPass,
  VelocityMotionBlurPass,
} from './AdvancedRendering';

/**
 * The full-screen pipeline remains opt-in until it has passed cross-browser GPU
 * acceptance. Default rendering must use WebGLRenderer.render(scene, camera)
 * so an incompatible post-processing target cannot leave the game canvas black.
 */
export function shouldEnableCinematicPostProcessing(search: string, isSoftwareGl: boolean): boolean {
  if (isSoftwareGl) return false;
  return new URLSearchParams(search).get('cinematic') === '1';
}

/**
 * Cinematic WebGL post-processing chain.
 * Keeps SSR out of the WebGL path (it is not part of Three.js r188) and uses
 * supported environment probes for reflections instead.
 */
export class CinematicPostProcessing {
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly dofPass: BokehPass;
  private readonly vignettePass: ShaderPass;
  private readonly raymarchPass: ScreenSpaceRaymarchPass;
  private readonly velocityPass: VelocityBufferPass;
  private readonly motionBlurPass: VelocityMotionBlurPass;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number
  ) {
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    const perspectiveCamera = camera as THREE.PerspectiveCamera;
    this.raymarchPass = new ScreenSpaceRaymarchPass(scene, perspectiveCamera, width, height);
    this.composer.addPass(this.raymarchPass);
    this.velocityPass = new VelocityBufferPass(scene, perspectiveCamera, width, height);
    this.composer.addPass(this.velocityPass);
    this.motionBlurPass = new VelocityMotionBlurPass(this.velocityPass.velocityTarget.texture);
    this.composer.addPass(this.motionBlurPass);


    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, width), Math.max(1, height)),
      0.18,
      0.32,
      0.9
    );
    this.bloomPass.enabled = false;
    this.composer.addPass(this.bloomPass);

    // A restrained cinematic depth-of-field pass is reserved for ULTRA. It is
    // driven by the live camera focus distance and remains disabled on lower tiers.
    this.dofPass = new BokehPass(scene, camera, {
      focus: 8,
      aperture: 0.000025,
      maxblur: 0.0035,
    });
    this.dofPass.enabled = false;
    this.composer.addPass(this.dofPass);

    const vignetteMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uIntensity: { value: 0.18 },
        uGrain: { value: 0.008 },
        uContrast: { value: 1.06 },
        uSaturation: { value: 0.96 },
        uWarmth: { value: 0.012 },
        uTime: { value: 0 },
        uSunUv: { value: new THREE.Vector2(0.5, 0.5) },
        uSunShaftStrength: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uIntensity;
        uniform float uGrain;
        uniform float uContrast;
        uniform float uSaturation;
        uniform float uWarmth;
        uniform float uTime;
        uniform vec2 uSunUv;
        uniform float uSunShaftStrength;
        varying vec2 vUv;

        float hashNoise(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        void main() {
          vec4 color = texture2D(tDiffuse, vUv);
          float luminance = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
          vec3 graded = mix(vec3(luminance), color.rgb, uSaturation);
          graded = (graded - 0.5) * uContrast + 0.5;
          graded += vec3(uWarmth, uWarmth * 0.22, -uWarmth * 0.42);

          // Low-cost screen-space light scattering approximates soft sun shafts.
          // It samples only eight points and is disabled outside HIGH/ULTRA.
          vec2 sunRay = (uSunUv - vUv) * 0.72;
          vec3 scatter = vec3(0.0);
          float scatterDecay = 1.0;
          for (int tap = 0; tap < 8; tap++) {
            float t = float(tap + 1) / 8.0;
            vec2 sampleUv = clamp(vUv + sunRay * t, vec2(0.001), vec2(0.999));
            vec3 sampleColor = texture2D(tDiffuse, sampleUv).rgb;
            scatter += max(sampleColor - vec3(0.68), vec3(0.0)) * (scatterDecay * 0.18);
            scatterDecay *= 0.87;
          }
          graded += scatter * uSunShaftStrength;

          vec2 centered = vUv * 2.0 - 1.0;
          float falloff = smoothstep(0.28, 1.42, dot(centered, centered));
          float vignette = 1.0 - falloff * uIntensity;
          float grain = (hashNoise(gl_FragCoord.xy + uTime * 17.0) - 0.5) * uGrain;
          gl_FragColor = vec4(max(vec3(0.0), graded * vignette + grain), color.a);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    this.vignettePass = new ShaderPass(vignetteMaterial);
    this.composer.addPass(this.vignettePass);
    this.composer.addPass(new OutputPass());
    this.composer.setSize(Math.max(1, width), Math.max(1, height));
    this.composer.setPixelRatio(renderer.getPixelRatio());
  }

  setAtmosphere(fogColor: number, volumetricDensity: number, smokeDensity = 0): void {
    this.raymarchPass.setAtmosphere(fogColor, volumetricDensity, smokeDensity);
  }

  setSmokeSources(positions: readonly THREE.Vector3[]): void {
    this.raymarchPass.setSmokeSources(positions);
  }

  setSunDirection(direction: THREE.Vector3): void {
    this.raymarchPass.setSunDirection(direction);
  }

  setMotionBlurIntensity(intensity: number): void {
    this.motionBlurPass.setIntensity(intensity);
  }

  setSunPosition(u: number, v: number, intensity: number): void {
    const uniforms = this.vignettePass.uniforms;
    (uniforms.uSunUv.value as THREE.Vector2).set(
      THREE.MathUtils.clamp(u, -0.5, 1.5),
      THREE.MathUtils.clamp(v, -0.5, 1.5)
    );
    uniforms.uSunShaftStrength.value = THREE.MathUtils.clamp(intensity, 0, 0.12);
  }

  setLensFocus(distanceMeters: number): void {
    const uniforms = (this.dofPass as unknown as {
      uniforms: Record<string, { value: unknown }>;
    }).uniforms;
    const focus = uniforms?.focus;
    if (focus) focus.value = THREE.MathUtils.clamp(distanceMeters, 2.0, 100.0);
  }

  setQuality(preset: 'LOW' | 'MEDIUM' | 'HIGH' | 'ULTRA'): void {
    const uniforms = this.vignettePass.uniforms;
    this.dofPass.enabled = preset === 'ULTRA';
    this.raymarchPass.setQuality(preset);
    this.motionBlurPass.setQuality(preset);
    if (preset === 'LOW') {
      uniforms.uSunShaftStrength.value = 0;
      this.bloomPass.enabled = false;
      uniforms.uIntensity.value = 0.1;
      uniforms.uGrain.value = 0.0025;
      uniforms.uContrast.value = 1.015;
      uniforms.uSaturation.value = 0.99;
      uniforms.uWarmth.value = 0.006;
      return;
    }
    if (preset === 'MEDIUM') {
      this.bloomPass.enabled = false;
      uniforms.uSunShaftStrength.value = 0;
      uniforms.uIntensity.value = 0.14;
      uniforms.uGrain.value = 0.0035;
      uniforms.uContrast.value = 1.035;
      uniforms.uSaturation.value = 0.975;
      uniforms.uWarmth.value = 0.009;
      return;
    }

    this.bloomPass.enabled = true;
    uniforms.uSunShaftStrength.value = preset === 'ULTRA' ? 0.085 : 0.052;
    this.bloomPass.strength = preset === 'ULTRA' ? 0.25 : 0.18;
    this.bloomPass.radius = preset === 'ULTRA' ? 0.36 : 0.26;
    this.bloomPass.threshold = 0.9;
    uniforms.uIntensity.value = preset === 'ULTRA' ? 0.19 : 0.16;
    uniforms.uGrain.value = preset === 'ULTRA' ? 0.0045 : 0.0035;
    uniforms.uContrast.value = preset === 'ULTRA' ? 1.065 : 1.05;
    uniforms.uSaturation.value = preset === 'ULTRA' ? 0.95 : 0.96;
    uniforms.uWarmth.value = preset === 'ULTRA' ? 0.013 : 0.011;
  }

  setPixelRatio(pixelRatio: number): void {
    this.composer.setPixelRatio(Math.max(0.5, Math.min(2, pixelRatio)));
  }

  setSize(width: number, height: number): void {
    this.composer.setSize(Math.max(1, width), Math.max(1, height));
  }

  render(deltaSeconds: number): void {
    this.vignettePass.uniforms.uTime.value += Math.max(0, deltaSeconds);
    this.raymarchPass.setTime(this.vignettePass.uniforms.uTime.value);
    this.composer.render(deltaSeconds);
  }

  dispose(): void {
    this.raymarchPass.dispose();
    this.velocityPass.dispose();
    this.motionBlurPass.dispose();
    this.bloomPass.dispose();
    (this.dofPass as unknown as { dispose?: () => void }).dispose?.();
    (this.vignettePass.material as THREE.Material).dispose();
    this.composer.dispose();
  }
}

/**
 * Low-frequency dynamic cubemap capture for wet asphalt, glass and polished
 * metal. A PMREM-filtered cubemap gives physically based materials a live
 * neighbourhood reflection without relying on the removed WebGL SSRPass.
 */
export class DynamicReflectionProbe {
  private readonly cubeTarget: THREE.WebGLCubeRenderTarget;
  private readonly cubeCamera: THREE.CubeCamera;
  private readonly pmrem: THREE.PMREMGenerator;
  private filteredTarget: THREE.WebGLRenderTarget | null = null;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    resolution = 128
  ) {
    const size = Math.max(64, Math.min(256, resolution));
    this.cubeTarget = new THREE.WebGLCubeRenderTarget(size, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.cubeCamera = new THREE.CubeCamera(0.1, 240, this.cubeTarget);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileCubemapShader();
  }

  update(position: THREE.Vector3, excludedObject?: THREE.Object3D): void {
    const wasVisible = excludedObject?.visible;
    if (excludedObject) excludedObject.visible = false;
    try {
      this.cubeCamera.position.copy(position);
      this.cubeCamera.update(this.renderer, this.scene);
      const nextTarget = this.pmrem.fromCubemap(this.cubeTarget.texture);
      const previousTarget = this.filteredTarget;
      this.filteredTarget = nextTarget;
      this.scene.environment = nextTarget.texture;
      previousTarget?.dispose();
    } finally {
      if (excludedObject && typeof wasVisible === 'boolean') {
        excludedObject.visible = wasVisible;
      }
    }
  }

  dispose(fallbackEnvironment: THREE.Texture | null): void {
    this.scene.environment = fallbackEnvironment;
    this.filteredTarget?.dispose();
    this.filteredTarget = null;
    this.cubeTarget.dispose();
    this.pmrem.dispose();
  }
}
