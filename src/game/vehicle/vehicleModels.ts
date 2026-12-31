import * as THREE from 'three';
import {
  VEHICLE_PAINT_OPTIONS,
  VEHICLE_TRIM_FINISHES,
  VEHICLE_WHEEL_FINISHES,
  type VehicleComponentReport,
  type VehicleCustomizationConfig,
  type VehicleEntityState,
} from './vehicleTypes';

export interface ArticulatedWheel {
  steerPivot: THREE.Group;
  spinGroup: THREE.Group;
  isFront: boolean;
}

export interface ArticulatedVehicleRig {
  root: THREE.Group;
  chassisTiltGroup: THREE.Group;
  wheels: ArticulatedWheel[];
  steeringWheel: THREE.Group | null;
  spoilerMesh: THREE.Mesh | null;
  baseSpoilerVisible: boolean;
  headlightBeamGroup: THREE.Group;
  interiorDomeLight: THREE.Mesh | null;
  driverDoorPivot: THREE.Group;
  driverDoorHandle: THREE.Mesh;
  materials: {
    body: THREE.MeshPhysicalMaterial;
    rim: THREE.MeshStandardMaterial;
    trim: THREE.MeshStandardMaterial;
    headlight: THREE.MeshStandardMaterial;
    taillight: THREE.MeshStandardMaterial;
    reverseLight: THREE.MeshStandardMaterial;
    leftIndicator: THREE.MeshStandardMaterial;
    rightIndicator: THREE.MeshStandardMaterial;
    beamMat: THREE.MeshBasicMaterial;
    domeMat: THREE.MeshStandardMaterial;
  };
  report: VehicleComponentReport;
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
  };
}

export interface VehicleDesignProfile {
  id: string;
  reference: string;
  cabinFrontRatio: number;
  cabinRearRatio: number;
  cabinWidthScale: number;
  roofHeight: number;
  grilleStyle: 'amg-vertical' | 'bmw-kidney' | 'bugatti-horseshoe' | 'heritage-oval' | 'cab';
  headlightStyle: 'swept' | 'angular' | 'slim' | 'round';
  tailStyle: 'led-bar' | 'layered' | 'round-classic';
  defaultWing: boolean;
  chromeBrightwork: boolean;
}

export function getVehicleDesignProfile(vehicle: Pick<VehicleEntityState, 'modelId' | 'category'>): VehicleDesignProfile {
  switch (vehicle.modelId) {
    case 'amg-gt-r':
      return { id: 'amg-gt-r', reference: 'AMG GT R photo 1', cabinFrontRatio: 0.13, cabinRearRatio: 0.28, cabinWidthScale: 0.70, roofHeight: 1.68, grilleStyle: 'amg-vertical', headlightStyle: 'swept', tailStyle: 'led-bar', defaultWing: true, chromeBrightwork: false };
    case 'bmw-m4-competition':
      return { id: 'bmw-m4-competition', reference: 'BMW M4 Competition photo 2', cabinFrontRatio: 0.20, cabinRearRatio: 0.27, cabinWidthScale: 0.74, roofHeight: 1.76, grilleStyle: 'bmw-kidney', headlightStyle: 'angular', tailStyle: 'layered', defaultWing: true, chromeBrightwork: false };
    case 'bmw-m4':
      return { id: 'bmw-m4', reference: 'BMW M4 photo 3', cabinFrontRatio: 0.19, cabinRearRatio: 0.27, cabinWidthScale: 0.75, roofHeight: 1.73, grilleStyle: 'bmw-kidney', headlightStyle: 'angular', tailStyle: 'layered', defaultWing: false, chromeBrightwork: false };
    case 'bugatti-brouillard':
      return { id: 'bugatti-brouillard', reference: 'Bugatti Brouillard photo 4', cabinFrontRatio: 0.13, cabinRearRatio: 0.28, cabinWidthScale: 0.67, roofHeight: 1.61, grilleStyle: 'bugatti-horseshoe', headlightStyle: 'slim', tailStyle: 'led-bar', defaultWing: false, chromeBrightwork: true };
    case 'heritage-silver-gt':
      return { id: 'heritage-silver-gt', reference: 'Cold Steel Legacy photo 5', cabinFrontRatio: 0.15, cabinRearRatio: 0.34, cabinWidthScale: 0.71, roofHeight: 1.59, grilleStyle: 'heritage-oval', headlightStyle: 'round', tailStyle: 'round-classic', defaultWing: false, chromeBrightwork: true };
    case 'london-taxi':
      return { id: 'london-taxi', reference: 'London taxi fallback profile', cabinFrontRatio: 0.22, cabinRearRatio: 0.31, cabinWidthScale: 0.82, roofHeight: 1.82, grilleStyle: 'cab', headlightStyle: 'round', tailStyle: 'round-classic', defaultWing: false, chromeBrightwork: true };
    case 'service-van':
      return { id: 'service-van', reference: 'service van fallback profile', cabinFrontRatio: 0.27, cabinRearRatio: 0.25, cabinWidthScale: 0.82, roofHeight: 1.92, grilleStyle: 'cab', headlightStyle: 'angular', tailStyle: 'led-bar', defaultWing: false, chromeBrightwork: false };
    default:
      return { id: 'executive-sedan', reference: 'legacy coupe fallback profile', cabinFrontRatio: 0.19, cabinRearRatio: 0.28, cabinWidthScale: 0.74, roofHeight: 1.72, grilleStyle: 'bmw-kidney', headlightStyle: 'swept', tailStyle: 'led-bar', defaultWing: false, chromeBrightwork: false };
  }
}

/**
 * Compact model-specific proxy for vehicles beyond the high-detail bubble.
 * It keeps the vehicle's own body proportions and roofline while collapsing
 * dozens of decorative meshes into a handful of batches.
 */
