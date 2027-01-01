import * as THREE from 'three';
import {
  createHumanRig,
  disposeHumanRig,
  updateHumanRigAnimation,
  type ArticulatedHuman,
} from '../world/models';

interface LoftSection {
  z: number;
  halfWidth: number;
  baseY: number;
  topY: number;
}

interface ExplodedPart {
  object: THREE.Object3D;
  basePosition: THREE.Vector3;
  baseRotation: THREE.Euler;
  offset: THREE.Vector3;
  rotationOffset: THREE.Euler;
}

export interface TitleHeroScene {
  root: THREE.Group;
  update(elapsedSeconds: number, deltaSeconds: number, scrollProgress: number, pointerX: number, pointerY: number): void;
  dispose(): void;
}

const BODY_RING: ReadonlyArray<readonly [number, number]> = [
  [-0.72, 0], [-0.92, 0.1], [-1, 0.34], [-0.98, 0.66],
  [-0.82, 0.91], [-0.48, 1], [0.48, 1], [0.82, 0.91],
  [0.98, 0.66], [1, 0.34], [0.92, 0.1], [0.72, 0],
];

function createLoftGeometry(sections: LoftSection[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  sections.forEach((section, row) => {
    BODY_RING.forEach(([nx, ny], column) => {
      positions.push(
        nx * section.halfWidth,
        section.baseY + (section.topY - section.baseY) * ny,
        section.z
      );
      uvs.push(column / (BODY_RING.length - 1), row / (sections.length - 1));
    });
  });

  for (let row = 0; row < sections.length - 1; row++) {
    for (let column = 0; column < BODY_RING.length; column++) {
      const next = (column + 1) % BODY_RING.length;
      const a = row * BODY_RING.length + column;
      const b = row * BODY_RING.length + next;
      const c = (row + 1) * BODY_RING.length + column;
      const d = (row + 1) * BODY_RING.length + next;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function addExplodedPart(
  root: THREE.Group,
  object: THREE.Object3D,
  offset: THREE.Vector3,
  rotationOffset = new THREE.Euler()
): void {
  root.add(object);
  object.userData.titleHeroPart = true;
  (root.userData.explodedParts as ExplodedPart[]).push({
    object,
    basePosition: object.position.clone(),
    baseRotation: object.rotation.clone(),
    offset,
    rotationOffset,
  });
}

function createWheel(
  x: number,
  z: number,
  rubber: THREE.Material,
  rim: THREE.Material,
  hub: THREE.Material
): THREE.Group {
  const wheel = new THREE.Group();
  wheel.position.set(x, 0.46, z);

  const tyre = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.43, 0.3, 28, 1), rubber);
  tyre.rotation.z = Math.PI / 2;
  tyre.castShadow = true;
  tyre.receiveShadow = true;
  wheel.add(tyre);

  const outerRim = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.035, 10, 28), rim);
  outerRim.rotation.y = Math.PI / 2;
  outerRim.position.x = x > 0 ? 0.156 : -0.156;
  wheel.add(outerRim);

  const centre = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.34, 18), hub);
  centre.rotation.z = Math.PI / 2;
  wheel.add(centre);

  const spokeGeometry = new THREE.BoxGeometry(0.026, 0.44, 0.035);
  for (let index = 0; index < 5; index++) {
    const spoke = new THREE.Mesh(spokeGeometry, rim);
    spoke.rotation.x = (index / 5) * Math.PI;
    spoke.rotation.z = Math.PI / 2;
    wheel.add(spoke);
  }
  return wheel;
}

function createDepthWordmark(): THREE.Mesh | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 768;
  const context = canvas.getContext('2d');
  if (!context) return null;

  context.clearRect(0, 0, canvas.width, canvas.height);
  context.textBaseline = 'middle';
  context.shadowColor = 'rgba(178, 194, 204, 0.26)';
  context.shadowBlur = 32;
  context.font = '500 258px "Cormorant Garamond", Georgia, serif';
  context.fillStyle = 'rgba(235, 237, 232, 0.54)';
  context.fillText('JAMES', 80, 250);
  context.font = '500 278px "Cormorant Garamond", Georgia, serif';
  context.fillStyle = 'rgba(188, 195, 197, 0.48)';
  context.fillText('BOND', 84, 555);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(10.2, 3.85), material);
  plane.name = 'depth-wordmark-behind-vehicle';
  plane.position.set(0.65, 3.45, -3.25);
  return plane;
}

