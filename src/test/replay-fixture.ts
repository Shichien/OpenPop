import type { RecordedRoom } from "@/lib/replay";
export function validRoom(): RecordedRoom {
  const totalTime = 12;
  const frames = Array.from({length:361}, (_, index) => [297 + (78 - 297) * index / 360, 12 + (45 - 12) * index / 360] as [number, number]);
  return { key: {sceneName:"White_Palace_18",entryFromScene:"White_Palace_06",exitToScene:"White_Palace_17"}, totalTime, frames,
    frameStates: frames.map(([x,y]) => ({x,y,facingRight:false,animClip:"Run",animFrame:0,action:"run"})), actionSequence:[] };
}
