import config from "../vitest.config.ts";
import { mergeConfig } from "vitest/config";
export default mergeConfig(config,{test:{include:["tools/verify_recorded_rooms.test.ts"]}});
