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

export type VehicleVisualStyle =
  | 'amg-gt-r'
  | 'bmw-m4'
  | 'bugatti-brouillard'
  | 'classic-corvette'
  | 'city-hatchback'
  | 'london-taxi'
  | 'service-van';

export interface VehicleVisualSpec {
  style: VehicleVisualStyle;
  bodyLength: number;
  bodyWidth: number;
  cabinWidthRatio: number;
  axleRatio: number;
  sport: boolean;
}

export function resolveVehicleVisualSpec(vehicle: VehicleEntityState): VehicleVisualSpec {
  switch (vehicle.modelId) {
    case 'amg-gt-r':
      return { style: 'amg-gt-r', bodyLength: 4.55, bodyWidth: 1.97, cabinWidthRatio: 0.79, axleRatio: 0.34, sport: true };
    case 'bmw-m4':
      return { style: 'bmw-m4', bodyLength: 4.78, bodyWidth: 1.93, cabinWidthRatio: 0.78, axleRatio: 0.34, sport: true };
    case 'bugatti-brouillard':
      return { style: 'bugatti-brouillard', bodyLength: 4.62, bodyWidth: 2.02, cabinWidthRatio: 0.80, axleRatio: 0.34, sport: true };
    case 'classic-corvette':
      return { style: 'classic-corvette', bodyLength: 4.63, bodyWidth: 1.96, cabinWidthRatio: 0.78, axleRatio: 0.33, sport: true };
    case 'service-van':
      return { style: 'service-van', bodyLength: 4.72, bodyWidth: 1.92, cabinWidthRatio: 0.84, axleRatio: 0.315, sport: false };
    case 'london-taxi':
      return { style: 'london-taxi', bodyLength: 4.58, bodyWidth: 1.94, cabinWidthRatio: 0.83, axleRatio: 0.315, sport: false };
    case 'city-hatchback':
      return { style: 'city-hatchback', bodyLength: 3.95, bodyWidth: 1.80, cabinWidthRatio: 0.82, axleRatio: 0.32, sport: false };
    case 'executive-sedan':
    default:
      // Existing saves receive the new BMW-inspired grand-touring silhouette.
      return { style: 'bmw-m4', bodyLength: 4.62, bodyWidth: 1.91, cabinWidthRatio: 0.78, axleRatio: 0.34, sport: true };
  }
}

function makeBodySideProfile(style: VehicleVisualStyle, length: number): THREE.Shape {
  const s = new THREE.Shape();
  const l = length;
  s.moveTo(-l * 0.5, 0.31);
  if (style === 'amg-gt-r') {
    s.lineTo(-l * 0.49, 0.45);
    s.quadraticCurveTo(-l * 0.44, 0.70, -l * 0.25, 0.78);
    s.quadraticCurveTo(-l * 0.02, 0.86, l * 0.20, 0.82);
    s.quadraticCurveTo(l * 0.43, 0.75, l * 0.49, 0.49);
  } else if (style === 'bmw-m4') {
    s.lineTo(-l * 0.49, 0.46);
    s.quadraticCurveTo(-l * 0.40, 0.75, -l * 0.19, 0.82);
    s.quadraticCurveTo(l * 0.06, 0.91, l * 0.30, 0.82);
    s.quadraticCurveTo(l * 0.46, 0.75, l * 0.49, 0.48);
  } else if (style === 'bugatti-brouillard') {
    s.lineTo(-l * 0.49, 0.43);
    s.quadraticCurveTo(-l * 0.38, 0.72, -l * 0.16, 0.76);
    s.quadraticCurveTo(l * 0.10, 0.84, l * 0.34, 0.75);
    s.quadraticCurveTo(l * 0.47, 0.70, l * 0.50, 0.46);
  } else if (style === 'classic-corvette') {
    s.lineTo(-l * 0.49, 0.43);
    s.quadraticCurveTo(-l * 0.36, 0.73, -l * 0.10, 0.80);
    s.quadraticCurveTo(l * 0.20, 0.87, l * 0.42, 0.70);
    s.quadraticCurveTo(l * 0.50, 0.62, l * 0.50, 0.45);
  } else if (style === 'city-hatchback') {
    s.lineTo(-l * 0.49, 0.46);
    s.quadraticCurveTo(-l * 0.39, 0.75, -l * 0.15, 0.82);
    s.quadraticCurveTo(l * 0.18, 0.90, l * 0.43, 0.72);
    s.lineTo(l * 0.50, 0.43);
  } else {
    s.lineTo(-l * 0.49, 0.46);
    s.quadraticCurveTo(-l * 0.39, 0.70, -l * 0.18, 0.76);
    s.quadraticCurveTo(l * 0.18, 0.82, l * 0.44, 0.68);
    s.lineTo(l * 0.50, 0.44);
  }
  s.lineTo(l * 0.50, 0.30);
  s.quadraticCurveTo(0, 0.25, -l * 0.5, 0.31);
  s.closePath();
  return s;
}

