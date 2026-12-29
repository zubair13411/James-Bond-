import * as THREE from 'three';

/**
 * Returns true when the player is close enough to use a generated interior lift.
 * Doors move as a paired visual interaction; the room remains one authored floor.
 */
export function interactWithNearestInteriorElevator(
  root: THREE.Object3D,
  playerX: number,
  playerZ: number,
  interactionRadius = 2.4
): boolean {
  if (!Number.isFinite(playerX) || !Number.isFinite(playerZ)) return false;
  const radius = THREE.MathUtils.clamp(interactionRadius, 0.5, 5);
  let nearest: THREE.Group | null = null;
  let nearestDistance = radius;

  root.traverse((node) => {
    const candidate = node as THREE.Group;
    if (!candidate.userData.interiorElevator) return;
    const distance = Math.hypot(candidate.position.x - playerX, candidate.position.z - playerZ);
    if (distance <= nearestDistance) {
      nearest = candidate;
      nearestDistance = distance;
    }
  });

  if (!nearest) return false;
  const elevator = nearest as THREE.Group;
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

  const slide = Number(elevator.userData.elevatorDoorSlideMeters ?? 0.78);
  const nextOpen = !isOpen;
  leftDoor.position.set(leftOrigin[0] + (nextOpen ? -slide : 0), leftOrigin[1], leftOrigin[2]);
  rightDoor.position.set(rightOrigin[0] + (nextOpen ? slide : 0), rightOrigin[1], rightOrigin[2]);
  elevator.userData.elevatorOpen = nextOpen;

  const screen = elevator.getObjectByName('elevator-indicator-screen') as THREE.Mesh | undefined;
  const material = screen?.material as THREE.MeshStandardMaterial | undefined;
  if (material?.emissive) {
    material.emissive.setHex(nextOpen ? 0x2c9d76 : 0x2b91be);
    material.emissiveIntensity = nextOpen ? 1.25 : 0.8;
    material.needsUpdate = true;
  }
  elevator.userData.lastInteraction = nextOpen ? 'opened' : 'closed';
  return true;
}
