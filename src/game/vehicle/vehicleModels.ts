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

  const isHatch = vehicle.category === 'hatchback';
  const isTaxi = vehicle.category === 'taxi';
  const isVan = vehicle.modelId === 'service-van';
  const bodyLen = isVan ? 4.72 : isHatch ? 3.95 : isTaxi ? 4.58 : 4.55;
  const bodyWidth = isVan ? 1.92 : isHatch ? 1.78 : isTaxi ? 1.94 : 1.9;
  const wheelRadius = vehicle.physics.wheelRadiusMeters;
  const axleZFront = -bodyLen * 0.315;
  const axleZRear = bodyLen * 0.315;
  const trackHalf = bodyWidth * 0.49;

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

  // Lower body shell + sculpted bonnet + rear deck
  const lowerBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bodyWidth, 0.54, bodyLen)),
    bodyMat
  );
  lowerBody.position.y = 0.56;
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;

  const frontBumper = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bodyWidth * 0.98, 0.22, 0.14)),
    trimMat
  );
  frontBumper.position.set(0, 0.38, -bodyLen * 0.5 - 0.03);

  const rearBumper = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bodyWidth * 0.98, 0.22, 0.14)),
    trimMat
  );
  rearBumper.position.set(0, 0.38, bodyLen * 0.5 + 0.03);

  const cabinLen = isVan ? 2.25 : isHatch ? 2.15 : isTaxi ? 2.35 : 2.15;
  const cabinZ = isVan ? -0.42 : isHatch ? 0.28 : 0.14;
  const cabinHeight = isVan ? 0.88 : isTaxi ? 0.62 : 0.52;
  const cabin = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bodyWidth * 0.84, cabinHeight, cabinLen)),
    bodyMat
  );
  cabin.position.set(0, 0.83 + cabinHeight * 0.5, cabinZ);
  cabin.castShadow = true;

  const windshield = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bodyWidth * 0.8, cabinHeight * 0.76, cabinLen + 0.05)),
    glassMat
  );
  windshield.position.set(0, 0.83 + cabinHeight * 0.48, cabinZ);

  const grille = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bodyWidth * 0.48, 0.22, 0.07)),
    trimMat
  );
  grille.position.set(0, 0.56, -bodyLen * 0.5 - 0.02);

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

  chassisTiltGroup.add(
    lowerBody,
    frontBumper,
    rearBumper,
    cabin,
    windshield,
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
  driverDoorHandle.position.set(0.052, 0.055, 0.70);
  driverDoorHandle.userData.isDriverDoorHandle = true;
  driverDoorPivot.add(driverDoorPanel, driverDoorGlass, driverDoorHandle);
  chassisTiltGroup.add(driverDoorPivot);

  // Optional rear lip spoiler (toggleable via customization)
  const spoilerMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bodyWidth * 0.82, 0.07, 0.24)),
    bodyMat
  );
  spoilerMesh.position.set(0, 0.89, bodyLen * 0.45);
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

  // Headlights, taillights, reverse lights, and left/right indicators
  const hlGeo = trackGeo(new THREE.BoxGeometry(0.3, 0.12, 0.07));
  const tlGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.1, 0.07));
  const revGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.08, 0.07));
  const indGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.08, 0.07));

  for (const side of [-1, 1] as const) {
    const sx = side * (bodyWidth * 0.35);
    const hl = new THREE.Mesh(hlGeo, headlightMat);
    hl.position.set(sx, 0.62, -bodyLen * 0.5 - 0.02);

    const tl = new THREE.Mesh(tlGeo, taillightMat);
    tl.position.set(sx, 0.64, bodyLen * 0.5 + 0.02);

    const rl = new THREE.Mesh(revGeo, reverseMat);
    rl.position.set(sx * 0.68, 0.53, bodyLen * 0.5 + 0.025);

    const indMat = side < 0 ? leftIndMat : rightIndMat;
    const fInd = new THREE.Mesh(indGeo, indMat);
    fInd.position.set(side * (bodyWidth * 0.45), 0.5, -bodyLen * 0.5 - 0.02);
    const rInd = new THREE.Mesh(indGeo, indMat);
    rInd.position.set(side * (bodyWidth * 0.45), 0.5, bodyLen * 0.5 + 0.02);

    chassisTiltGroup.add(hl, tl, rl, fInd, rInd);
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
  const tireGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.24, 18));
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius * 0.58, wheelRadius * 0.58, 0.255, 12));
  rimGeo.rotateZ(Math.PI / 2);
  const spokeGeo = trackGeo(new THREE.BoxGeometry(0.265, wheelRadius * 1.05, 0.05));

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
      const spokeA = new THREE.Mesh(spokeGeo, rimMat);
      const spokeB = new THREE.Mesh(spokeGeo, rimMat);
      spokeB.rotation.x = Math.PI / 2;

      spinGroup.add(tire, rim, spokeA, spokeB);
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
