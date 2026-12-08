import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOARDROOM_SEATS,
  LOUNGE_SPOTS,
  OFFICE_BOUNDS,
  SERVER_CHECK_SPOTS,
} from '../../shared/officeLayout.js';
import { COMPANY_ROSTER } from '../../shared/roster.js';
import { OfficePathfinder } from '../src/pathfinding.js';

test('OfficePathfinder routes cleanly across rooms without out-of-bounds points', () => {
  const pathfinder = new OfficePathfinder();
  const ceo = COMPANY_ROSTER.find((a) => a.id === 'ceo')!;
  const devops = COMPANY_ROSTER.find((a) => a.id === 'devops')!;

  const pathToBoardroom = pathfinder.findPath(ceo.deskPos, BOARDROOM_SEATS[0]);
  assert.ok(pathToBoardroom.length >= 1, 'Expected non-empty path to boardroom');

  const pathToServer = pathfinder.findPath(devops.deskPos, SERVER_CHECK_SPOTS[1]);
  assert.ok(pathToServer.length >= 2, 'Expected multi-waypoint path around walls to server room');

  const pathToLounge = pathfinder.findPath(ceo.deskPos, LOUNGE_SPOTS[0]);
  assert.ok(pathToLounge.length >= 2, 'Expected path from executive suite to coffee lounge');

  for (const pt of [...pathToBoardroom, ...pathToServer, ...pathToLounge]) {
    assert.ok(
      pt.x >= OFFICE_BOUNDS.minX && pt.x <= OFFICE_BOUNDS.maxX,
      `Point x=${pt.x} out of bounds`
    );
    assert.ok(
      pt.z >= OFFICE_BOUNDS.minZ && pt.z <= OFFICE_BOUNDS.maxZ,
      `Point z=${pt.z} out of bounds`
    );
  }
});