export function createFarVehicleVisual(vehicle: VehicleEntityState): THREE.Group {
  const style = getVehicleDesignProfile(vehicle);
  const root = new THREE.Group();
  root.name = `far-vehicle-${vehicle.id}`;
  root.userData.vehicleId = vehicle.id;
  root.userData.vehicleStyle = style.id;

  const bodyLength = Math.max(4.05, vehicle.physics.halfLengthMeters * 2 + 0.26);
  const bodyWidth = Math.max(1.72, vehicle.physics.halfWidthMeters * 2);
  const bodyMaterial = new THREE.MeshStandardMaterial({
    color: vehicle.customization.paintHex,
    metalness: 0.28,
    roughness: 0.52,
  });
  const glassMaterial = new THREE.MeshStandardMaterial({
    color: 0x101a23,
    metalness: 0.18,
    roughness: 0.3,
  });
  const tireMaterial = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.94 });
  const grilleMaterial = new THREE.MeshStandardMaterial({ color: 0x090c10, metalness: 0.18, roughness: 0.48 });
  const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff0cf,
    emissive: 0xffe0aa,
    emissiveIntensity: vehicle.lighting.headlights ? 1.65 : 0.08,
    roughness: 0.3,
  });
  const tailMaterial = new THREE.MeshStandardMaterial({
    color: 0x8e1b20,
    emissive: 0xf12e35,
    emissiveIntensity: vehicle.lighting.brakeLights ? 2.0 : vehicle.lighting.tailLights ? 0.65 : 0.06,
    roughness: 0.34,
  });

  const body = new THREE.Mesh(
    createLoftGeometry(makeBodySections(bodyLength, bodyWidth * 0.5, style)),
    bodyMaterial
  );
  body.name = 'far-body-silhouette';
  body.castShadow = false;
  body.receiveShadow = false;
  root.add(body);

  const cabinFront = -bodyLength * style.cabinFrontRatio;
  const cabinRear = bodyLength * style.cabinRearRatio;
  const cabinHalfWidth = bodyWidth * style.cabinWidthScale * 0.5;
  const cabin = new THREE.Mesh(
    createLoftGeometry(makeCabinSections(
      bodyLength,
      cabinHalfWidth,
      cabinFront,
      cabinRear,
      style.roofHeight
    )),
    glassMaterial
  );
  cabin.name = 'far-cabin-greenhouse';
  cabin.castShadow = false;
  cabin.receiveShadow = false;
  root.add(cabin);

  const frontZ = -bodyLength * 0.5 - 0.035;
  const grilleWidth = style.grilleStyle === 'bmw-kidney' ? bodyWidth * 0.34
    : style.grilleStyle === 'bugatti-horseshoe' ? bodyWidth * 0.28
      : style.grilleStyle === 'heritage-oval' ? bodyWidth * 0.38
        : bodyWidth * 0.44;
  const grille = new THREE.Mesh(
    new THREE.BoxGeometry(grilleWidth, style.grilleStyle === 'heritage-oval' ? 0.22 : 0.3, 0.055),
    grilleMaterial
  );
  grille.name = `far-front-grille-${style.grilleStyle}`;
  grille.position.set(0, 0.62, frontZ);
  root.add(grille);

  const wheelRadius = vehicle.physics.wheelRadiusMeters;
  const wheelGeo = new THREE.CylinderGeometry(wheelRadius * 0.92, wheelRadius * 0.92, 0.2, 8, 1);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelInstances = new THREE.InstancedMesh(wheelGeo, tireMaterial, 4);
  wheelInstances.name = 'far-wheel-batch';
  const wheelMatrix = new THREE.Matrix4();
  const wheelPosition = new THREE.Vector3();
  const wheelQuaternion = new THREE.Quaternion();
  const wheelScale = new THREE.Vector3(1, 1, 1);
  const wheelHalfTrack = vehicle.physics.trackWidthMeters * 0.5;
  const axleFront = -vehicle.physics.wheelBaseMeters * 0.49;
  const axleRear = vehicle.physics.wheelBaseMeters * 0.49;
  let wheelIndex = 0;
  for (const x of [-wheelHalfTrack, wheelHalfTrack]) {
    for (const z of [axleFront, axleRear]) {
      wheelPosition.set(x, wheelRadius, z);
      wheelMatrix.compose(wheelPosition, wheelQuaternion, wheelScale);
      wheelInstances.setMatrixAt(wheelIndex++, wheelMatrix);
    }
  }
  wheelInstances.instanceMatrix.needsUpdate = true;
  wheelInstances.castShadow = false;
  wheelInstances.receiveShadow = false;
  root.add(wheelInstances);

  const lampGeo = new THREE.BoxGeometry(0.28, 0.075, 0.04);
  const headlamps = new THREE.InstancedMesh(lampGeo, headlightMaterial, 2);
  headlamps.name = 'far-headlight-batch';
  const tailGeo = new THREE.BoxGeometry(0.32, 0.09, 0.045);
  const taillamps = new THREE.InstancedMesh(tailGeo, tailMaterial, 2);
  taillamps.name = 'far-taillight-batch';
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? -1 : 1;
    wheelPosition.set(side * bodyWidth * 0.34, 0.77, -bodyLength * 0.455);
    wheelMatrix.compose(wheelPosition, wheelQuaternion, wheelScale);
    headlamps.setMatrixAt(i, wheelMatrix);
    wheelPosition.set(side * bodyWidth * 0.34, 0.73, bodyLength * 0.47);
    wheelMatrix.compose(wheelPosition, wheelQuaternion, wheelScale);
    taillamps.setMatrixAt(i, wheelMatrix);
  }
  headlamps.instanceMatrix.needsUpdate = true;
  taillamps.instanceMatrix.needsUpdate = true;
  root.add(headlamps, taillamps);

  const farExtraGeometries: THREE.BufferGeometry[] = [];
  if (style.defaultWing && vehicle.customization.spoilerEnabled) {
    const wing = new THREE.Mesh(
      new THREE.BoxGeometry(bodyWidth * 0.72, 0.055, 0.12),
      grilleMaterial
    );
    wing.name = 'far-rear-wing';
    farExtraGeometries.push(wing.geometry);
    wing.position.set(0, 1.15, bodyLength * 0.42);
    root.add(wing);
  }

  root.userData.headlightMaterial = headlightMaterial;
  root.userData.taillightMaterial = tailMaterial;
  root.userData.disposableFarGeometry = [body.geometry, cabin.geometry, grille.geometry, wheelGeo, lampGeo, tailGeo, ...farExtraGeometries];
  root.userData.disposableFarMaterials = [
    bodyMaterial, glassMaterial, tireMaterial, grilleMaterial, headlightMaterial, tailMaterial,
  ];
  return root;
}

export function syncFarVehicleVisual(root: THREE.Group, vehicle: VehicleEntityState): void {
  root.position.set(vehicle.x, vehicle.y, vehicle.z);
  root.rotation.y = vehicle.yaw;
  const headlight = root.userData.headlightMaterial as THREE.MeshStandardMaterial | undefined;
  const taillight = root.userData.taillightMaterial as THREE.MeshStandardMaterial | undefined;
  if (headlight) headlight.emissiveIntensity = vehicle.lighting.headlights ? 1.65 : 0.08;
  if (taillight) {
    taillight.emissiveIntensity = vehicle.lighting.brakeLights ? 2 : vehicle.lighting.tailLights ? 0.65 : 0.06;
  }
}