function createSpyGrandTourer(): { root: THREE.Group; parts: ExplodedPart[] } {
  const root = new THREE.Group();
  root.name = 'title-hero-grand-tourer';
  root.userData.explodedParts = [] as ExplodedPart[];
  const parts = root.userData.explodedParts as ExplodedPart[];

  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x8b959c,
    metalness: 0.9,
    roughness: 0.18,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.65,
  });
  const panelMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xa3adb3,
    metalness: 0.88,
    roughness: 0.19,
    clearcoat: 1,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.7,
  });
  const glassMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x101820,
    metalness: 0.42,
    roughness: 0.12,
    transparent: true,
    opacity: 0.92,
    clearcoat: 1,
    envMapIntensity: 1.8,
  });
  const rubberMaterial = new THREE.MeshStandardMaterial({ color: 0x090b0d, roughness: 0.94 });
  const rimMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x9da5aa, metalness: 0.94, roughness: 0.2, clearcoat: 0.7,
  });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x11171d, metalness: 0.8, roughness: 0.3 });
  const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xf8e8c7, emissive: 0xf0d6a5, emissiveIntensity: 2.2, roughness: 0.18,
  });
  const tailLightMaterial = new THREE.MeshStandardMaterial({
    color: 0x7d1820, emissive: 0xff2835, emissiveIntensity: 1.25, roughness: 0.22,
  });
  const chromeMaterial = new THREE.MeshStandardMaterial({ color: 0xc0c5c7, metalness: 1, roughness: 0.18 });

  const bodyGeometry = createLoftGeometry([
    { z: -3.48, halfWidth: 0.7, baseY: 0.38, topY: 0.94 },
    { z: -3.22, halfWidth: 0.87, baseY: 0.38, topY: 1.02 },
    { z: -2.45, halfWidth: 0.98, baseY: 0.38, topY: 1.08 },
    { z: -1.35, halfWidth: 1.02, baseY: 0.38, topY: 1.06 },
    { z: 0.8, halfWidth: 1.01, baseY: 0.38, topY: 1.04 },
    { z: 2.1, halfWidth: 0.96, baseY: 0.38, topY: 1.03 },
    { z: 3.05, halfWidth: 0.88, baseY: 0.38, topY: 0.98 },
    { z: 3.42, halfWidth: 0.66, baseY: 0.4, topY: 0.91 },
  ]);
  const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
  body.name = 'grand-tourer-monocoque';
  body.castShadow = true;
  body.receiveShadow = true;
  root.add(body);

  const cabin = new THREE.Group();
  cabin.name = 'exploded-glasshouse';
  const glassGeometry = createLoftGeometry([
    { z: -1.94, halfWidth: 0.78, baseY: 0.98, topY: 1.04 },
    { z: -1.2, halfWidth: 0.75, baseY: 1.02, topY: 1.56 },
    { z: -0.45, halfWidth: 0.7, baseY: 1.04, topY: 1.82 },
    { z: 0.55, halfWidth: 0.7, baseY: 1.04, topY: 1.8 },
    { z: 1.36, halfWidth: 0.76, baseY: 1.02, topY: 1.48 },
    { z: 1.78, halfWidth: 0.82, baseY: 1.0, topY: 1.04 },
  ]);
  const glasshouse = new THREE.Mesh(glassGeometry, glassMaterial);
  glasshouse.name = 'panoramic-glasshouse';
  glasshouse.castShadow = true;
  cabin.add(glasshouse);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.045, 1.1), panelMaterial);
  roof.position.set(0, 1.82, 0.12);
  roof.name = 'floating-roof-panel';
  cabin.add(roof);
  addExplodedPart(root, cabin, new THREE.Vector3(0, 0.76, 0.03), new THREE.Euler(-0.025, 0, 0));

  const hood = new THREE.Group();
  hood.name = 'exploded-bonnet';
  const hoodMesh = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.045, 1.72), panelMaterial);
  hoodMesh.position.set(0, 1.045, -2.28);
  hoodMesh.scale.set(1, 1, 1.02);
  hoodMesh.castShadow = true;
  hood.add(hoodMesh);
  for (const side of [-1, 1]) {
    const crease = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.012, 1.26), chromeMaterial);
    crease.position.set(side * 0.48, 1.073, -2.28);
    hood.add(crease);
  }
  addExplodedPart(root, hood, new THREE.Vector3(0, 0.52, -0.16), new THREE.Euler(-0.055, 0, 0));

  const rearDeck = new THREE.Group();
  rearDeck.name = 'exploded-rear-deck';
  const deckPanel = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.055, 0.96), panelMaterial);
  deckPanel.position.set(0, 1.015, 2.45);
  deckPanel.castShadow = true;
  rearDeck.add(deckPanel);
  addExplodedPart(root, rearDeck, new THREE.Vector3(0, 0.42, 0.23));

  for (const side of [-1, 1]) {
    const door = new THREE.Group();
    door.name = side < 0 ? 'exploded-left-door' : 'exploded-right-door';
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.42, 1.52), bodyMaterial);
    panel.position.set(side * 0.995, 0.77, 0.15);
    panel.castShadow = true;
    door.add(panel);
    const window = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.31, 1.32), glassMaterial);
    window.position.set(side * 0.99, 1.11, 0.08);
    door.add(window);
    addExplodedPart(root, door, new THREE.Vector3(side * 0.64, 0.12, 0), new THREE.Euler(0, side * 0.06, side * -0.025));
  }

  for (const side of [-1, 1]) {
    for (const z of [-2.18, 2.1]) {
      const wheel = createWheel(side * 1.01, z, rubberMaterial, rimMaterial, darkMetal);
      wheel.name = `exploded-wheel-${side}-${z}`;
      addExplodedPart(
        root,
        wheel,
        new THREE.Vector3(side * 0.56, -0.08, z < 0 ? -0.06 : 0.06),
        new THREE.Euler(0, 0, side * 0.08)
      );
    }
  }

  const frontBumper = new THREE.Group();
  frontBumper.name = 'exploded-front-bumper';
  const bumperMesh = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.16, 0.2), darkMetal);
  bumperMesh.position.set(0, 0.49, -3.45);
  frontBumper.add(bumperMesh);
  const grille = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 16), darkMetal);
  grille.scale.set(1.05, 0.48, 0.09);
  grille.position.set(0, 0.72, -3.49);
  frontBumper.add(grille);
  const grilleLine = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.018, 8, 32), chromeMaterial);
  grilleLine.scale.set(1.25, 0.7, 1);
  grilleLine.position.set(0, 0.72, -3.56);
  frontBumper.add(grilleLine);
  for (const side of [-1, 1]) {
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.08, 0.055), headlightMaterial);
    light.position.set(side * 0.68, 0.91, -3.43);
    frontBumper.add(light);
  }
  addExplodedPart(root, frontBumper, new THREE.Vector3(0, -0.08, -0.52));

  const rearBumper = new THREE.Group();
  rearBumper.name = 'exploded-rear-bumper';
  const rearBar = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.13, 0.17), darkMetal);
  rearBar.position.set(0, 0.48, 3.4);
  rearBumper.add(rearBar);
  for (const side of [-1, 1]) {
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.085, 0.05), tailLightMaterial);
    light.position.set(side * 0.58, 0.88, 3.4);
    rearBumper.add(light);
  }
  addExplodedPart(root, rearBumper, new THREE.Vector3(0, 0.08, 0.52));

  const undertray = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.075, 4.65), darkMetal);
  undertray.position.set(0, 0.33, 0.02);
  undertray.name = 'carbon-undertray';
  root.add(undertray);

  const sideAccent = new THREE.Group();
  sideAccent.name = 'precision-chrome-side-lines';
  for (const side of [-1, 1]) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.025, 2.4), chromeMaterial);
    line.position.set(side * 1.01, 0.67, 0.1);
    sideAccent.add(line);
  }
  root.add(sideAccent);

  // Small floor reflections and soft light are composed in the existing game
  // scene, which already carries a PMREM-filtered RoomEnvironment reflection.
  const groundReflection = new THREE.Mesh(
    new THREE.CircleGeometry(2.3, 40),
    new THREE.MeshBasicMaterial({ color: 0x9eabb2, transparent: true, opacity: 0.055, depthWrite: false })
  );
  groundReflection.rotation.x = -Math.PI / 2;
  groundReflection.scale.set(1, 1.65, 1);
  groundReflection.position.y = 0.035;
  root.add(groundReflection);

  const lights: THREE.Light[] = [
    new THREE.PointLight(0xd8e7f1, 11, 20, 1.8),
    new THREE.PointLight(0xf1d0a0, 7.5, 17, 1.8),
    new THREE.PointLight(0xe7edf2, 8.5, 12, 2),
  ];
  lights[0]!.position.set(-3.5, 4.2, -0.7);
  lights[1]!.position.set(3.4, 2.2, 2.5);
  // Front fill lifts the dark-suited figure and reveals the vehicle's brushed
  // steel panels without flattening the dramatic monochrome silhouette.
  lights[2]!.position.set(-1.6, 3.4, 5.4);

  const keyLight = new THREE.DirectionalLight(0xdce7ef, 2.15);
  keyLight.position.set(-5.5, 8, 7.5);
  keyLight.target.position.set(0, 0.9, -0.35);
  keyLight.castShadow = false;

  const rimLight = new THREE.DirectionalLight(0x9fb7c8, 2.8);
  rimLight.position.set(5.5, 5.2, -5.5);
  rimLight.target.position.set(0, 1.1, 0);
  rimLight.castShadow = false;
  root.add(...lights, keyLight, keyLight.target, rimLight, rimLight.target);

  return { root, parts };
}