function makeCabinSideProfile(style: VehicleVisualStyle, length: number): THREE.Shape {
  const s = new THREE.Shape();
  if (style === 'amg-gt-r') {
    s.moveTo(-length * 0.31, 0.80);
    s.quadraticCurveTo(-length * 0.25, 1.14, -0.58, 1.43);
    s.quadraticCurveTo(-0.40, 1.52, 0.36, 1.49);
    s.quadraticCurveTo(0.95, 1.47, length * 0.34, 0.80);
  } else if (style === 'bmw-m4') {
    s.moveTo(-length * 0.31, 0.81);
    s.quadraticCurveTo(-length * 0.26, 1.21, -0.64, 1.48);
    s.quadraticCurveTo(-0.43, 1.57, 0.48, 1.54);
    s.quadraticCurveTo(1.05, 1.50, length * 0.34, 0.81);
  } else if (style === 'bugatti-brouillard') {
    s.moveTo(-length * 0.30, 0.77);
    s.quadraticCurveTo(-length * 0.23, 1.12, -0.57, 1.31);
    s.quadraticCurveTo(-0.35, 1.40, 0.50, 1.37);
    s.quadraticCurveTo(1.12, 1.34, length * 0.34, 0.76);
  } else if (style === 'classic-corvette') {
    s.moveTo(-length * 0.33, 0.79);
    s.quadraticCurveTo(-length * 0.27, 1.17, -0.76, 1.42);
    s.quadraticCurveTo(-0.47, 1.53, 0.35, 1.48);
    s.quadraticCurveTo(1.02, 1.41, length * 0.36, 0.78);
  } else if (style === 'city-hatchback') {
    s.moveTo(-length * 0.35, 0.80);
    s.quadraticCurveTo(-0.72, 1.35, -0.35, 1.45);
    s.quadraticCurveTo(0.30, 1.48, 0.78, 1.38);
    s.lineTo(length * 0.40, 0.80);
  } else if (style === 'service-van') {
    s.moveTo(-1.35, 0.81);
    s.lineTo(-1.12, 1.62);
    s.lineTo(0.78, 1.62);
    s.lineTo(1.22, 0.81);
  } else {
    s.moveTo(-1.25, 0.80);
    s.lineTo(-0.95, 1.38);
    s.quadraticCurveTo(-0.38, 1.49, 0.62, 1.43);
    s.lineTo(1.18, 0.80);
  }
  s.lineTo(-0.30, 0.78);
  s.closePath();
  return s;
}

