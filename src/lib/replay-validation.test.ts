import { expect, it } from "vitest";
import { validateRooms } from "./database";
import { PRACTICE_ROUTES } from "./constants";
import { encodeCollection, parseUpload } from "./replay";
import { validRoom } from "@/test/replay-fixture";
it("accepts a complete 30 FPS room recording after RTMC export and import", () => {
  const room = validRoom();
  expect(validateRooms(parseUpload("run.rtmc", Buffer.from(encodeCollection([room]))), PRACTICE_ROUTES)).toHaveLength(1);
});
it("rejects two stationary frames claiming a 0.001 second completion", () => {
  const room = validRoom(); room.totalTime = 0.001; room.frames = [[1,2],[1,2]]; room.frameStates = room.frameStates.slice(0,2).map(state => ({...state,x:1,y:2}));
  expect(() => validateRooms([room], PRACTICE_ROUTES)).toThrow("entrance and official exit");
});
it("rejects altered times even when route and endpoints match", () => {
  const room = validRoom(); room.totalTime = 0.001;
  expect(() => validateRooms([room], PRACTICE_ROUTES)).toThrow("30 FPS");
});
it("rejects a truncated path that never reaches the room exit", () => {
  const room = validRoom(); room.frames = room.frames.slice(0,181); room.frameStates = room.frameStates.slice(0,181); room.totalTime = 6;
  expect(() => validateRooms([room], PRACTICE_ROUTES)).toThrow("entrance and official exit");
});
it("rejects teleporting from entrance to exit in only two frames", () => {
  const room = validRoom(); room.frames = [room.frames[0],room.frames.at(-1)!]; room.frameStates = [room.frameStates[0],room.frameStates.at(-1)!];room.totalTime=1/30;
  expect(() => validateRooms([room], PRACTICE_ROUTES)).toThrow("shorter than the recorded movement");
});
