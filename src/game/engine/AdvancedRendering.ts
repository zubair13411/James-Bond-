import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/** Depth-aware SSR ray marching plus a scene-depth-limited volumetric fog/smoke integration. */
export class ScreenSpaceRaymarchPass extends Pass {
  private readonly normalTarget: THREE.WebGLRenderTarget;
  private readonly normalMaterial: THREE.MeshNormalMaterial;
  private readonly noiseTexture: THREE.Data3DTexture;
  private readonly material: THREE.RawShaderMaterial;
  private readonly quad: FullScreenQuad;
  private width: number;
  private height: number;
  private resolutionScale = 0.5;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    width: number,
    height: number
  ) {
    super();
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.normalTarget = new THREE.WebGLRenderTarget(this.width, this.height, {
      format: THREE.RGBAFormat,
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.normalTarget.texture.colorSpace = THREE.NoColorSpace;
    this.normalTarget.depthTexture = new THREE.DepthTexture(this.width, this.height, THREE.UnsignedIntType);
    this.normalTarget.depthTexture.format = THREE.DepthFormat;
    this.normalTarget.depthTexture.minFilter = THREE.NearestFilter;
    this.normalTarget.depthTexture.magFilter = THREE.NearestFilter;
    this.normalMaterial = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });

    const noiseSize = 32;
    const noiseData = new Uint8Array(noiseSize * noiseSize * noiseSize);
    let seed = 0x6d2b79f5;
    for (let i = 0; i < noiseData.length; i++) {
      seed = Math.imul(seed ^ (seed >>> 15), seed | 1);
      seed ^= seed + Math.imul(seed ^ (seed >>> 7), seed | 61);
      noiseData[i] = (seed ^ (seed >>> 14)) & 255;
    }
    this.noiseTexture = new THREE.Data3DTexture(noiseData, noiseSize, noiseSize, noiseSize);
    this.noiseTexture.format = THREE.RedFormat;
    this.noiseTexture.type = THREE.UnsignedByteType;
    this.noiseTexture.minFilter = THREE.LinearFilter;
    this.noiseTexture.magFilter = THREE.LinearFilter;
    this.noiseTexture.wrapS = THREE.RepeatWrapping;
    this.noiseTexture.wrapT = THREE.RepeatWrapping;
    this.noiseTexture.wrapR = THREE.RepeatWrapping;
    this.noiseTexture.unpackAlignment = 1;
    this.noiseTexture.needsUpdate = true;

    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        tColor: { value: null },
        tNormal: { value: this.normalTarget.texture },
        tDepth: { value: this.normalTarget.depthTexture },
        tNoise: { value: this.noiseTexture },
        uProjection: { value: new THREE.Matrix4() },
        uProjectionInverse: { value: new THREE.Matrix4() },
        uCameraWorld: { value: new THREE.Matrix4() },
        uCameraPosition: { value: new THREE.Vector3() },
        uSunDirection: { value: new THREE.Vector3(0.2, 0.85, 0.35).normalize() },
        uFogColor: { value: new THREE.Color(0x707b88) },
        uFogDensity: { value: 0.0 },
        uSmokeDensity: { value: 0.0 },
        uFogEnabled: { value: 1.0 },
        uSsrEnabled: { value: 0.0 },
        uSsrStrength: { value: 0.34 },
        uMaxDistance: { value: 38.0 },
        uMaxSteps: { value: 24 },
        uTime: { value: 0.0 },
        uSmokeSources: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) },
        uSmokeSourceCount: { value: 0 },
      },
      vertexShader: `
        in vec3 position;
        in vec2 uv;
        out vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        precision highp int;
        // GLSL ES does not define a default precision for sampler3D.
        precision highp sampler3D;
        in vec2 vUv;
        out vec4 outColor;
        uniform sampler2D tColor;
        uniform sampler2D tNormal;
        uniform sampler2D tDepth;
        uniform sampler3D tNoise;
        uniform mat4 uProjection;
        uniform mat4 uProjectionInverse;
        uniform mat4 uCameraWorld;
        uniform vec3 uCameraPosition;
        uniform vec3 uSunDirection;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uSmokeDensity;
        uniform float uFogEnabled;
        uniform float uSsrEnabled;
        uniform float uSsrStrength;
        uniform float uMaxDistance;
        uniform int uMaxSteps;
        uniform float uTime;
        uniform vec4 uSmokeSources[16];
        uniform int uSmokeSourceCount;

        vec3 reconstructView(vec2 uv, float depth) {
          vec4 clip = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
          vec4 view = uProjectionInverse * clip;
          return view.xyz / max(abs(view.w), 0.000001) * sign(view.w);
        }

        float edgeConfidence(vec2 uv) {
          vec2 edge = min(uv, 1.0 - uv);
          return smoothstep(0.0, 0.075, min(edge.x, edge.y));
        }

        vec3 applyScreenSpaceReflection(vec3 baseColor, vec2 uv, float depth) {
          if (uSsrEnabled < 0.5 || depth >= 0.99999) return baseColor;
          vec3 viewPos = reconstructView(uv, depth);
          vec3 normal = normalize(texture(tNormal, uv).xyz * 2.0 - 1.0);
          if (length(normal) < 0.2) return baseColor;
          vec3 incident = normalize(viewPos);
          vec3 rayDir = normalize(reflect(incident, normal));
          vec3 rayOrigin = viewPos + normal * 0.055 + rayDir * 0.035;
          vec3 reflected = vec3(0.0);
          float confidence = 0.0;
          float rayDistance = 0.12;
          float hitDistance = uMaxDistance;

          for (int stepIndex = 0; stepIndex < 32; stepIndex++) {
            if (stepIndex >= uMaxSteps) break;
            rayDistance += 0.16 + float(stepIndex) * 0.045;
            if (rayDistance > uMaxDistance) break;
            vec3 rayPoint = rayOrigin + rayDir * rayDistance;
            vec4 clip = uProjection * vec4(rayPoint, 1.0);
            if (clip.w <= 0.0001) break;
            vec2 sampleUv = clip.xy / clip.w * 0.5 + 0.5;
            if (sampleUv.x <= 0.002 || sampleUv.x >= 0.998 ||
                sampleUv.y <= 0.002 || sampleUv.y >= 0.998) break;
            float sceneDepth = texture(tDepth, sampleUv).r;
            if (sceneDepth >= 0.99999) continue;
            vec3 scenePoint = reconstructView(sampleUv, sceneDepth);
            float separation = scenePoint.z - rayPoint.z;
            float thickness = 0.18 + rayDistance * 0.006;
            if (separation > 0.015 && separation < thickness) {
              reflected = texture(tColor, sampleUv).rgb;
              hitDistance = rayDistance;
              confidence = 1.0 - float(stepIndex) / max(float(uMaxSteps), 1.0);
              break;
            }
          }

          float ndotv = clamp(dot(normal, -incident), 0.0, 1.0);
          float fresnel = 0.12 + 0.88 * pow(1.0 - ndotv, 4.0);
          float distanceFade = 1.0 - smoothstep(uMaxDistance * 0.58, uMaxDistance, hitDistance);
          float strength = confidence * fresnel * distanceFade * edgeConfidence(uv) * uSsrStrength;
          return mix(baseColor, reflected, clamp(strength, 0.0, 0.78));
        }

        vec3 applyVolumetricAtmosphere(vec3 baseColor, vec2 uv, float depth) {
          if (uFogEnabled < 0.5 || (uFogDensity < 0.0001 && uSmokeSourceCount == 0)) return baseColor;
          vec3 viewEnd = depth >= 0.99999 ? reconstructView(uv, 0.999) : reconstructView(uv, depth);
          vec3 worldEnd = (uCameraWorld * vec4(viewEnd, 1.0)).xyz;
          vec3 ray = worldEnd - uCameraPosition;
          float sceneDistance = length(ray);
          float rayLength = min(sceneDistance, 92.0);
          if (rayLength < 0.05) return baseColor;
          vec3 direction = ray / max(sceneDistance, 0.0001);

          const int VOLUME_STEPS = 16;
          float stepLength = rayLength / float(VOLUME_STEPS);
          float transmittance = 1.0;
          vec3 inScattering = vec3(0.0);
          for (int i = 0; i < VOLUME_STEPS; i++) {
            float t = (float(i) + 0.5) / float(VOLUME_STEPS);
            vec3 sampleWorld = uCameraPosition + direction * (rayLength * t);
            vec3 noiseUv = sampleWorld * 0.017 + vec3(uTime * 0.006, -uTime * 0.003, uTime * 0.004);
            float noiseA = texture(tNoise, noiseUv).r;
            float noiseB = texture(tNoise, noiseUv * 1.91 + vec3(0.27, 0.13, 0.41)).r;
            float cloudNoise = mix(noiseA, noiseB, 0.35);
            float heightFalloff = exp(-max(sampleWorld.y, 0.0) * 0.025);
            float density = uFogDensity * (0.62 + cloudNoise * 0.76) * heightFalloff;
            for (int sourceIndex = 0; sourceIndex < 16; sourceIndex++) {
              if (sourceIndex >= uSmokeSourceCount) break;
              vec4 source = uSmokeSources[sourceIndex];
              float radius = max(source.w, 0.25);
              float distanceToSource = length(sampleWorld - source.xyz);
              density += exp(-(distanceToSource * distanceToSource) / (radius * radius)) * uSmokeDensity;
            }
            float segmentOpacity = 1.0 - exp(-density * stepLength);
            float sunPhase = 0.52 + 0.48 * pow(max(dot(-direction, normalize(uSunDirection)), 0.0), 5.0);
            inScattering += transmittance * segmentOpacity * uFogColor * sunPhase;
            transmittance *= (1.0 - segmentOpacity);
            if (transmittance < 0.025) break;
          }
          return baseColor * transmittance + inScattering;
        }

        void main() {
          vec4 sceneColor = texture(tColor, vUv);
          float depth = texture(tDepth, vUv).r;
          vec3 color = applyScreenSpaceReflection(sceneColor.rgb, vUv, depth);
          color = applyVolumetricAtmosphere(color, vUv, depth);
          outColor = vec4(color, sceneColor.a);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
    this.setSize(this.width, this.height);
  }

  setQuality(preset: 'LOW' | 'MEDIUM' | 'HIGH' | 'ULTRA'): void {
    const enabled = preset === 'HIGH' || preset === 'ULTRA';
    this.material.uniforms.uSsrEnabled.value = enabled ? 1 : 0;
    this.material.uniforms.uMaxSteps.value = preset === 'ULTRA' ? 32 : preset === 'HIGH' ? 22 : 0;
    this.material.uniforms.uSsrStrength.value = preset === 'ULTRA' ? 0.44 : 0.30;
    this.resolutionScale = preset === 'ULTRA' ? 0.85 : preset === 'HIGH' ? 0.66 : 0.5;
    this.normalTarget.setSize(
      Math.max(1, Math.round(this.width * this.resolutionScale)),
      Math.max(1, Math.round(this.height * this.resolutionScale))
    );
  }

  setAtmosphere(fogColor: number, density: number, smokeDensity = 0): void {
    (this.material.uniforms.uFogColor.value as THREE.Color).setHex(fogColor);
    this.material.uniforms.uFogDensity.value = THREE.MathUtils.clamp(density, 0, 0.04);
    this.material.uniforms.uSmokeDensity.value = THREE.MathUtils.clamp(smokeDensity, 0, 0.08);
  }

  setSmokeSources(positions: readonly THREE.Vector3[]): void {
    const values = this.material.uniforms.uSmokeSources.value as THREE.Vector4[];
    const count = Math.min(values.length, positions.length);
    for (let i = 0; i < values.length; i++) {
      if (i < count) values[i].set(positions[i].x, positions[i].y + 0.35, positions[i].z, 2.2);
      else values[i].set(0, -10000, 0, 0);
    }
    this.material.uniforms.uSmokeSourceCount.value = count;
  }

  setSunDirection(direction: THREE.Vector3): void {
    (this.material.uniforms.uSunDirection.value as THREE.Vector3).copy(direction).normalize();
  }

  setTime(seconds: number): void {
    this.material.uniforms.uTime.value = Math.max(0, seconds);
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const oldOverride = this.scene.overrideMaterial;
    const oldTarget = renderer.getRenderTarget();
    const oldClearColor = renderer.getClearColor(new THREE.Color());
    const oldClearAlpha = renderer.getClearAlpha();
    try {
      this.scene.overrideMaterial = this.normalMaterial;
      renderer.setRenderTarget(this.normalTarget);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, true);
      renderer.render(this.scene, this.camera);
    } finally {
      this.scene.overrideMaterial = oldOverride;
      renderer.setClearColor(oldClearColor, oldClearAlpha);
    }

    this.camera.updateMatrixWorld(true);
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
    this.material.uniforms.tColor.value = readBuffer.texture;
    this.material.uniforms.uProjection.value.copy(this.camera.projectionMatrix);
    this.material.uniforms.uProjectionInverse.value.copy(this.camera.projectionMatrixInverse);
    this.material.uniforms.uCameraWorld.value.copy(this.camera.matrixWorld);
    this.material.uniforms.uCameraPosition.value.setFromMatrixPosition(this.camera.matrixWorld);
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    if (this.clear) renderer.clear();
    this.quad.render(renderer);
    renderer.setRenderTarget(oldTarget);
  }

  setSize(width: number, height: number): void {
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.normalTarget.setSize(
      Math.max(1, Math.round(this.width * this.resolutionScale)),
      Math.max(1, Math.round(this.height * this.resolutionScale))
    );
  }

  dispose(): void {
    this.normalTarget.dispose();
    this.normalMaterial.dispose();
    this.noiseTexture.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}

/** Writes per-pixel current-minus-previous screen velocity, including skinning and instance transforms. */
export class VelocityBufferPass extends Pass {
  readonly velocityTarget: THREE.WebGLRenderTarget;
  private readonly material: THREE.RawShaderMaterial;
  private readonly previousWorld = new WeakMap<THREE.Object3D, THREE.Matrix4>();
  private readonly previousBones = new WeakMap<THREE.Skeleton, Float32Array>();
  private readonly currentViewProjection = new THREE.Matrix4();
  private readonly previousViewProjection = new THREE.Matrix4();
  private hasPreviousCamera = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    width: number,
    height: number
  ) {
    super();
    this.needsSwap = false;
    this.velocityTarget = new THREE.WebGLRenderTarget(Math.max(1, width), Math.max(1, height), {
      format: THREE.RGBAFormat,
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        uCurrentVP: { value: new THREE.Matrix4() },
        uPreviousVP: { value: new THREE.Matrix4() },
        uCurrentModel: { value: new THREE.Matrix4() },
        uPreviousModel: { value: new THREE.Matrix4() },
        uBindMatrix: { value: new THREE.Matrix4() },
        uBindMatrixInverse: { value: new THREE.Matrix4() },
        uSkinned: { value: 0 },
        uInstanced: { value: 0 },
        uValid: { value: 1 },
        uBoneCount: { value: 0 },
        uCurrentBones: { value: Array.from({ length: 32 }, () => new THREE.Matrix4()) },
        uPreviousBones: { value: Array.from({ length: 32 }, () => new THREE.Matrix4()) },
      },
      vertexShader: `
        in vec3 position;
        in vec4 skinIndex;
        in vec4 skinWeight;
        in mat4 instanceMatrix;
        uniform mat4 uCurrentVP;
        uniform mat4 uPreviousVP;
        uniform mat4 uCurrentModel;
        uniform mat4 uPreviousModel;
        uniform mat4 uBindMatrix;
        uniform mat4 uBindMatrixInverse;
        uniform float uSkinned;
        uniform float uInstanced;
        uniform float uValid;
        uniform int uBoneCount;
        uniform mat4 uCurrentBones[32];
        uniform mat4 uPreviousBones[32];
        out vec2 vVelocity;
        out float vValid;

        mat4 weightedBones(mat4 a, mat4 b, mat4 c, mat4 d, vec4 weights) {
          return a * weights.x + b * weights.y + c * weights.z + d * weights.w;
        }

        void main() {
          vec4 currentLocal = vec4(position, 1.0);
          vec4 previousLocal = currentLocal;
          if (uSkinned > 0.5 && uBoneCount > 0) {
            ivec4 indices = ivec4(clamp(skinIndex, vec4(0.0), vec4(float(uBoneCount - 1))));
            mat4 currentSkin = weightedBones(
              uCurrentBones[indices.x], uCurrentBones[indices.y],
              uCurrentBones[indices.z], uCurrentBones[indices.w], skinWeight
            );
            mat4 previousSkin = weightedBones(
              uPreviousBones[indices.x], uPreviousBones[indices.y],
              uPreviousBones[indices.z], uPreviousBones[indices.w], skinWeight
            );
            vec4 bindPosition = uBindMatrix * currentLocal;
            currentLocal = uBindMatrixInverse * currentSkin * bindPosition;
            previousLocal = uBindMatrixInverse * previousSkin * bindPosition;
          }
          if (uInstanced > 0.5) {
            currentLocal = instanceMatrix * currentLocal;
            previousLocal = instanceMatrix * previousLocal;
          }
          vec4 currentClip = uCurrentVP * uCurrentModel * currentLocal;
          vec4 previousClip = uPreviousVP * uPreviousModel * previousLocal;
          if (uValid < 0.5 || currentClip.w <= 0.0001 || previousClip.w <= 0.0001) {
            vVelocity = vec2(0.0);
            vValid = 0.0;
          } else {
            vVelocity = (currentClip.xy / currentClip.w - previousClip.xy / previousClip.w) * 0.5;
            vValid = 1.0;
          }
          gl_Position = currentClip;
        }
      `,
      fragmentShader: `
        precision highp float;
        in vec2 vVelocity;
        in float vValid;
        out vec4 outVelocity;
        void main() {
          if (vValid < 0.5) discard;
          outVelocity = vec4(vVelocity, clamp(length(vVelocity) * 48.0, 0.0, 1.0), 1.0);
        }
      `,
      depthTest: true,
      depthWrite: true,
      side: THREE.DoubleSide,
    });

  }

  render(renderer: THREE.WebGLRenderer): void {
    this.camera.updateMatrixWorld(true);
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
    this.currentViewProjection.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.material.uniforms.uCurrentVP.value.copy(this.currentViewProjection);
    this.material.uniforms.uPreviousVP.value.copy(
      this.hasPreviousCamera ? this.previousViewProjection : this.currentViewProjection
    );
    const oldOverride = this.scene.overrideMaterial;
    const oldTarget = renderer.getRenderTarget();
    const oldClearColor = renderer.getClearColor(new THREE.Color());
    const oldClearAlpha = renderer.getClearAlpha();
    const stagedWorld = new Map<THREE.Object3D, THREE.Matrix4>();
    const stagedBones = new Map<THREE.Skeleton, Float32Array>();
    const originalCallbacks = new Map<THREE.Object3D, THREE.Object3D['onBeforeRender']>();

    this.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const original = object.onBeforeRender;
      originalCallbacks.set(object, original);
      object.onBeforeRender = (activeRenderer, activeScene, activeCamera, geometry, material, group) => {
        original.call(object, activeRenderer, activeScene, activeCamera, geometry, material, group);
        const uniforms = this.material.uniforms;
        const previous = this.previousWorld.get(mesh);
        uniforms.uCurrentModel.value.copy(mesh.matrixWorld);
        uniforms.uPreviousModel.value.copy(previous ?? mesh.matrixWorld);
        uniforms.uValid.value = 1;
        uniforms.uInstanced.value = (mesh as THREE.InstancedMesh).isInstancedMesh ? 1 : 0;
        uniforms.uSkinned.value = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? 1 : 0;
        stagedWorld.set(mesh, mesh.matrixWorld.clone());

        const skinned = mesh as THREE.SkinnedMesh;
        if (skinned.isSkinnedMesh && skinned.skeleton) {
          const skeleton = skinned.skeleton;
          skeleton.update();
          uniforms.uBindMatrix.value.copy(skinned.bindMatrix);
          uniforms.uBindMatrixInverse.value.copy(skinned.bindMatrixInverse);
          const current = skeleton.boneMatrices;
          if (current) {
            const previousBoneData = this.previousBones.get(skeleton) ?? current;
            const boneCount = Math.min(32, skeleton.bones.length);
            uniforms.uBoneCount.value = boneCount;
            const currentUniforms = uniforms.uCurrentBones.value as THREE.Matrix4[];
            const previousUniforms = uniforms.uPreviousBones.value as THREE.Matrix4[];
            for (let i = 0; i < 32; i++) {
              if (i < boneCount) {
                currentUniforms[i].fromArray(current, i * 16);
                previousUniforms[i].fromArray(previousBoneData, i * 16);
              } else {
                currentUniforms[i].identity();
                previousUniforms[i].identity();
              }
            }
            if (!stagedBones.has(skeleton)) stagedBones.set(skeleton, current.slice());
          } else {
            uniforms.uBoneCount.value = 0;
          }
        } else {
          uniforms.uBoneCount.value = 0;
        }
      };
    });

    try {
      this.scene.overrideMaterial = this.material;
      renderer.setRenderTarget(this.velocityTarget);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, true);
      renderer.render(this.scene, this.camera);
    } finally {
      for (const [object, callback] of originalCallbacks) object.onBeforeRender = callback;
      this.scene.overrideMaterial = oldOverride;
      renderer.setClearColor(oldClearColor, oldClearAlpha);
      renderer.setRenderTarget(oldTarget);
    }
    for (const [object, matrix] of stagedWorld) this.previousWorld.set(object, matrix);
    for (const [skeleton, matrices] of stagedBones) this.previousBones.set(skeleton, matrices);
    this.previousViewProjection.copy(this.currentViewProjection);
    this.hasPreviousCamera = true;
  }

  setSize(width: number, height: number): void {
    this.velocityTarget.setSize(Math.max(1, width), Math.max(1, height));
  }

  dispose(): void {
    this.velocityTarget.dispose();
    this.material.dispose();
  }
}

/** Shutter-style blur integrates the velocity buffer; it does not accumulate old frames. */
export class VelocityMotionBlurPass extends Pass {
  private readonly material: THREE.RawShaderMaterial;
  private readonly quad: FullScreenQuad;

  constructor(velocityTexture: THREE.Texture) {
    super();
    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        tDiffuse: { value: null },
        tVelocity: { value: velocityTexture },
        uIntensity: { value: 0.0 },
        uSamples: { value: 8 },
      },
      vertexShader: `
        in vec3 position;
        in vec2 uv;
        out vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: `
        precision highp float;
        in vec2 vUv;
        out vec4 outColor;
        uniform sampler2D tDiffuse;
        uniform sampler2D tVelocity;
        uniform float uIntensity;
        uniform int uSamples;
        void main() {
          vec4 center = texture(tDiffuse, vUv);
          vec4 velocity = texture(tVelocity, vUv);
          if (uIntensity < 0.001 || length(velocity.xy) < 0.0005) {
            outColor = center;
            return;
          }
          vec2 blurVector = velocity.xy * clamp(uIntensity, 0.0, 1.0);
          vec3 accumulated = center.rgb;
          float totalWeight = 1.0;
          for (int i = 1; i <= 8; i++) {
            if (i > uSamples) break;
            float t = float(i) / float(uSamples);
            float weight = 1.0 - t * 0.38;
            vec2 offset = blurVector * (t - 0.5) * 1.9;
            accumulated += texture(tDiffuse, clamp(vUv + offset, vec2(0.001), vec2(0.999))).rgb * weight;
            accumulated += texture(tDiffuse, clamp(vUv - offset, vec2(0.001), vec2(0.999))).rgb * weight;
            totalWeight += weight * 2.0;
          }
          outColor = vec4(accumulated / totalWeight, center.a);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  setIntensity(value: number): void {
    this.material.uniforms.uIntensity.value = THREE.MathUtils.clamp(value, 0, 1);
  }

  setQuality(preset: 'LOW' | 'MEDIUM' | 'HIGH' | 'ULTRA'): void {
    this.material.uniforms.uSamples.value = preset === 'ULTRA' ? 8 : preset === 'HIGH' ? 6 : preset === 'MEDIUM' ? 4 : 0;
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    if (this.clear) renderer.clear();
    this.quad.render(renderer);
  }

  dispose(): void {
    this.material.dispose();
    this.quad.dispose();
  }
}

export function computeScreenVelocity(currentNdc: readonly [number, number], previousNdc: readonly [number, number]): [number, number] {
  return [
    (currentNdc[0] - previousNdc[0]) * 0.5,
    (currentNdc[1] - previousNdc[1]) * 0.5,
  ];
}