function createSideExtrudeGeometry(shape: THREE.Shape, thickness: number, bevel = 0.025): THREE.ExtrudeGeometry {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: bevel > 0,
    bevelSegments: 3,
    steps: 1,
    bevelSize: bevel,
    bevelThickness: bevel,
    curveSegments: 14,
  });
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let index = 0; index < position.count; index++) {
    const longitudinal = position.getX(index);
    const height = position.getY(index);
    const width = position.getZ(index);
    position.setXYZ(index, width - thickness * 0.5, height, longitudinal);
  }
  position.needsUpdate = true;
  const indices = geometry.getIndex();
  if (indices) {
    for (let index = 0; index < indices.count; index += 3) {
      const b = indices.getX(index + 1);
      const d = indices.getX(index + 2);
      indices.setX(index + 1, d);
      indices.setX(index + 2, b);
    }
    indices.needsUpdate = true;
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function makeRoundedPanel(width: number, height: number, radius: number): THREE.Shape {
  const s = new THREE.Shape();
  const r = Math.min(radius, width * 0.5, height * 0.5);
  s.moveTo(-width * 0.5 + r, -height * 0.5);
  s.lineTo(width * 0.5 - r, -height * 0.5);
  s.quadraticCurveTo(width * 0.5, -height * 0.5, width * 0.5, -height * 0.5 + r);
  s.lineTo(width * 0.5, height * 0.5 - r);
  s.quadraticCurveTo(width * 0.5, height * 0.5, width * 0.5 - r, height * 0.5);
  s.lineTo(-width * 0.5 + r, height * 0.5);
  s.quadraticCurveTo(-width * 0.5, height * 0.5, -width * 0.5, height * 0.5 - r);
  s.lineTo(-width * 0.5, -height * 0.5 + r);
  s.quadraticCurveTo(-width * 0.5, -height * 0.5, -width * 0.5 + r, -height * 0.5);
  return s;
}

function createVehicleSideWindows(style: VehicleVisualStyle): THREE.Shape[] {
  const front = new THREE.Shape();
  if (style === 'amg-gt-r' || style === 'bugatti-brouillard') {
    front.moveTo(-0.99, 1.00);
    front.quadraticCurveTo(-0.86, 1.34, -0.55, 1.39);
    front.lineTo(0.06, 1.38);
    front.lineTo(0.06, 1.00);
  } else if (style === 'classic-corvette') {
    front.moveTo(-1.07, 0.99);
    front.quadraticCurveTo(-0.88, 1.32, -0.56, 1.37);
    front.lineTo(0.08, 1.36);
    front.lineTo(0.08, 0.99);
  } else if (style === 'city-hatchback') {
    front.moveTo(-0.73, 1.00);
    front.lineTo(-0.47, 1.35);
    front.lineTo(0.02, 1.35);
    front.lineTo(0.02, 1.00);
  } else {
    front.moveTo(-1.05, 1.00);
    front.quadraticCurveTo(-0.87, 1.36, -0.56, 1.43);
    front.lineTo(0.06, 1.42);
    front.lineTo(0.06, 1.00);
  }
  front.closePath();

  const rear = new THREE.Shape();
  if (style === 'amg-gt-r' || style === 'bugatti-brouillard') {
    rear.moveTo(0.14, 1.38);
    rear.lineTo(0.48, 1.38);
    rear.quadraticCurveTo(0.93, 1.34, 1.12, 1.00);
    rear.lineTo(0.14, 1.00);
  } else if (style === 'classic-corvette') {
    rear.moveTo(0.14, 1.36);
    rear.lineTo(0.48, 1.35);
    rear.quadraticCurveTo(0.95, 1.28, 1.18, 0.99);
    rear.lineTo(0.14, 0.99);
  } else if (style === 'city-hatchback') {
    rear.moveTo(0.12, 1.35);
    rear.lineTo(0.55, 1.33);
    rear.lineTo(0.87, 1.00);
    rear.lineTo(0.12, 1.00);
  } else {
    rear.moveTo(0.15, 1.42);
    rear.lineTo(0.52, 1.41);
    rear.quadraticCurveTo(1.02, 1.32, 1.22, 1.00);
    rear.lineTo(0.15, 1.00);
  }
  rear.closePath();
  return [front, rear];
}

function addTube(
  trackGeo: <T extends THREE.BufferGeometry>(geometry: T) => T,
  parent: THREE.Object3D,
  material: THREE.Material,
  points: THREE.Vector3[],
  radius: number,
  name: string
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points);
  const mesh = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(curve, 18, radius, 7, false)), material);
  mesh.name = name;
  mesh.castShadow = false;
  parent.add(mesh);
  return mesh;
}

