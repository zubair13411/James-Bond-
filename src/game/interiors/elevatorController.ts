import * as THREE from 'three';

export function findNearestInteriorElevator(
  root: THREE.Object3D,
  playerX: number,
  playerZ: number,
  interactionRadius = 2.4
): THREE.Group | null {
  if (!Number.isFinite(playerX) || !Number.isFinite(playerZ) || !Number.isFinite(interactionRadius)) return null;
  const radius = THREE.MathUtils.clamp(interactionRadius, 0.5, 5);
  let nearest: THREE.Group | null = null;
  let nearestDistance = radius;
  root.traverse((node) => {
    if (!(node instanceof THREE.Group) || !node.userData.interiorElevator) return;
    const distance = Math.hypot(node.position.x - playerX, node.position.z - playerZ);
    if (distance <= nearestDistance) {
      nearest = node;
      nearestDistance = distance;
    }
  });
  return nearest;
}

/** Paired call-door interaction only; the current room layouts remain single-floor. */
export function interactWithNearestInteriorElevator(
  root: THREE.Object3D,
  playerX: number,
  playerZ: number,
  interactionRadius = 2.4
): boolean {
  const elevator = findNearestInteriorElevator(root, playerX, playerZ, interactionRadius);
  if (!elevator) return false;
  const leftDoor = elevator.getObjectByName('elevator-door-left');
  const rightDoor = elevator.getObjectByName('elevator-door-right');
  if (!leftDoor || !rightDoor) return false;

  const isOpen = Boolean(elevator.userData.elevatorOpen);
  const leftBase = elevator.userData.elevatorLeftDoorBase as [number, number, number] | undefined;
  const rightBase = elevator.userData.elevatorRightDoorBase as [number, number, number] | undefined;
  const leftOrigin = leftBase ?? [leftDoor.position.x, leftDoor.position.y, leftDoor.position.z];
  const rightOrigin = rightBase ?? [rightDoor.position.x, rightDoor.position.y, rightDoor.position.z];
  elevator.userData.elevatorLeftDoorBase = leftOrigin;
  elevator.userData.elevatorRightDoorBase = rightOrigin;
  const requestedSlide = Number(elevator.userData.elevatorDoorSlideMeters ?? 0.78);
  const slide = Number.isFinite(requestedSlide) ? THREE.MathUtils.clamp(requestedSlide, 0.35, 1.1) : 0.78;
  const nextOpen = !isOpen;
  leftDoor.position.set(leftOrigin[0] + (nextOpen ? -slide : 0), leftOrigin[1], leftOrigin[2]);
  rightDoor.position.set(rightOrigin[0] + (nextOpen ? slide : 0), rightOrigin[1], rightOrigin[2]);
  elevator.userData.elevatorOpen = nextOpen;

  const screen = elevator.getObjectByName('elevator-indicator-screen') as THREE.Mesh | undefined;
  const materials = Array.isArray(screen?.material) ? screen.material : screen?.material ? [screen.material] : [];
  for (const material of materials) {
    if (material instanceof THREE.MeshStandardMaterial) {
      material.emissive.setHex(nextOpen ? 0x2c9d76 : 0x2b91be);
      material.emissiveIntensity = nextOpen ? 1.25 : 0.8;
      material.needsUpdate = true;
    }
  }
  elevator.userData.lastInteraction = nextOpen ? 'opened' : 'closed';
  return true;
}
