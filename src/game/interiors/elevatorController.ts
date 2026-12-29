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

function resolveElevatorDoors(elevator: THREE.Group): {
  leftDoor: THREE.Object3D;
  rightDoor: THREE.Object3D;
  leftOrigin: [number, number, number];
  rightOrigin: [number, number, number];
  slide: number;
} | null {
  const leftDoor = elevator.getObjectByName('elevator-door-left');
  const rightDoor = elevator.getObjectByName('elevator-door-right');
  if (!leftDoor || !rightDoor) return null;

  const leftBase = elevator.userData.elevatorLeftDoorBase as [number, number, number] | undefined;
  const rightBase = elevator.userData.elevatorRightDoorBase as [number, number, number] | undefined;
  const leftOrigin = leftBase ?? [leftDoor.position.x, leftDoor.position.y, leftDoor.position.z];
  const rightOrigin = rightBase ?? [rightDoor.position.x, rightDoor.position.y, rightDoor.position.z];
  elevator.userData.elevatorLeftDoorBase = leftOrigin;
  elevator.userData.elevatorRightDoorBase = rightOrigin;
  const requestedSlide = Number(elevator.userData.elevatorDoorSlideMeters ?? 0.78);
  const slide = Number.isFinite(requestedSlide) ? THREE.MathUtils.clamp(requestedSlide, 0.35, 1.1) : 0.78;
  return { leftDoor, rightDoor, leftOrigin, rightOrigin, slide };
}

/** Requests a door cycle; the engine advances the paired doors smoothly per frame. */
export function interactWithNearestInteriorElevator(
  root: THREE.Object3D,
  playerX: number,
  playerZ: number,
  interactionRadius = 2.4
): boolean {
  const elevator = findNearestInteriorElevator(root, playerX, playerZ, interactionRadius);
  if (!elevator) return false;
  const doors = resolveElevatorDoors(elevator);
  if (!doors) return false;

  const currentlyTargetedOpen = Boolean(elevator.userData.elevatorTargetOpen ?? elevator.userData.elevatorOpen);
  const nextOpen = !currentlyTargetedOpen;
  elevator.userData.elevatorDoorProgress = THREE.MathUtils.clamp(
    Number(elevator.userData.elevatorDoorProgress ?? (elevator.userData.elevatorOpen ? 1 : 0)),
    0,
    1
  );
  elevator.userData.elevatorTargetOpen = nextOpen;
  elevator.userData.lastInteraction = nextOpen ? 'opening' : 'closing';

  const screen = elevator.getObjectByName('elevator-indicator-screen') as THREE.Mesh | undefined;
  const materials = Array.isArray(screen?.material) ? screen.material : screen?.material ? [screen.material] : [];
  for (const material of materials) {
    if (material instanceof THREE.MeshStandardMaterial) {
      material.emissive.setHex(nextOpen ? 0x2c9d76 : 0x2b91be);
      material.emissiveIntensity = nextOpen ? 1.25 : 0.8;
      material.needsUpdate = true;
    }
  }
  return true;
}

/** Advances paired lift doors with a deterministic, frame-rate-independent travel speed. */
export function updateInteriorElevators(root: THREE.Object3D, deltaSeconds: number): void {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;
  const dt = Math.min(deltaSeconds, 0.1);
  root.traverse((node) => {
    if (!(node instanceof THREE.Group) || !node.userData.interiorElevator) return;
    const doors = resolveElevatorDoors(node);
    if (!doors) return;

    const current = THREE.MathUtils.clamp(Number(node.userData.elevatorDoorProgress ?? 0), 0, 1);
    const target = Boolean(node.userData.elevatorTargetOpen ?? node.userData.elevatorOpen) ? 1 : 0;
    const step = dt * 2.4;
    const progress = current < target ? Math.min(current + step, target) : Math.max(current - step, target);
    node.userData.elevatorDoorProgress = progress;
    doors.leftDoor.position.set(
      doors.leftOrigin[0] - doors.slide * progress,
      doors.leftOrigin[1],
      doors.leftOrigin[2]
    );
    doors.rightDoor.position.set(
      doors.rightOrigin[0] + doors.slide * progress,
      doors.rightOrigin[1],
      doors.rightOrigin[2]
    );

    if (Math.abs(progress - target) < 0.0001) {
      node.userData.elevatorOpen = target === 1;
      node.userData.lastInteraction = target === 1 ? 'opened' : 'closed';
    }
  });
}
