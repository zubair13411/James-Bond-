import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { findNearestInteriorElevator, interactWithNearestInteriorElevator, updateInteriorElevators } from '../../game/interiors/elevatorController';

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

test('animates both elevator doors smoothly and updates the illuminated floor indicator', () => {
  const { room, elevator, leftDoor, rightDoor, screen } = buildElevatorFixture();
  const leftX = leftDoor.position.x;
  const rightX = rightDoor.position.x;
  const material = screen.material as THREE.MeshStandardMaterial;
  assert.equal(interactWithNearestInteriorElevator(room, 1.25, -2.5), true);
  assert.equal(elevator.userData.elevatorOpen, undefined, 'door state should not jump before the animation runs');
  assert.equal(leftDoor.position.x, leftX);
  assert.equal(rightDoor.position.x, rightX);
  assert.equal(material.emissive.getHex(), 0x2c9d76);

  updateInteriorElevators(room, 0.1);
  assert.ok(leftDoor.position.x < leftX, 'left door should begin sliding smoothly');
  assert.ok(rightDoor.position.x > rightX, 'right door should begin sliding smoothly');
  assert.ok(leftDoor.position.x > leftX - 0.78, 'doors should not teleport to their final positions');
  updateInteriorElevators(room, 0.1);
  updateInteriorElevators(room, 0.1);
  updateInteriorElevators(room, 0.1);
  updateInteriorElevators(room, 0.1);
  assert.equal(elevator.userData.elevatorOpen, true);
  assert.ok(Math.abs(leftDoor.position.x - (leftX - 0.78)) < 0.0001);
  assert.ok(Math.abs(rightDoor.position.x - (rightX + 0.78)) < 0.0001);

  assert.equal(interactWithNearestInteriorElevator(room, 1.25, -2.5), true);
  updateInteriorElevators(room, 0.1);
  assert.ok(leftDoor.position.x > leftX - 0.78, 'left door should slide back toward the closed position');
  assert.ok(rightDoor.position.x < rightX + 0.78, 'right door should slide back toward the closed position');
  updateInteriorElevators(room, 0.1);
  updateInteriorElevators(room, 0.1);
  updateInteriorElevators(room, 0.1);
  updateInteriorElevators(room, 0.1);
  assert.equal(elevator.userData.elevatorOpen, false);
  assert.ok(Math.abs(leftDoor.position.x - leftX) < 0.0001);
  assert.ok(Math.abs(rightDoor.position.x - rightX) < 0.0001);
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

test('reverses an in-progress elevator door movement when the player changes the command', () => {
  const { room, elevator, leftDoor, rightDoor } = buildElevatorFixture();
  const leftX = leftDoor.position.x;
  const rightX = rightDoor.position.x;
  assert.equal(interactWithNearestInteriorElevator(room, 1.25, -2.5), true);
  updateInteriorElevators(room, 0.1);
  const halfway = leftDoor.position.x;
  assert.ok(halfway < leftX);
  assert.equal(interactWithNearestInteriorElevator(room, 1.25, -2.5), true);
  updateInteriorElevators(room, 0.1);
  assert.ok(leftDoor.position.x > halfway, 'door should reverse toward its closed origin');
  assert.ok(rightDoor.position.x < rightX + 0.78);
});