export interface ArticulatedVehicleRig {
  root: THREE.Group;
  chassisTiltGroup: THREE.Group;
  wheels: ArticulatedWheel[];
  steeringWheel: THREE.Group | null;
  spoilerMesh: THREE.Mesh | null;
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

export function createArticulatedVehicleRig(
  vehicle: VehicleEntityState,
  contactShadowTex?: THREE.Texture
): ArticulatedVehicleRig {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const paintSpec = VEHICLE_PAINT_OPTIONS.find((p) => p.id === vehicle.customization.paintId) ?? VEHICLE_PAINT_OPTIONS[0];
  const wheelSpec = VEHICLE_WHEEL_FINISHES.find((w) => w.id === vehicle.customization.wheelFinishId) ?? VEHICLE_WHEEL_FINISHES[0];
  const trimSpec = VEHICLE_TRIM_FINISHES.find((t) => t.id === vehicle.customization.trimFinishId) ?? VEHICLE_TRIM_FINISHES[0];

  const bodyMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: vehicle.customization.paintHex,
      metalness: paintSpec.metalness,
      roughness: paintSpec.roughness,
      clearcoat: 0.72,
      clearcoatRoughness: 0.18,
      envMapIntensity: 0.26,
    })
  );
  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: vehicle.customization.trimHex,
      metalness: trimSpec.metalness,
      roughness: trimSpec.roughness,
      envMapIntensity: 0.28,
    })
  );
  const rimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: vehicle.customization.wheelHex,
      metalness: wheelSpec.metalness,
      roughness: wheelSpec.roughness,
      envMapIntensity: 0.26,
    })
  );
  const glassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0b121a,
      roughness: 0.18,
      metalness: 0.24,
      transparent: true,
      opacity: 0.84,
      envMapIntensity: 0.2,
    })
  );
  const interiorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x17181c,
      roughness: 0.88,
      metalness: 0.05,
    })
  );
  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x111214,
      roughness: 0.92,
      metalness: 0.05,
    })
  );

  const headlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff3d4,
      emissive: 0xffe4aa,
      emissiveIntensity: vehicle.lighting.headlights ? 2.4 : 0.18,
      roughness: 0.2,
    })
  );
  const taillightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7c1414,
      emissive: 0xd92626,
      emissiveIntensity: vehicle.lighting.brakeLights ? 2.8 : vehicle.lighting.tailLights ? 1.15 : 0.12,
      roughness: 0.25,
    })
  );
  const reverseMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdce2e8,
      emissive: 0xf4f7fa,
      emissiveIntensity: vehicle.lighting.reverseLights ? 2.4 : 0.05,
      roughness: 0.25,
    })
  );
  const leftIndMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7a480a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.08,
      roughness: 0.3,
    })
  );
  const rightIndMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7a480a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.08,
      roughness: 0.3,
    })
  );
  const beamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffe9be,
      transparent: true,
      opacity: vehicle.lighting.headlights ? 0.15 : 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const domeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffe5b8,
      emissive: 0xffd796,
      emissiveIntensity: 0.15,
      roughness: 0.4,
    })
  );

  const root = new THREE.Group();
  root.name = vehicle.id;

  const visualSpec = resolveVehicleVisualSpec(vehicle);
  const style = visualSpec.style;
  const isHatch = style === 'city-hatchback';
  const isTaxi = style === 'london-taxi';
  const isVan = style === 'service-van';
  const bodyLen = visualSpec.bodyLength;
  const bodyWidth = visualSpec.bodyWidth;
  const wheelRadius = vehicle.physics.wheelRadiusMeters;
  const axleZFront = -bodyLen * visualSpec.axleRatio;
  const axleZRear = bodyLen * visualSpec.axleRatio;
  const trackHalf = bodyWidth * 0.47;
  root.userData.vehicleModelId = vehicle.modelId;
  root.userData.vehicleVisualStyle = style;
  root.userData.visualSource = 'project-original-parametric-threejs';

  if (contactShadowTex) {
    const sh = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(bodyWidth * 1.4, bodyLen * 1.18)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: contactShadowTex,
          transparent: true,
          depthWrite: false,
          opacity: 0.72,
        })
      )
    );
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.035;
    root.add(sh);
  }

  // Chassis tilt group suspends sprung weight above axles
  const chassisTiltGroup = new THREE.Group();
  root.add(chassisTiltGroup);

  // Sculpted lower shell: smooth side silhouette with rolled fenders and a tapered bonnet.
  const lowerBody = new THREE.Mesh(
    trackGeo(createSideExtrudeGeometry(makeBodySideProfile(style, bodyLen), bodyWidth, 0.045)),
    bodyMat
  );
  lowerBody.name = 'vehicle-body-shell';
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;

  const frontBumper = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(1, 24, 14)),
    trimMat
  );
  frontBumper.name = 'vehicle-front-bumper';
  frontBumper.scale.set(bodyWidth * 0.47, 0.105, 0.105);
  frontBumper.position.set(0, 0.40, -bodyLen * 0.5 - 0.005);

  const rearBumper = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(1, 24, 14)),
    trimMat
  );
  rearBumper.name = 'vehicle-rear-bumper';
  rearBumper.scale.set(bodyWidth * 0.47, 0.10, 0.11);
  rearBumper.position.set(0, 0.40, bodyLen * 0.5 + 0.005);

  const cabinLen = isVan ? 2.25 : isHatch ? 2.15 : isTaxi ? 2.35 : 2.35;
  const cabinZ = isVan ? -0.42 : isHatch ? 0.28 : 0.14;
  const cabinHeight = isVan ? 0.88 : isTaxi ? 0.68 : style === 'bugatti-brouillard' ? 0.56 : 0.72;
  const cabin = new THREE.Mesh(
    trackGeo(createSideExtrudeGeometry(
      makeCabinSideProfile(style, bodyLen),
      bodyWidth * visualSpec.cabinWidthRatio,
      0.018
    )),
    bodyMat
  );
  cabin.name = 'vehicle-roof-and-cabin-shell';
  cabin.castShadow = true;
  cabin.receiveShadow = true;

  const sideGlassShapes = createVehicleSideWindows(style);
  const sideGlassX = bodyWidth * visualSpec.cabinWidthRatio * 0.5 - 0.014;
  for (const side of [-1, 1] as const) {
    sideGlassShapes.forEach((shape, index) => {
      const glassPane = new THREE.Mesh(
        trackGeo(createSideExtrudeGeometry(shape, 0.018, 0.002)),
        glassMat
      );
      glassPane.name = index === 0 ? 'vehicle-front-side-glass' : 'vehicle-rear-quarter-glass';
      glassPane.position.x = side * sideGlassX;
      glassPane.castShadow = false;
      cabin.add(glassPane);
    });
  }

  const windshield = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(bodyWidth * 0.70, isVan ? 0.70 : 0.58)),
    glassMat
  );
  windshield.name = 'vehicle-curved-front-windshield';
  windshield.position.set(0, isVan ? 1.22 : style === 'bugatti-brouillard' ? 1.10 : 1.18, -bodyLen * 0.23);
  windshield.rotation.x = 0.54;
  const rearWindow = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(bodyWidth * 0.66, isVan ? 0.62 : 0.50)),
    glassMat
  );
  rearWindow.name = 'vehicle-fastback-rear-glass';
  rearWindow.position.set(0, isVan ? 1.22 : 1.15, bodyLen * 0.23);
  rearWindow.rotation.x = -0.48;

  const carbonMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0x11151a,
    roughness: 0.38,
    metalness: 0.48,
  }));
  const grille = new THREE.Group();
  grille.name = 'vehicle-signature-front-grille';
  const addGrilleOpening = (x: number, width: number, height: number, kind: 'rounded' | 'oval') => {
    const openingShape = kind === 'oval'
      ? new THREE.Shape()
      : makeRoundedPanel(width, height, Math.min(width, height) * 0.22);
    if (kind === 'oval') openingShape.absellipse(0, 0, width * 0.5, height * 0.5, 0, Math.PI * 2, false, 0);
    const opening = new THREE.Mesh(
      trackGeo(new THREE.ShapeGeometry(openingShape, 18)),
      carbonMat
    );
    opening.position.set(x, 0.55, -bodyLen * 0.5 - 0.025);
    opening.material = carbonMat;
    grille.add(opening);

    const slatCount = style === 'bmw-m4' ? 5 : style === 'bugatti-brouillard' ? 7 : 9;
    const slatGeometry = trackGeo(new THREE.BoxGeometry(0.018, height * 0.72, 0.025));
    for (let index = 0; index < slatCount; index++) {
      const bar = new THREE.Mesh(slatGeometry, trimMat);
      bar.position.set(
        x - width * 0.36 + (width * 0.72 * index) / Math.max(1, slatCount - 1),
        0.55,
        -bodyLen * 0.5 - 0.041
      );
      grille.add(bar);
    }
  };

  if (style === 'bmw-m4') {
    addGrilleOpening(-bodyWidth * 0.16, 0.25, 0.34, 'rounded');
    addGrilleOpening(bodyWidth * 0.16, 0.25, 0.34, 'rounded');
  } else if (style === 'bugatti-brouillard') {
    addGrilleOpening(0, bodyWidth * 0.32, 0.41, 'oval');
  } else if (style === 'classic-corvette') {
    addGrilleOpening(0, bodyWidth * 0.55, 0.20, 'oval');
  } else {
    addGrilleOpening(0, bodyWidth * 0.66, style === 'amg-gt-r' ? 0.33 : 0.26, 'rounded');
  }

  const windshieldTrimMat = trimMat;

  // Interior driver seat, dashboard & steering wheel
  const interiorFloor = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bodyWidth * 0.74, 0.08, cabinLen * 0.82)),
    interiorMat
  );
  interiorFloor.position.set(0, 0.78, cabinZ);
  const dash = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bodyWidth * 0.72, 0.24, 0.32)),
    interiorMat
  );
  dash.position.set(0, 0.94, cabinZ - cabinLen * 0.34);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(-0.34, 1.02, cabinZ - cabinLen * 0.22);
  steeringWheel.rotation.x = -0.35;
  const wheelRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.16, 0.022, 8, 18)),
    trimMat
  );
  const wheelSpoke = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.28, 0.03, 0.02)),
    trimMat
  );
  steeringWheel.add(wheelRim, wheelSpoke);

  const interiorDomeLight = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.18, 0.03, 0.12)),
    domeMat
  );
  interiorDomeLight.position.set(0, 0.83 + cabinHeight - 0.03, cabinZ);

  if (isVan) {
    const cargoBody = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(bodyWidth * 0.82, 1.08, 1.9)),
      bodyMat
    );
    cargoBody.position.set(0, 1.13, 1.15);
    cargoBody.castShadow = true;
    const roofRailA = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.055, 0.07, 1.45)), trimMat);
    roofRailA.position.set(-bodyWidth * 0.27, 1.76, 1.12);
    const roofRailB = roofRailA.clone();
    roofRailB.position.x = bodyWidth * 0.27;
    chassisTiltGroup.add(cargoBody, roofRailA, roofRailB);
  }

  // Model-specific fender lips, side vents, mirrors, handles and aerodynamic trim.
  const addScaledSphere = (name: string, material: THREE.Material, position: THREE.Vector3, scale: THREE.Vector3) => {
    const mesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1, 18, 12)), material);
    mesh.name = name;
    mesh.position.copy(position);
    mesh.scale.copy(scale);
    mesh.castShadow = true;
    chassisTiltGroup.add(mesh);
    return mesh;
  };
  const sideSkirtGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.10, bodyLen * 0.62));
  for (const side of [-1, 1] as const) {
    const skirt = new THREE.Mesh(sideSkirtGeo, carbonMat);
    skirt.name = 'vehicle-carbon-side-skirt';
    skirt.position.set(side * (bodyWidth * 0.455), 0.36, 0.12);
    chassisTiltGroup.add(skirt);

    addScaledSphere(
      'vehicle-side-mirror',
      bodyMat,
      new THREE.Vector3(side * (bodyWidth * 0.44), 1.12, -0.78),
      new THREE.Vector3(0.14, 0.075, 0.20)
    );
    const mirrorStem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.018, 0.025, 0.18, 8)), trimMat);
    mirrorStem.position.set(side * (bodyWidth * 0.42), 1.05, -0.78);
    mirrorStem.rotation.z = side * 0.72;
    chassisTiltGroup.add(mirrorStem);

    const handle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.025, 0.035, 0.18)), trimMat);
    handle.name = 'vehicle-flush-door-handle';
    handle.position.set(side * (bodyWidth * 0.50), 0.78, 0.20);
    chassisTiltGroup.add(handle);

    if (style === 'amg-gt-r' || style === 'bugatti-brouillard' || style === 'bmw-m4') {
      const vent = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.025, 0.18, 0.42)), carbonMat);
      vent.name = 'vehicle-front-fender-vent';
      vent.position.set(side * (bodyWidth * 0.485), 0.72, -bodyLen * 0.19);
      chassisTiltGroup.add(vent);
      for (let line = 0; line < 3; line++) {
        const louvre = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.028, 0.012, 0.31)), trimMat);
        louvre.position.set(side * (bodyWidth * 0.502), 0.67 + line * 0.045, -bodyLen * 0.19);
        chassisTiltGroup.add(louvre);
      }
    }
  }

  // Hood creases catch the moving sun and studio reflections.
  for (const side of [-1, 1] as const) {
    addTube(trackGeo, chassisTiltGroup, trimMat, [
      new THREE.Vector3(side * bodyWidth * 0.23, 0.835, -bodyLen * 0.43),
      new THREE.Vector3(side * bodyWidth * 0.25, 0.87, -bodyLen * 0.28),
      new THREE.Vector3(side * bodyWidth * 0.22, 0.88, -bodyLen * 0.08),
    ], 0.012, 'vehicle-bonnet-crease');
  }

  chassisTiltGroup.add(
    lowerBody,
    frontBumper,
    rearBumper,
    cabin,
    windshield,
    rearWindow,
    grille,
    interiorFloor,
    dash,
    steeringWheel,
    interiorDomeLight
  );

  // Right-hand-drive driver door: the hinge and handle are separate transforms,
  // allowing the entry animation to open the door while the character hand solves IK.
  const driverDoorPivot = new THREE.Group();
  driverDoorPivot.name = 'driver-door-hinge';
  driverDoorPivot.position.set(bodyWidth * 0.49, 0.67, -0.66);
  const driverDoorPanel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.055, 0.42, 1.02)),
    bodyMat
  );
  driverDoorPanel.position.set(0, -0.02, 0.48);
  driverDoorPanel.castShadow = true;
  driverDoorPanel.receiveShadow = true;
  const driverDoorGlass = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.045, 0.25, 0.76)),
    glassMat
  );
  driverDoorGlass.position.set(0.012, 0.255, 0.47);
  const driverDoorHandle = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.035, 0.045, 0.15)),
    trimMat
  );
  driverDoorHandle.name = 'driver-door-handle';
  driverDoorHandle.position.set(0.052, 0.175, 0.70);
  driverDoorHandle.userData.isDriverDoorHandle = true;
  driverDoorPivot.add(driverDoorPanel, driverDoorGlass, driverDoorHandle);
  chassisTiltGroup.add(driverDoorPivot);

  // Factory aero: the M4 reference has a fixed raised wing; custom spoiler remains toggleable.
  if (style === 'bmw-m4') {
    const wingTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bodyWidth * 0.88, 0.055, 0.17)), carbonMat);
    wingTop.name = 'bmw-m4-factory-rear-wing';
    wingTop.position.set(0, 1.22, bodyLen * 0.40);
    chassisTiltGroup.add(wingTop);
    for (const side of [-1, 1]) {
      const support = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.045, 0.34, 0.07)), carbonMat);
      support.position.set(side * bodyWidth * 0.25, 1.05, bodyLen * 0.40);
      chassisTiltGroup.add(support);
    }
  }
  const spoilerMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bodyWidth * 0.82, 0.055, style === 'amg-gt-r' ? 0.16 : 0.22)),
    carbonMat
  );
  spoilerMesh.name = 'vehicle-optional-spoiler';
  spoilerMesh.position.set(0, 0.95, bodyLen * 0.45);
  spoilerMesh.visible = vehicle.customization.spoilerEnabled;
  chassisTiltGroup.add(spoilerMesh);

  if (isTaxi) {
    const taxiSign = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.42, 0.11, 0.16)),
      headlightMat
    );
    taxiSign.position.set(0, 0.83 + cabinHeight + 0.055, cabinZ - 0.45);
    chassisTiltGroup.add(taxiSign);
  }

  // Sculpted LED headlamps and model-specific rear light signatures.
  for (const side of [-1, 1] as const) {
    const sx = side * (bodyWidth * (style === 'bugatti-brouillard' ? 0.34 : 0.35));
    const hl = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(1, 22, 14)),
      headlightMat
    );
    hl.name = 'vehicle-led-headlamp';
    hl.position.set(sx, style === 'bugatti-brouillard' ? 0.69 : 0.72, -bodyLen * 0.5 - 0.025);
    hl.scale.set(style === 'classic-corvette' ? 0.16 : 0.24, 0.075, 0.045);
    chassisTiltGroup.add(hl);

    const rl = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1, 16, 10)), reverseMat);
    rl.name = 'vehicle-reverse-lamp';
    rl.position.set(sx * 0.68, 0.53, bodyLen * 0.5 + 0.025);
    rl.scale.set(0.075, 0.035, 0.025);
    chassisTiltGroup.add(rl);

    const indMat = side < 0 ? leftIndMat : rightIndMat;
    const fInd = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1, 12, 8)), indMat);
    fInd.position.set(side * (bodyWidth * 0.45), 0.56, -bodyLen * 0.48);
    fInd.scale.set(0.065, 0.025, 0.025);
    const rInd = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1, 12, 8)), indMat);
    rInd.position.set(side * (bodyWidth * 0.45), 0.56, bodyLen * 0.48);
    rInd.scale.set(0.065, 0.025, 0.025);
    chassisTiltGroup.add(fInd, rInd);
  }

  if (style === 'classic-corvette') {
    for (const side of [-1, 1] as const) {
      const roundTail = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1, 20, 12)), taillightMat);
      roundTail.name = 'corvette-round-rear-lamp';
      roundTail.position.set(side * bodyWidth * 0.30, 0.68, bodyLen * 0.5 + 0.025);
      roundTail.scale.set(0.105, 0.105, 0.035);
      chassisTiltGroup.add(roundTail);
    }
  } else if (style === 'bugatti-brouillard') {
    addTube(trackGeo, chassisTiltGroup, taillightMat, [
      new THREE.Vector3(-bodyWidth * 0.37, 0.78, bodyLen * 0.5 + 0.025),
      new THREE.Vector3(0, 0.74, bodyLen * 0.5 + 0.03),
      new THREE.Vector3(bodyWidth * 0.37, 0.78, bodyLen * 0.5 + 0.025),
    ], 0.028, 'bugatti-full-width-rear-led');
  } else {
    for (const side of [-1, 1] as const) {
      const bars = style === 'bmw-m4' ? 3 : 1;
      for (let line = 0; line < bars; line++) {
        addTube(trackGeo, chassisTiltGroup, taillightMat, [
          new THREE.Vector3(side * bodyWidth * 0.44, 0.68 + line * 0.045, bodyLen * 0.5 + 0.025),
          new THREE.Vector3(side * bodyWidth * 0.28, 0.72 + line * 0.045, bodyLen * 0.5 + 0.03),
          new THREE.Vector3(side * bodyWidth * 0.10, 0.70 + line * 0.045, bodyLen * 0.5 + 0.025),
        ], style === 'bmw-m4' ? 0.016 : 0.026, 'vehicle-led-tail-strip');
      }
    }
  }

  // Forward soft ground headlight projection cones (zero extra SpotLight overhead!)
  const headlightBeamGroup = new THREE.Group();
  const beamGeo = trackGeo(new THREE.ConeGeometry(2.6, 15.0, 12, 1, true));
  beamGeo.rotateX(Math.PI / 2);
  for (const sx of [-bodyWidth * 0.32, bodyWidth * 0.32]) {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(sx, 0.22, -bodyLen * 0.5 - 7.4);
    beam.scale.set(1.0, 0.12, 1.0);
    headlightBeamGroup.add(beam);
  }
  headlightBeamGroup.visible = vehicle.lighting.headlights;
  chassisTiltGroup.add(headlightBeamGroup);

  // 4 Articulated Wheels (front steer + all spin on ground plane y = 0)
  const tireGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.245, 28));
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius * 0.60, wheelRadius * 0.60, 0.255, 24));
  rimGeo.rotateZ(Math.PI / 2);
  const brakeDiscGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius * 0.43, wheelRadius * 0.43, 0.13, 24));
  brakeDiscGeo.rotateZ(Math.PI / 2);
  const rimRingGeo = trackGeo(new THREE.TorusGeometry(wheelRadius * 0.59, 0.022, 8, 28));
  rimRingGeo.rotateY(Math.PI / 2);
  const spokeGeo = trackGeo(new THREE.BoxGeometry(0.045, wheelRadius * 0.76, 0.035));

  const wheels: ArticulatedWheel[] = [];
  for (const wx of [-trackHalf, trackHalf]) {
    for (const [wz, isFront] of [
      [axleZFront, true],
      [axleZRear, false],
    ] as const) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(wx, wheelRadius, wz);

      const spinGroup = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.castShadow = true;
      const rim = new THREE.Mesh(rimGeo, rimMat);
      const brakeDisc = new THREE.Mesh(brakeDiscGeo, trimMat);
      const rimRing = new THREE.Mesh(rimRingGeo, trimMat);
      const spokes = new THREE.InstancedMesh(spokeGeo, rimMat, 10);
      spokes.name = 'forged-multi-spoke-alloy';
      const spokeTransform = new THREE.Object3D();
      for (let spoke = 0; spoke < 10; spoke++) {
        const angle = (spoke / 10) * Math.PI * 2;
        spokeTransform.position.set(
          0,
          Math.sin(angle) * wheelRadius * 0.18,
          Math.cos(angle) * wheelRadius * 0.18
        );
        spokeTransform.rotation.set(angle, 0, 0);
        spokeTransform.updateMatrix();
        spokes.setMatrixAt(spoke, spokeTransform.matrix);
      }
      spokes.instanceMatrix.needsUpdate = true;
      const caliper = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.075, wheelRadius * 0.34, wheelRadius * 0.20)),
        trackMat(new THREE.MeshStandardMaterial({ color: 0x8d2424, metalness: 0.38, roughness: 0.42 }))
      );
      caliper.position.set(0.12, -wheelRadius * 0.12, wheelRadius * 0.28);
      spinGroup.add(tire, brakeDisc, rim, rimRing, spokes, caliper);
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

  if (rig.spoilerMesh) {
    rig.spoilerMesh.visible = custom.spoilerEnabled;
  }
}

