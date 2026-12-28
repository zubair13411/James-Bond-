import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/**
 * Cinematic WebGL post-processing chain.
 * Keeps SSR out of the WebGL path (it is not part of Three.js r188) and uses
 * supported environment probes for reflections instead.
 */
export class CinematicPostProcessing {
  private readonly composer: EffectComposer;
  private readonly ssaoPass: SSAOPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly vignettePass: ShaderPass;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number
  ) {
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));

    this.ssaoPass = new SSAOPass(
      scene,
      camera,
      Math.max(1, width),
      Math.max(1, height)
    );
    this.ssaoPass.kernelRadius = 9;
    this.ssaoPass.minDistance = 0.001;
    this.ssaoPass.maxDistance = 0.12;
    this.ssaoPass.enabled = false;
    this.composer.addPass(this.ssaoPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, width), Math.max(1, height)),
      0.18,
      0.32,
      0.9
    );
    this.bloomPass.enabled = false;
    this.composer.addPass(this.bloomPass);

    const vignetteMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uIntensity: { value: 0.18 },
        uGrain: { value: 0.008 },
        uContrast: { value: 1.06 },
        uSaturation: { value: 0.96 },
        uWarmth: { value: 0.012 },
        uTime: { value: 0 },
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

  setQuality(preset: 'LOW' | 'MEDIUM' | 'HIGH' | 'ULTRA'): void {
    const uniforms = this.vignettePass.uniforms;
    this.ssaoPass.enabled = preset === 'HIGH' || preset === 'ULTRA';

    if (preset === 'LOW') {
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
      uniforms.uIntensity.value = 0.14;
      uniforms.uGrain.value = 0.0035;
      uniforms.uContrast.value = 1.035;
      uniforms.uSaturation.value = 0.975;
      uniforms.uWarmth.value = 0.009;
      return;
    }

    this.bloomPass.enabled = true;
    this.bloomPass.strength = preset === 'ULTRA' ? 0.25 : 0.18;
    this.bloomPass.radius = preset === 'ULTRA' ? 0.36 : 0.26;
    this.bloomPass.threshold = 0.9;
    this.ssaoPass.kernelRadius = preset === 'ULTRA' ? 11 : 8;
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
    const safeWidth = Math.max(1, width);
    const safeHeight = Math.max(1, height);
    this.composer.setSize(safeWidth, safeHeight);
    this.ssaoPass.setSize(safeWidth, safeHeight);
  }

  render(deltaSeconds: number): void {
    this.vignettePass.uniforms.uTime.value += Math.max(0, deltaSeconds);
    this.composer.render(deltaSeconds);
  }

  dispose(): void {
    this.ssaoPass.dispose();
    this.bloomPass.dispose();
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
