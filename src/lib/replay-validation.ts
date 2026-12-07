import gates from "./practice-gates.json";
import { ReplayParseError, type RecordedRoom } from "./replay";

// Both active Unity projects publish at 30 samples per second. Knight_0.prefab sets
// DASH_SPEED_SHARP=28, the largest horizontal movement speed for these rooms.
const SAMPLES_PER_SECOND = 30;
const MAX_HORIZONTAL_SPEED = 28;
const SAMPLE_TOLERANCE = 2 / SAMPLES_PER_SECOND;
// Includes the original 3.5-unit transition entry offset, hero collider and first/last sample delay.
const GATE_MARGIN = 6;
type Gate = { center: number[]; halfSize: number[] };
function nearGate(point: [number, number], gate: Gate) {
  return point.every((value, axis) => Math.abs(value - gate.center[axis]) <= gate.halfSize[axis] + GATE_MARGIN);
}

export function validateRoomRecording(room: RecordedRoom) {
  const fail = (reason: string): never => { throw new ReplayParseError(`${reason}: ${room.key.sceneName}`); };
  const geometry = gates[room.key.sceneName as keyof typeof gates];
  if (!geometry) fail("Unknown practice room");
  if (room.frameStates.length !== room.frames.length) fail("Replay frame data is incomplete");
  if (room.frames.some(([x,y], index) => !Number.isFinite(x) || !Number.isFinite(y)
    || Math.abs(x) > 327.68 || Math.abs(y) > 327.68
    || room.frameStates[index].x !== x || room.frameStates[index].y !== y)) fail("Invalid replay coordinates");
  const sampledTime = (room.frames.length - 1) / SAMPLES_PER_SECOND;
  if (Math.abs(sampledTime - room.totalTime) > SAMPLE_TOLERANCE) fail("Recording length does not match its 30 FPS room time");
  const first = room.frames[0];
  const last = room.frames.at(-1)!;
  if (!nearGate(first, geometry.entry) || !nearGate(last, geometry.exit)) fail("Recording must cover the room entrance and official exit");
  if (Math.abs(last[0] - first[0]) > room.totalTime * MAX_HORIZONTAL_SPEED + 0.02) fail("Room time is shorter than the recorded movement allows");
}