export function disposeFarVehicleVisual(root: THREE.Group): void {
  for (const geometry of (root.userData.disposableFarGeometry as THREE.BufferGeometry[] | undefined) ?? []) {
    geometry.dispose();
  }
  for (const material of (root.userData.disposableFarMaterials as THREE.Material[] | undefined) ?? []) {
    material.dispose();
  }
}

interface LoftSection {
  z: number;
  halfWidth: number;
  baseY: number;
  shoulderY: number;
  topY: number;
}

const BODY_RING: ReadonlyArray<[number, number]> = [
  [-0.68, 1], [-0.91, 0.95], [-1, 0.72], [-0.98, 0.43],
  [-0.84, 0.15], [-0.58, 0], [0.58, 0], [0.84, 0.15],
  [0.98, 0.43], [1, 0.72], [0.91, 0.95], [0.68, 1],
];

function createLoftGeometry(sections: LoftSection[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < sections.length; i++) {
    const section = sections[i];
    for (let j = 0; j < BODY_RING.length; j++) {
      const [nx, ny] = BODY_RING[j];
      const y = ny > 0.72
        ? section.shoulderY + (section.topY - section.shoulderY) * ((ny - 0.72) / 0.28)
        : section.baseY + (section.shoulderY - section.baseY) * (ny / 0.72);
      positions.push(nx * section.halfWidth, y, section.z);
      uvs.push(j / (BODY_RING.length - 1), i / Math.max(1, sections.length - 1));
      if (i > 0) {
        const a = (i - 1) * BODY_RING.length + j;
        const b = (i - 1) * BODY_RING.length + ((j + 1) % BODY_RING.length);
        const c = i * BODY_RING.length + j;
        const d = i * BODY_RING.length + ((j + 1) % BODY_RING.length);
        // Reverse the loft winding so exterior normals face away from the vehicle shell.
        indices.push(a, b, c, b, d, c);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createRoundedPanelGeometry(width: number, height: number, radius: number, depth = 0.025): THREE.BufferGeometry {
  const w = width * 0.5;
  const h = height * 0.5;
  const r = Math.min(radius, w * 0.9, h * 0.9);
  const shape = new THREE.Shape();
  shape.moveTo(-w + r, -h);
  shape.lineTo(w - r, -h);
  shape.quadraticCurveTo(w, -h, w, -h + r);
  shape.lineTo(w, h - r);
  shape.quadraticCurveTo(w, h, w - r, h);
  shape.lineTo(-w + r, h);
  shape.quadraticCurveTo(-w, h, -w, h - r);
  shape.lineTo(-w, -h + r);
  shape.quadraticCurveTo(-w, -h, -w + r, -h);
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 });
}

function createQuadGeometry(points: Array<[number, number, number]>): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  return geometry;
}

function makeBodySections(length: number, width: number, style: VehicleDesignProfile): LoftSection[] {
  const rooflineBias = style.id === 'heritage-silver-gt' ? 0.015 : 0;
  return [
    { z: -length * 0.5, halfWidth: width * 0.32, baseY: 0.39, shoulderY: 0.69, topY: 0.79 + rooflineBias },
    { z: -length * 0.455, halfWidth: width * 0.69, baseY: 0.38, shoulderY: 0.78, topY: 0.89 + rooflineBias },
    { z: -length * 0.34, halfWidth: width * 0.91, baseY: 0.38, shoulderY: 0.82, topY: 0.98 + rooflineBias },
    { z: -length * 0.16, halfWidth: width * 0.98, baseY: 0.38, shoulderY: 0.83, topY: 0.96 },
    { z: length * 0.08, halfWidth: width, baseY: 0.38, shoulderY: 0.85, topY: 0.99 },
    { z: length * 0.31, halfWidth: width * 0.96, baseY: 0.38, shoulderY: 0.86, topY: 1.01 },
    { z: length * 0.44, halfWidth: width * 0.80, baseY: 0.39, shoulderY: 0.79, topY: 0.92 },
    { z: length * 0.5, halfWidth: width * 0.34, baseY: 0.4, shoulderY: 0.66, topY: 0.77 },
  ];
}

function makeCabinSections(
  bodyLength: number,
  cabinHalfWidth: number,
  cabinFront: number,
  cabinRear: number,
  roofHeight: number
): LoftSection[] {
  const span = cabinRear - cabinFront;
  return [
    { z: cabinFront, halfWidth: cabinHalfWidth * 0.75, baseY: 0.91, shoulderY: 1.17, topY: roofHeight - 0.2 },
    { z: cabinFront + span * 0.22, halfWidth: cabinHalfWidth * 0.96, baseY: 0.9, shoulderY: 1.28, topY: roofHeight - 0.045 },
    { z: cabinFront + span * 0.58, halfWidth: cabinHalfWidth, baseY: 0.9, shoulderY: 1.29, topY: roofHeight },
    { z: cabinRear - span * 0.18, halfWidth: cabinHalfWidth * 0.92, baseY: 0.91, shoulderY: 1.23, topY: roofHeight - 0.08 },
    { z: cabinRear, halfWidth: cabinHalfWidth * 0.70, baseY: 0.92, shoulderY: 1.15, topY: roofHeight - 0.24 },
  ].map((section) => ({ ...section, z: THREE.MathUtils.clamp(section.z, -bodyLength * 0.47, bodyLength * 0.47) }));
}

function addLineBetween(
  parent: THREE.Group,
  trackGeo: <T extends THREE.BufferGeometry>(geometry: T) => T,
  trackMat: <T extends THREE.Material>(material: T) => T,
  start: THREE.Vector3,
  end: THREE.Vector3,
  radius: number,
  material: THREE.Material,
  name: string
): THREE.Mesh {
  const direction = new THREE.Vector3().subVectors(end, start);
  const mesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(radius, radius, direction.length(), 6)), material);
  mesh.name = name;
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  parent.add(mesh);
  return mesh;
}

