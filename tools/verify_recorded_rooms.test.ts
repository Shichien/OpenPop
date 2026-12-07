import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validateRooms } from "../src/lib/database";
import { PRACTICE_ROUTES } from "../src/lib/constants";
import { buildActionSequence, encodeCollection, parseUpload } from "../src/lib/replay";
it("accepts actual complete recordings from all four rooms", () => {
 const data=JSON.parse(readFileSync(process.env.OPENPOP_AUDIT_RECORDINGS!,"utf8"));
 for(const replay of [data.current,...data.queue]) {
  const frameStates=replay.frames.map((frame: {x:number;y:number;facingRight:boolean;animClip:string;animFrame:number})=>({...frame,action:"move"}));
  const room={key:{sceneName:replay.sceneName,entryFromScene:replay.entryFromScene,exitToScene:replay.exitToScene},totalTime:replay.totalTime,
    frames:frameStates.map((frame:{x:number;y:number})=>[frame.x,frame.y]as[number,number]),frameStates,actionSequence:buildActionSequence(frameStates)};
  expect(validateRooms(parseUpload("recorded.rtmc",Buffer.from(encodeCollection([room]))),PRACTICE_ROUTES)).toHaveLength(1);
 }
});
