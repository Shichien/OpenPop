export function uploadReplayFile(file: File, metadata?: {game_version?: string; player_name?: string; assisted?: boolean}): Promise<Response>;
export function readJsonResponse(response: Response, context: string): Promise<any>;