function addFrontPanel(
  parent: THREE.Group,
  trackGeo: <T extends THREE.BufferGeometry>(geometry: T) => T,
  name: string,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  radius: number,
  material: THREE.Material
): THREE.Mesh {
  const mesh = new THREE.Mesh(trackGeo(createRoundedPanelGeometry(width, height, radius)), material);
  mesh.name = name;
  mesh.position.set(x, y, z);
  mesh.rotation.y = Math.PI; // Face the panel toward the front of the car (-Z).
  parent.add(mesh);
  return mesh;
}

export function createArticulatedVehicleRig(
  vehicle: VehicleEntityState,
  contactShadowTex?: THREE.Texture
): ArticulatedVehicleRig {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(geometry: T): T => {
    geometries.push(geometry);
    return geometry;
  };
  const trackMat = <T extends THREE.Material>(material: T): T => {
    materials.push(material);
    return material;
  };
  const style = getVehicleDesignProfile(vehicle);
  const paintSpec = VEHICLE_PAINT_OPTIONS.find((p) => p.id === vehicle.customization.paintId) ?? VEHICLE_PAINT_OPTIONS[0];
  const wheelSpec = VEHICLE_WHEEL_FINISHES.find((w) => w.id === vehicle.customization.wheelFinishId) ?? VEHICLE_WHEEL_FINISHES[0];
  const trimSpec = VEHICLE_TRIM_FINISHES.find((t) => t.id === vehicle.customization.trimFinishId) ?? VEHICLE_TRIM_FINISHES[0];

  const bodyMat = trackMat(new THREE.MeshPhysicalMaterial({
    color: vehicle.customization.paintHex,
    metalness: paintSpec.metalness,
    roughness: paintSpec.roughness,
    clearcoat: 0.94,
    clearcoatRoughness: 0.1,
    envMapIntensity: 0.5,
  }));
  const trimMat = trackMat(new THREE.MeshStandardMaterial({
    color: vehicle.customization.trimHex,
    metalness: trimSpec.metalness,
    roughness: trimSpec.roughness,
    envMapIntensity: 0.48,
  }));
  const carbonMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x111419, metalness: 0.44, roughness: 0.36 }));
  const grilleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x080b0e, metalness: 0.28, roughness: 0.3 }));
  const rimMat = trackMat(new THREE.MeshStandardMaterial({
    color: vehicle.customization.wheelHex,
    metalness: wheelSpec.metalness,
    roughness: wheelSpec.roughness,
    envMapIntensity: 0.55,
  }));
  const glassMat = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0x101a23, roughness: 0.12, metalness: 0.16, transparent: true,
    opacity: 0.78, transmission: 0.06, clearcoat: 0.9, envMapIntensity: 0.7, side: THREE.DoubleSide,
  }));
  const glassHighlightMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x71808d, transparent: true, opacity: 0.2, side: THREE.DoubleSide }));
  const interiorMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x191b20, roughness: 0.78, metalness: 0.06 }));
  const tireMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.96, metalness: 0.015 }));
  const rubberSidewallMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.88, metalness: 0.04 }));
  const rotorMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x777b80, metalness: 0.82, roughness: 0.34 }));
  const headlightMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xfff4d9, emissive: 0xffe4ad, emissiveIntensity: vehicle.lighting.headlights ? 2.5 : 0.18, roughness: 0.14,
  }));
  const taillightMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0x891b20, emissive: 0xf12e35,
    emissiveIntensity: vehicle.lighting.brakeLights ? 3 : vehicle.lighting.tailLights ? 1.3 : 0.12, roughness: 0.18,
  }));
  const reverseMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xdfe8ee, emissive: 0xdfe8ee, emissiveIntensity: vehicle.lighting.reverseLights ? 2.5 : 0.05, roughness: 0.2,
  }));
  const leftIndMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x8e4a09, emissive: 0xffa51f, emissiveIntensity: 0.08 }));
  const rightIndMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x8e4a09, emissive: 0xffa51f, emissiveIntensity: 0.08 }));
  const beamMat = trackMat(new THREE.MeshBasicMaterial({
    color: 0xffedcf, transparent: true, opacity: vehicle.lighting.headlights ? 0.14 : 0, depthWrite: false, side: THREE.DoubleSide,
  }));
  const domeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffe5b8, emissive: 0xffd796, emissiveIntensity: 0.1, roughness: 0.4 }));

  const root = new THREE.Group();
  root.name = vehicle.id;
  root.userData.vehicleStyle = style.id;
  root.userData.designReference = style.reference;
  const isVan = vehicle.modelId === 'service-van';
  const isTaxi = vehicle.category === 'taxi';
  const bodyLen = Math.max(4.05, vehicle.physics.halfLengthMeters * 2 + 0.26);
  const bodyWidth = Math.max(1.72, vehicle.physics.halfWidthMeters * 2);
  const wheelRadius = vehicle.physics.wheelRadiusMeters;
  const axleZFront = -vehicle.physics.wheelBaseMeters * 0.49;
  const axleZRear = vehicle.physics.wheelBaseMeters * 0.49;
  const trackHalf = vehicle.physics.trackWidthMeters * 0.5;
  const frontZ = -bodyLen * 0.5 - 0.025;
  const rearZ = bodyLen * 0.5 + 0.025;

  if (contactShadowTex) {
    const shadow = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(bodyWidth * 1.42, bodyLen * 1.22)),
      trackMat(new THREE.MeshBasicMaterial({ map: contactShadowTex, transparent: true, depthWrite: false, opacity: 0.7 }))
    );
    shadow.name = 'vehicle-contact-shadow';
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    root.add(shadow);
  }

  const chassisTiltGroup = new THREE.Group();
  chassisTiltGroup.name = 'vehicle-sprung-body';
  root.add(chassisTiltGroup);

  const body = new THREE.Mesh(trackGeo(createLoftGeometry(makeBodySections(bodyLen, bodyWidth * 0.5, style))), bodyMat);
  body.name = 'vehicle-body-shell';
  body.castShadow = true;
  body.receiveShadow = true;
  chassisTiltGroup.add(body);

  const cabinFront = -bodyLen * style.cabinFrontRatio;
  const cabinRear = bodyLen * style.cabinRearRatio;
  const cabinHalfWidth = bodyWidth * style.cabinWidthScale * 0.5;
  const cabinSections = makeCabinSections(bodyLen, cabinHalfWidth, cabinFront, cabinRear, style.roofHeight);
  const cabin = new THREE.Mesh(trackGeo(createLoftGeometry(cabinSections)), bodyMat);
  cabin.name = 'vehicle-sculpted-cabin-roof';
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  chassisTiltGroup.add(cabin);

  // Individually shaped windshield, rear glass and side windows replace the old solid glass box.
  const window = (name: string, points: Array<[number, number, number]>) => {
    const mesh = new THREE.Mesh(trackGeo(createQuadGeometry(points)), glassMat);
    mesh.name = name;
    mesh.castShadow = false;
    chassisTiltGroup.add(mesh);
    return mesh;
  };
  const frontBottomZ = cabinFront + 0.05;
  const frontTopZ = cabinFront + Math.min(0.55, (cabinRear - cabinFront) * 0.3);
  const roofY = style.roofHeight - 0.1;
  window('windshield-panoramic', [
    [-cabinHalfWidth * 0.84, 1.08, frontBottomZ],
    [cabinHalfWidth * 0.84, 1.08, frontBottomZ],
    [cabinHalfWidth * 0.72, roofY, frontTopZ],
    [-cabinHalfWidth * 0.72, roofY, frontTopZ],
  ]);
  window('rear-windscreen', [
    [-cabinHalfWidth * 0.78, roofY - 0.03, cabinRear - 0.38],
    [cabinHalfWidth * 0.78, roofY - 0.03, cabinRear - 0.38],
    [cabinHalfWidth * 0.77, 1.08, cabinRear - 0.01],
    [-cabinHalfWidth * 0.77, 1.08, cabinRear - 0.01],
  ]);
  for (const side of [-1, 1] as const) {
    const x = side * cabinHalfWidth * 0.91;
    const xTop = side * cabinHalfWidth * 0.82;
    const windows = [
      { name: 'front-quarter-window', z0: cabinFront + 0.16, z1: cabinFront + (cabinRear - cabinFront) * 0.42, y0: 1.11, y1: roofY - 0.035 },
      { name: 'rear-quarter-window', z0: cabinFront + (cabinRear - cabinFront) * 0.48, z1: cabinRear - 0.1, y0: 1.1, y1: roofY - 0.08 },
    ];
    for (const panel of windows) {
      window(`${panel.name}-${side}`, [
        [x, panel.y0, panel.z0],
        [x, panel.y0, panel.z1],
        [xTop, panel.y1, panel.z1 - 0.16],
        [xTop, panel.y1, panel.z0 + 0.18],
      ]);
    }
    // Slim dark window pillars and mirror housings add a defined greenhouse silhouette.
    addLineBetween(chassisTiltGroup, trackGeo, trackMat, new THREE.Vector3(xTop, roofY + 0.015, cabinFront + 0.37), new THREE.Vector3(x, 1.1, cabinFront + 0.16), 0.022, carbonMat, `a-pillar-${side}`);
    addLineBetween(chassisTiltGroup, trackGeo, trackMat, new THREE.Vector3(xTop, roofY + 0.01, cabinRear - 0.29), new THREE.Vector3(x, 1.1, cabinRear - 0.1), 0.022, carbonMat, `c-pillar-${side}`);

    const mirror = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.12, 12, 8)), bodyMat);
    mirror.name = `side-mirror-${side}`;
    mirror.scale.set(1.15, 0.52, 0.72);
    mirror.position.set(side * (bodyWidth * 0.51), 1.03, cabinFront + 0.12);
    chassisTiltGroup.add(mirror);
    const mirrorGlass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.018, 0.085, 0.11)), glassHighlightMat);
    mirrorGlass.position.set(mirror.position.x + side * 0.105, 1.05, cabinFront + 0.12);
    chassisTiltGroup.add(mirrorGlass);
  }

  // Long sculpted bonnet creases, carbon lower sills and front/rear diffuser elements.
  for (const side of [-1, 1] as const) {
    const crease = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.012, 0.012, bodyLen * 0.24)), trimMat);
    crease.name = `bonnet-power-crease-${side}`;
    crease.position.set(side * bodyWidth * 0.22, 0.982, -bodyLen * 0.31);
    chassisTiltGroup.add(crease);
    const sill = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.07, 0.13, bodyLen * 0.48)), carbonMat);
    sill.name = `carbon-side-skirt-${side}`;
    sill.position.set(side * (bodyWidth * 0.49), 0.39, 0.02);
    chassisTiltGroup.add(sill);
    const doorSeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.016, 0.017, bodyLen * 0.22)), carbonMat);
    doorSeam.name = `door-panel-gap-${side}`;
    doorSeam.position.set(side * (bodyWidth * 0.501), 0.68, 0.12);
    chassisTiltGroup.add(doorSeam);
    const handle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.026, 0.035, 0.16)), trimMat);
    handle.name = `flush-door-handle-${side}`;
    handle.position.set(side * (bodyWidth * 0.508), 0.77, 0.2);
    chassisTiltGroup.add(handle);
  }

  // Sculpted front fascia with a model-specific AMG, twin-kidney, horseshoe or heritage grille.
  const frontGrilleY = style.grilleStyle === 'heritage-oval' ? 0.62 : 0.64;
  if (style.grilleStyle === 'bmw-kidney') {
    for (const side of [-1, 1] as const) {
      const gx = side * bodyWidth * 0.145;
      addFrontPanel(chassisTiltGroup, trackGeo, `front-grille-kidney-${side}`, gx, frontGrilleY, frontZ, bodyWidth * 0.25, 0.4, 0.1, grilleMat);
      const count = 7;
      for (let i = 0; i < count; i++) {
        const x = gx + ((i / (count - 1)) - 0.5) * bodyWidth * 0.19;
        const slat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.018, 0.32, 0.035)), trimMat);
        slat.name = `kidney-grille-slat-${side}-${i}`;
        slat.position.set(x, frontGrilleY, frontZ - 0.014);
        chassisTiltGroup.add(slat);
      }
    }
    const kidneyDivider = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.035, 0.45, 0.06)), bodyMat);
    kidneyDivider.position.set(0, frontGrilleY, frontZ - 0.025);
    chassisTiltGroup.add(kidneyDivider);
  } else {
    const grilleWidth = style.grilleStyle === 'amg-vertical' ? bodyWidth * 0.53
      : style.grilleStyle === 'bugatti-horseshoe' ? bodyWidth * 0.34
        : style.grilleStyle === 'heritage-oval' ? bodyWidth * 0.49
          : bodyWidth * 0.42;
    const grilleHeight = style.grilleStyle === 'heritage-oval' ? 0.3 : style.grilleStyle === 'bugatti-horseshoe' ? 0.49 : 0.43;
    addFrontPanel(chassisTiltGroup, trackGeo, 'front-grille-outline', 0, frontGrilleY, frontZ - 0.012, grilleWidth + 0.055, grilleHeight + 0.055, style.grilleStyle === 'heritage-oval' ? 0.15 : 0.11, style.chromeBrightwork ? trimMat : carbonMat);
    addFrontPanel(chassisTiltGroup, trackGeo, 'front-grille-core', 0, frontGrilleY, frontZ - 0.03, grilleWidth, grilleHeight, style.grilleStyle === 'heritage-oval' ? 0.13 : 0.09, grilleMat);
    const slats = style.grilleStyle === 'heritage-oval' ? 5 : style.grilleStyle === 'bugatti-horseshoe' ? 9 : 11;
    for (let i = 0; i < slats; i++) {
      if (style.grilleStyle === 'heritage-oval') {
        const bar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(grilleWidth * 0.84, 0.018, 0.028)), trimMat);
        bar.name = `heritage-grille-horizontal-${i}`;
        bar.position.set(0, frontGrilleY - grilleHeight * 0.34 + i * grilleHeight * 0.17, frontZ - 0.047);
        chassisTiltGroup.add(bar);
      } else {
        const bar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.02, grilleHeight * 0.82, 0.026)), style.chromeBrightwork ? trimMat : carbonMat);
        bar.name = `vertical-grille-bar-${i}`;
        bar.position.set(-grilleWidth * 0.38 + i * (grilleWidth * 0.76 / Math.max(1, slats - 1)), frontGrilleY, frontZ - 0.047);
        chassisTiltGroup.add(bar);
      }
    }
    if (style.grilleStyle === 'bugatti-horseshoe') {
      const centreSpine = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.028, grilleHeight * 0.92, 0.04)), trimMat);
      centreSpine.name = 'horseshoe-grille-centre-spine';
      centreSpine.position.set(0, frontGrilleY, frontZ - 0.055);
      chassisTiltGroup.add(centreSpine);
    }
  }

  // Lower bumper intakes, splitters and side vents.
  const lowerIntakeY = 0.405;
  for (const side of [-1, 1] as const) {
    addFrontPanel(chassisTiltGroup, trackGeo, `lower-air-intake-${side}`, side * bodyWidth * 0.31, lowerIntakeY, frontZ - 0.01, bodyWidth * 0.2, 0.16, 0.055, carbonMat);
    const intakeLight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bodyWidth * 0.08, 0.018, 0.028)), trimMat);
    intakeLight.position.set(side * bodyWidth * 0.31, lowerIntakeY, frontZ - 0.045);
    chassisTiltGroup.add(intakeLight);
  }
  const frontSplitter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bodyWidth * 1.02, 0.055, 0.24)), carbonMat);
  frontSplitter.name = 'carbon-front-splitter';
  frontSplitter.position.set(0, 0.32, -bodyLen * 0.47);
  chassisTiltGroup.add(frontSplitter);

  // Headlamp signatures differ by reference vehicle; all remain linked to live lighting state.
  const headlightGeo = trackGeo(new THREE.SphereGeometry(1, 18, 10));
  const headlightLeft = new THREE.Mesh(headlightGeo, headlightMat);
  headlightLeft.name = 'vehicle-headlight-left';
  const headlightRight = new THREE.Mesh(headlightGeo, headlightMat);
  headlightRight.name = 'vehicle-headlight-right';
  for (const [side, mesh] of [[-1, headlightLeft], [1, headlightRight]] as const) {
    mesh.scale.set(
      style.headlightStyle === 'round' ? 0.14 : style.headlightStyle === 'slim' ? 0.29 : 0.32,
      style.headlightStyle === 'round' ? 0.13 : 0.075,
      0.055
    );
    mesh.position.set(side * bodyWidth * (style.headlightStyle === 'round' ? 0.34 : 0.36), 0.79, -bodyLen * 0.45);
    mesh.rotation.y = side * (style.headlightStyle === 'round' ? 0 : 0.08);
    chassisTiltGroup.add(mesh);
  }
  if (style.headlightStyle === 'round') {
    const roundRimGeo = trackGeo(new THREE.TorusGeometry(0.145, 0.014, 6, 18));
    roundRimGeo.rotateY(Math.PI / 2);
    for (const side of [-1, 1] as const) {
      const rim = new THREE.Mesh(roundRimGeo, trimMat);
      rim.position.set(side * bodyWidth * 0.34, 0.79, -bodyLen * 0.455);
      chassisTiltGroup.add(rim);
    }
  }

  // Rear lamps and diffuser: the second reference gets layered M-style LED strips.
  const tailLeft = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1, 16, 8)), taillightMat);
  const tailRight = new THREE.Mesh(tailLeft.geometry, taillightMat);
  tailLeft.name = 'vehicle-taillight-left';
  tailRight.name = 'vehicle-taillight-right';
  for (const [side, mesh] of [[-1, tailLeft], [1, tailRight]] as const) {
    mesh.scale.set(style.tailStyle === 'round-classic' ? 0.13 : 0.28, style.tailStyle === 'round-classic' ? 0.13 : 0.075, 0.06);
    mesh.position.set(side * bodyWidth * 0.34, 0.76, bodyLen * 0.47);
    chassisTiltGroup.add(mesh);
  }
  if (style.tailStyle !== 'round-classic') {
    for (let row = 0; row < (style.tailStyle === 'layered' ? 3 : 2); row++) {
      const strip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bodyWidth * 0.2, 0.014, 0.025)), taillightMat);
      strip.name = `rear-led-signature-${row}`;
      strip.position.set(0, 0.72 + row * 0.045, bodyLen * 0.478);
      chassisTiltGroup.add(strip);
    }
  } else {
    for (const side of [-1, 1] as const) {
      const lampRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.12, 0.018, 6, 18)), taillightMat);
      lampRing.position.set(side * bodyWidth * 0.34, 0.76, bodyLen * 0.48);
      chassisTiltGroup.add(lampRing);
    }
  }
  const diffuser = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bodyWidth * 0.72, 0.12, 0.18)), carbonMat);
  diffuser.name = 'rear-carbon-diffuser';
  diffuser.position.set(0, 0.38, bodyLen * 0.48);
  chassisTiltGroup.add(diffuser);
  for (const side of [-1, 1] as const) {
    const exhaust = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.075, 0.09, 0.13, 14)), trimMat);
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(side * bodyWidth * 0.29, 0.42, rearZ);
    chassisTiltGroup.add(exhaust);
  }

  // Right-hand-drive interior and visible dash/steering details.
  const cabinLength = cabinRear - cabinFront;
  const interiorFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bodyWidth * 0.65, 0.07, cabinLength * 0.78)), interiorMat);
  interiorFloor.name = 'vehicle-interior-floor';
  interiorFloor.position.set(0, 0.89, (cabinFront + cabinRear) * 0.5);
  const dash = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bodyWidth * 0.64, 0.18, 0.24)), interiorMat);
  dash.name = 'vehicle-dashboard';
  dash.position.set(0, 1.0, cabinFront + 0.2);
  const console = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.2, 0.12, cabinLength * 0.38)), carbonMat);
  console.name = 'vehicle-centre-console';
  console.position.set(0, 1.0, 0.06);
  const steeringWheel = new THREE.Group();
  steeringWheel.name = 'vehicle-steering-wheel';
  steeringWheel.position.set(0.34, 1.12, cabinFront + 0.38);
  steeringWheel.rotation.x = -0.35;
  const wheelRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.145, 0.018, 8, 18)), trimMat);
  const wheelSpoke = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.026, 0.022)), trimMat);
  steeringWheel.add(wheelRim, wheelSpoke);
  const interiorDomeLight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.025, 0.08)), domeMat);
  interiorDomeLight.position.set(0, style.roofHeight - 0.11, (cabinFront + cabinRear) * 0.5);
  chassisTiltGroup.add(interiorFloor, dash, console, steeringWheel, interiorDomeLight);

  // Opening driver door keeps the existing interaction/IK contract while the body panels stay sculpted.
  const driverDoorPivot = new THREE.Group();
  driverDoorPivot.name = 'driver-door-hinge';
  driverDoorPivot.position.set(bodyWidth * 0.49, 0.67, -0.66);
  const driverDoorPanel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.055, 0.42, 1.02)), bodyMat);
  driverDoorPanel.position.set(0, -0.02, 0.48);
  const driverDoorGlass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.045, 0.25, 0.76)), glassMat);
  driverDoorGlass.position.set(0.012, 0.255, 0.47);
  const driverDoorHandle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.035, 0.045, 0.15)), trimMat);
  driverDoorHandle.name = 'driver-door-handle';
  driverDoorHandle.position.set(0.052, 0.175, 0.70);
  driverDoorHandle.userData.isDriverDoorHandle = true;
  driverDoorPivot.add(driverDoorPanel, driverDoorGlass, driverDoorHandle);
  chassisTiltGroup.add(driverDoorPivot);

  const spoilerMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bodyWidth * 0.79, 0.075, 0.22)), carbonMat);
  spoilerMesh.name = 'vehicle-rear-spoiler';
  spoilerMesh.position.set(0, style.roofHeight * 0.55, bodyLen * 0.43);
  const baseSpoilerVisible = style.defaultWing;
  spoilerMesh.visible = baseSpoilerVisible || vehicle.customization.spoilerEnabled;
  chassisTiltGroup.add(spoilerMesh);
  if (baseSpoilerVisible || vehicle.customization.spoilerEnabled) {
    for (const side of [-1, 1] as const) {
      const support = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.045, 0.2, 0.055)), carbonMat);
      support.position.set(side * bodyWidth * 0.28, style.roofHeight * 0.48, bodyLen * 0.42);
      chassisTiltGroup.add(support);
    }
  }

  if (isTaxi) {
    const taxiSign = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.44, 0.11, 0.17)), headlightMat);
    taxiSign.name = 'london-taxi-roof-sign';
    taxiSign.position.set(0, style.roofHeight + 0.065, cabinFront + 0.55);
    chassisTiltGroup.add(taxiSign);
  }
  if (isVan) {
    const cargoRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bodyWidth * 0.76, 0.06, bodyLen * 0.34)), bodyMat);
    cargoRoof.name = 'service-van-cargo-roof';
    cargoRoof.position.set(0, 1.55, bodyLen * 0.22);
    chassisTiltGroup.add(cargoRoof);
  }

  const indicatorGeo = trackGeo(new THREE.SphereGeometry(0.045, 8, 6));
  for (const side of [-1, 1] as const) {
    const indicatorMat = side < 0 ? leftIndMat : rightIndMat;
    const frontIndicator = new THREE.Mesh(indicatorGeo, indicatorMat);
    frontIndicator.position.set(side * bodyWidth * 0.46, 0.57, -bodyLen * 0.46);
    const rearIndicator = new THREE.Mesh(indicatorGeo, indicatorMat);
    rearIndicator.position.set(side * bodyWidth * 0.43, 0.58, bodyLen * 0.47);
    chassisTiltGroup.add(frontIndicator, rearIndicator);
  }
  const reverseLight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.17, 0.045, 0.025)), reverseMat);
  reverseLight.name = 'vehicle-reverse-light';
  reverseLight.position.set(0, 0.63, bodyLen * 0.485);
  chassisTiltGroup.add(reverseLight);

  // Soft forward beam meshes follow the headlights without adding expensive SpotLights.
  const headlightBeamGroup = new THREE.Group();
  headlightBeamGroup.name = 'vehicle-headlight-beams';
  const beamGeo = trackGeo(new THREE.ConeGeometry(2.35, 13, 10, 1, true));
  beamGeo.rotateX(Math.PI / 2);
  for (const sx of [-bodyWidth * 0.34, bodyWidth * 0.34]) {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(sx, 0.2, -bodyLen * 0.5 - 6.5);
    beam.scale.set(1, 0.12, 1);
    headlightBeamGroup.add(beam);
  }
  headlightBeamGroup.visible = vehicle.lighting.headlights;
  chassisTiltGroup.add(headlightBeamGroup);

  // Five-spoke/forged wheels with tyres, rotor faces and sidewall detail; steering and spin remain independent.
  const tireGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.25, 28, 1));
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius * 0.66, wheelRadius * 0.66, 0.15, 24, 1));
  rimGeo.rotateZ(Math.PI / 2);
  const rotorGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius * 0.49, wheelRadius * 0.49, 0.035, 22, 1));
  rotorGeo.rotateZ(Math.PI / 2);
  const sidewallGeo = trackGeo(new THREE.TorusGeometry(wheelRadius * 0.79, 0.025, 6, 28));
  sidewallGeo.rotateY(Math.PI / 2);
  const spokeGeo = trackGeo(new THREE.BoxGeometry(0.035, wheelRadius * 0.68, 0.045));
  const wheelHubGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius * 0.11, wheelRadius * 0.11, 0.16, 12));
  wheelHubGeo.rotateZ(Math.PI / 2);
  const wheels: ArticulatedWheel[] = [];
  for (const wx of [-trackHalf, trackHalf]) {
    for (const [wz, isFront] of [[axleZFront, true], [axleZRear, false]] as const) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(wx, wheelRadius, wz);
      const spinGroup = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.name = 'performance-tyre';
      tire.castShadow = true;
      const rotor = new THREE.Mesh(rotorGeo, rotorMat);
      rotor.name = 'brake-disc';
      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.name = 'forged-alloy-wheel';
      const sidewall = new THREE.Mesh(sidewallGeo, rubberSidewallMat);
      sidewall.name = 'tyre-sidewall-ring';
      const spokes = new THREE.InstancedMesh(spokeGeo, rimMat, 6);
      spokes.name = 'six-spoke-forged-alloy-detail';
      const matrixObject = new THREE.Object3D();
      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2;
        matrixObject.position.set(0, Math.sin(angle) * wheelRadius * 0.28, Math.cos(angle) * wheelRadius * 0.28);
        matrixObject.rotation.set(angle, 0, 0);
        matrixObject.updateMatrix();
        spokes.setMatrixAt(i, matrixObject.matrix);
      }
      spokes.instanceMatrix.needsUpdate = true;
      const hub = new THREE.Mesh(wheelHubGeo, trimMat);
      hub.name = 'wheel-hub';
      spinGroup.add(tire, rotor, rim, sidewall, spokes, hub);
      steerPivot.add(spinGroup);
      root.add(steerPivot);
      wheels.push({ steerPivot, spinGroup, isFront });
    }
  }

  return {
    root,
    chassisTiltGroup,
    wheels,
    steeringWheel,
    spoilerMesh,
    baseSpoilerVisible,
    headlightBeamGroup,
    interiorDomeLight,
    driverDoorPivot,
    driverDoorHandle,
    materials: {
      body: bodyMat,
      rim: rimMat,
      trim: trimMat,
      headlight: headlightMat,
      taillight: taillightMat,
      reverseLight: reverseMat,
      leftIndicator: leftIndMat,
      rightIndicator: rightIndMat,
      beamMat,
      domeMat,
    },
    report: {
      wheelCount: wheels.length,
      hasFrontSteerPivots: true,
      hasHeadlights: true,
      hasBrakeLights: true,
      hasReverseLights: true,
      hasIndicators: true,
      hasInteriorDashboard: true,
      missingComponents: [],
    },
    disposables: { geometries, materials },
  };
}