export function createTitleHeroScene(): TitleHeroScene {
  const root = new THREE.Group();
  root.name = 'title-hero-stage';
  const depthWordmark = createDepthWordmark();
  if (depthWordmark) root.add(depthWordmark);

  const actor: ArticulatedHuman = createHumanRig({
    coatColor: 0x1c2329,
    trouserColor: 0x11161b,
    skinColor: 0xc89f83,
    hairColor: 0x17191c,
    accentColor: 0xc6a667,
    isProtagonist: true,
  });
  actor.root.name = 'title-spy-character';
  actor.root.position.set(-2.12, 0.035, 0.68);
  actor.root.rotation.y = Math.PI - 0.13;
  actor.root.scale.setScalar(1.28);
  root.add(actor.root);

  const car = createSpyGrandTourer();
  car.root.position.set(2.12, 0.02, -0.2);
  car.root.rotation.y = Math.PI - 0.12;
  root.add(car.root);

  const stageRimGeometry = new THREE.CylinderGeometry(6.4, 6.6, 0.12, 64, 1, false);
  const stageRimMaterial = new THREE.MeshStandardMaterial({
    color: 0x141a20, metalness: 0.72, roughness: 0.38,
  });
  const stageRim = new THREE.Mesh(stageRimGeometry, stageRimMaterial);
  stageRim.position.set(0.05, -0.02, 0.1);
  stageRim.scale.set(1, 1, 0.58);
  stageRim.receiveShadow = true;
  root.add(stageRim);
  const stageRingGeometry = new THREE.TorusGeometry(6.38, 0.035, 8, 96);
  const stageRingMaterial = new THREE.MeshStandardMaterial({
    color: 0x6f7c84,
    metalness: 0.92,
    roughness: 0.24,
    emissive: 0x151c22,
    emissiveIntensity: 0.18,
  });
  const stageRing = new THREE.Mesh(stageRingGeometry, stageRingMaterial);
  stageRing.rotation.x = -Math.PI / 2;
  stageRing.position.set(0.05, 0.045, 0.1);
  root.add(stageRing);

  root.userData.actor = actor;
  root.userData.car = car.root;
  root.userData.parts = car.parts;

  let animationAccumulator = 0;
  return {
    root,
    update(elapsedSeconds, deltaSeconds, scrollProgress, pointerX, pointerY) {
      const scroll = THREE.MathUtils.clamp(scrollProgress, 0, 1);
      const explode = THREE.MathUtils.smoothstep(scroll, 0.12, 0.86);
      root.rotation.y = THREE.MathUtils.lerp(-0.025, 0.055, (pointerX + 1) * 0.5);
      root.rotation.x = THREE.MathUtils.lerp(0.018, -0.018, (pointerY + 1) * 0.5);
      actor.root.rotation.y = Math.PI - 0.13 + pointerX * 0.08;
      actor.root.position.y = 0.035 + Math.sin(elapsedSeconds * 1.2) * 0.012;
      if (depthWordmark) {
        depthWordmark.position.x = 0.65 - pointerX * 0.24;
        depthWordmark.position.y = 3.45 - scroll * 0.18 + pointerY * 0.12;
      }
      car.root.rotation.y = Math.PI - 0.12 + Math.sin(elapsedSeconds * 0.23) * 0.045;

      for (const part of car.parts) {
        part.object.position.copy(part.basePosition).addScaledVector(part.offset, explode);
        part.object.rotation.set(
          part.baseRotation.x + part.rotationOffset.x * explode,
          part.baseRotation.y + part.rotationOffset.y * explode,
          part.baseRotation.z + part.rotationOffset.z * explode
        );
      }

      animationAccumulator += Math.max(0, deltaSeconds);
      if (animationAccumulator >= 1 / 30) {
        const animationDt = Math.min(0.1, animationAccumulator);
        animationAccumulator %= 1 / 30;
        updateHumanRigAnimation(actor, {
          state: 'idle',
          time: elapsedSeconds + actor.blinkOffset,
          deltaSeconds: animationDt,
          talkIntensity: 0,
          gazeYaw: pointerX * 0.08,
          gazePitch: -pointerY * 0.025,
          expression: 'neutral',
        });
      }

      // Keep the hero's centre stable during the disassembly sequence.
      car.root.position.y = 0.02 + explode * 0.08;
      root.userData.scrollProgress = scroll;
    },
    dispose() {
      disposeHumanRig(actor);
      if (depthWordmark) {
        const wordmarkMaterial = depthWordmark.material as THREE.MeshBasicMaterial;
        wordmarkMaterial.map?.dispose();
        depthWordmark.geometry.dispose();
        wordmarkMaterial.dispose();
      }
      const resources = new Set<THREE.BufferGeometry | THREE.Material>();
      car.root.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        resources.add(mesh.geometry);
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        materials.forEach((material) => resources.add(material));
      });
      for (const resource of resources) resource.dispose();
      stageRimGeometry.dispose();
      stageRimMaterial.dispose();
      stageRingGeometry.dispose();
      stageRingMaterial.dispose();
    },
  };
}