export function syncVehicleRigVisuals(
  rig: ArticulatedVehicleRig,
  vehicle: VehicleEntityState,
  blinkPhaseOn: boolean
): void {
  rig.root.position.set(vehicle.x, vehicle.y, vehicle.z);
  rig.root.rotation.y = vehicle.yaw;

  // Suspension tilt on sprung chassis only (tires remain planted flush on road!)
  rig.chassisTiltGroup.position.y = vehicle.suspension.verticalBounceM;
  rig.chassisTiltGroup.rotation.x = vehicle.suspension.pitchRad;
  rig.chassisTiltGroup.rotation.z = vehicle.suspension.rollRad;

  for (const w of rig.wheels) {
    if (w.isFront) {
      w.steerPivot.rotation.y = vehicle.steerAngleRad;
    }
    w.spinGroup.rotation.x = -vehicle.wheelSpinRad;
  }

  if (rig.steeringWheel) {
    rig.steeringWheel.rotation.z = vehicle.steerAngleRad * 2.4;
  }

  rig.materials.headlight.emissiveIntensity = vehicle.lighting.headlights ? 2.5 : 0.16;
  rig.headlightBeamGroup.visible = vehicle.lighting.headlights && vehicle.lod !== 'FAR';
  rig.materials.beamMat.opacity = vehicle.lighting.headlights ? 0.16 : 0;

  rig.materials.taillight.emissiveIntensity = vehicle.lighting.brakeLights
    ? 3.0
    : vehicle.lighting.tailLights
      ? 1.15
      : 0.12;
  rig.materials.reverseLight.emissiveIntensity = vehicle.lighting.reverseLights ? 2.4 : 0.05;
  rig.materials.leftIndicator.emissiveIntensity =
    vehicle.lighting.leftIndicator && blinkPhaseOn ? 2.8 : 0.08;
  rig.materials.rightIndicator.emissiveIntensity =
    vehicle.lighting.rightIndicator && blinkPhaseOn ? 2.8 : 0.08;
  rig.materials.domeMat.emissiveIntensity = vehicle.lighting.interiorLight ? 1.4 : 0.05;
}

export function setDriverDoorOpen(rig: ArticulatedVehicleRig, openAmount: number): void {
  const amount = THREE.MathUtils.clamp(openAmount, 0, 1);
  rig.driverDoorPivot.rotation.y = amount * 0.64;
}

export function disposeVehicleRig(rig: ArticulatedVehicleRig): void {
  for (const g of rig.disposables.geometries) g.dispose();
  for (const m of rig.disposables.materials) m.dispose();
}