export function applyCustomizationToRig(
  rig: ArticulatedVehicleRig,
  custom: VehicleCustomizationConfig
): void {
  const paintSpec = VEHICLE_PAINT_OPTIONS.find((p) => p.id === custom.paintId) ?? VEHICLE_PAINT_OPTIONS[0];
  const wheelSpec = VEHICLE_WHEEL_FINISHES.find((w) => w.id === custom.wheelFinishId) ?? VEHICLE_WHEEL_FINISHES[0];
  const trimSpec = VEHICLE_TRIM_FINISHES.find((t) => t.id === custom.trimFinishId) ?? VEHICLE_TRIM_FINISHES[0];
  rig.materials.body.color.setHex(custom.paintHex);
  rig.materials.body.metalness = paintSpec.metalness;
  rig.materials.body.roughness = paintSpec.roughness;
  rig.materials.rim.color.setHex(custom.wheelHex);
  rig.materials.rim.metalness = wheelSpec.metalness;
  rig.materials.rim.roughness = wheelSpec.roughness;
  rig.materials.trim.color.setHex(custom.trimHex);
  rig.materials.trim.metalness = trimSpec.metalness;
  rig.materials.trim.roughness = trimSpec.roughness;
  if (rig.spoilerMesh) rig.spoilerMesh.visible = custom.spoilerEnabled || rig.baseSpoilerVisible;
}

