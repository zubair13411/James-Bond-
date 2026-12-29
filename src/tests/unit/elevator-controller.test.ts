import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { interactWithNearestInteriorElevator } from '../../game/interiors/elevatorController';

function makeElevator(x = 0, z = 0): THREE.Group {
  const elevator = new THREE.Group();
  elevator.name = 'interior-prop-test-elevator';
  elevator.position.set(x, 0, z);
  elevator.userData.interiorElevator = true;
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.4, 0.08), new THREE.MeshStandardMaterial());
  left.name = 'elevator-door-left';
  left.position.set(-0.4, 1.2, 0);
  const right = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.4, 0.08), new THREE.MeshStandardMaterial());
  right.name = 'elevator-door-right';
  right.position.set(0.4, 1.2, 0);
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.13, 0.02), new THREE.MeshStandardMaterial({
    emissive: new THREE.Color(0x2b91be),
    emissiveIntensity: 0.8,
  }));
  screen.name = 'elevator-indicator-screen';
  elevator.add(left, right, screen);
  return elevator;
}

test('interior lift doors slide open and close only within interaction range', () => {
  const root = new THREE.Group();
  const elevator = makeElevator(1.2, -0.6);
  root.add(elevator);
  const left = elevator.getObjectByName('elevator-door-left')!;
  const right = elevator.getObjectByName('elevator-door-right')!;

  assert.equal(interactWithNearestInteriorElevator(root, 8, 8), false);
  assert.equal(interactWithNearestInteriorElevator(root, 1.2, -0.6), true);
  assert.equal(elevator.userData.elevatorOpen, true);
  assert.ok(left.position.x < -0.4);
  assert.ok(right.position.x > 0.4);
  assert.equal(elevator.userData.lastInteraction, 'opened');

  assert.equal(interactWithNearestInteriorElevator(root, 1.2, -0.6), true);
  assert.equal(elevator.userData.elevatorOpen, false);
  assert.equal(left.position.x, -0.4);
  assert.equal(right.position.x, 0.4);
  assert.equal(elevator.userData.lastInteraction, 'closed');
});

test('nearest lift is selected when an interior contains multiple elevators', () => {
  const root = new THREE.Group();
  const far = makeElevator(0, 0);
  const near = makeElevator(9, 0);
  root.add(far, near);
  assert.equal(interactWithNearestInteriorElevator(root, 8.7, 0), true);
  assert.equal(near.userData.elevatorOpen, true);
  assert.equal(Boolean(far.userData.elevatorOpen), false);
});

test('unusable or invalid lift positions are rejected safely', () => {
  const root = new THREE.Group();
  const malformed = new THREE.Group();
  malformed.userData.interiorElevator = true;
  root.add(malformed);
  assert.equal(interactWithNearestInteriorElevator(root, 0, 0), false);
  assert.equal(interactWithNearestInteriorElevator(root, Number.NaN, 0), false);
});
