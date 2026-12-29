import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { findNearestInteriorElevator, interactWithNearestInteriorElevator } from '../../game/interiors/elevatorController';

function buildElevatorFixture() {
  const room = new THREE.Group();
  const elevator = new THREE.Group();
  elevator.position.set(1.25, 0, -2.5);
  elevator.userData.interiorElevator = true;
  elevator.userData.elevatorDoorSlideMeters = 0.78;
  const leftDoor = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.4, 0.08), new THREE.MeshStandardMaterial());
  leftDoor.name = 'elevator-door-left';
  leftDoor.position.set(-0.37, 1.2, 0.04);
  const rightDoor = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.4, 0.08), new THREE.MeshStandardMaterial());
  rightDoor.name = 'elevator-door-right';
  rightDoor.position.set(0.37, 1.2, 0.04);
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.13, 0.02), new THREE.MeshStandardMaterial());
  screen.name = 'elevator-indicator-screen';
  elevator.add(leftDoor, rightDoor, screen);
  room.add(elevator);
  return { room, elevator, leftDoor, rightDoor, screen };
}

test('finds only a tagged elevator inside the interaction radius', () => {
  const { room, elevator } = buildElevatorFixture();
  assert.equal(findNearestInteriorElevator(room, 1.25, -2.5), elevator);
  assert.equal(findNearestInteriorElevator(room, 10, 10), null);
  assert.equal(findNearestInteriorElevator(room, Number.NaN, 0), null);
});

test('opens and closes both doors and changes the illuminated floor indicator', () => {
  const { room, elevator, leftDoor, rightDoor, screen } = buildElevatorFixture();
  const leftX = leftDoor.position.x;
  const rightX = rightDoor.position.x;
  const material = screen.material as THREE.MeshStandardMaterial;
  assert.equal(interactWithNearestInteriorElevator(room, 1.25, -2.5), true);
  assert.equal(elevator.userData.elevatorOpen, true);
  assert.ok(leftDoor.position.x < leftX);
  assert.ok(rightDoor.position.x > rightX);
  assert.equal(material.emissive.getHex(), 0x2c9d76);
  assert.equal(interactWithNearestInteriorElevator(room, 1.25, -2.5), true);
  assert.equal(elevator.userData.elevatorOpen, false);
  assert.equal(leftDoor.position.x, leftX);
  assert.equal(rightDoor.position.x, rightX);
  assert.equal(material.emissive.getHex(), 0x2b91be);
});

test('rejects untagged, incomplete, or out-of-range elevator props', () => {
  const room = new THREE.Group();
  const untagged = new THREE.Group();
  untagged.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  room.add(untagged);
  assert.equal(findNearestInteriorElevator(room, 0, 0), null);
  assert.equal(interactWithNearestInteriorElevator(room, 0, 0), false);
  const incomplete = new THREE.Group();
  incomplete.userData.interiorElevator = true;
  room.add(incomplete);
  assert.equal(interactWithNearestInteriorElevator(room, 0, 0), false);
  assert.equal(interactWithNearestInteriorElevator(room, 100, 100), false);
});