export function syncVehicleRigVisuals(
  rig: ArticulatedVehicleRig,
  vehicle: VehicleEntityState,
  blinkPhaseOn: boolean
): void {
  rig.root.position.set(vehicle.x, vehicle.y, vehicle.z);
  rig.root.rotation.y = vehicle.yaw;
  rig.chassisTiltGroup.position.y = vehicle.suspension.verticalBounceM;
  rig.chassisTiltGroup.rotation.x = vehicle.suspension.pitchRad;
  rig.chassisTiltGroup.rotation.z = vehicle.suspension.rollRad;
  for (const wheel of rig.wheels) {
    if (wheel.isFront) wheel.steerPivot.rotation.y = vehicle.steerAngleRad;
    wheel.spinGroup.rotation.x = -vehicle.wheelSpinRad;
  }
  if (rig.steeringWheel) rig.steeringWheel.rotation.z = vehicle.steerAngleRad * 2.4;
  rig.materials.headlight.emissiveIntensity = vehicle.lighting.headlights ? 2.5 : 0.16;
  rig.headlightBeamGroup.visible = vehicle.lighting.headlights && vehicle.lod !== 'FAR';
  rig.materials.beamMat.opacity = vehicle.lighting.headlights ? 0.14 : 0;
  rig.materials.taillight.emissiveIntensity = vehicle.lighting.brakeLights ? 3 : vehicle.lighting.tailLights ? 1.3 : 0.12;
  rig.materials.reverseLight.emissiveIntensity = vehicle.lighting.reverseLights ? 2.5 : 0.05;
  rig.materials.leftIndicator.emissiveIntensity = vehicle.lighting.leftIndicator && blinkPhaseOn ? 2.8 : 0.08;
  rig.materials.rightIndicator.emissiveIntensity = vehicle.lighting.rightIndicator && blinkPhaseOn ? 2.8 : 0.08;
  rig.materials.domeMat.emissiveIntensity = vehicle.lighting.interiorLight ? 1.3 : 0.05;
}

export function setDriverDoorOpen(rig: ArticulatedVehicleRig, openAmount: number): void {
  rig.driverDoorPivot.rotation.y = THREE.MathUtils.clamp(openAmount, 0, 1) * 0.64;
}

export function disposeVehicleRig(rig: ArticulatedVehicleRig): void {
  for (const geometry of rig.disposables.geometries) geometry.dispose();
  for (const material of rig.disposables.materials) material.dispose();
}
