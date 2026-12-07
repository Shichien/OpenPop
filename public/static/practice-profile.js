export function emptyProfile() {
  return { schemaVersion: 1, selected: 0, slots: Array(9).fill(null), noclip: false, infiniteHealth: false, infiniteSoul: false };
}

export function createPracticeProfileStore(version, { fetch: request = globalThis.fetch, storage = globalThis.localStorage, onError = console.error } = {}) {
  let owner;
  let writes = Promise.resolve();
  const accountKey = userId => `openpop-practice:pending:${userId}:${version}:v1`;
  const guestKey = `openpop-practice:guest:${version}:v1`;
  async function responseJson(response) {
    const body = await response.json();
    if (!response.ok) throw new Error(body.detail || `Practice save failed (${response.status})`);
    return body;
  }
  return {
    async load() {
      await writes;
      const body = await responseJson(await request(`/api/practice/profile?version=${encodeURIComponent(version)}`, { cache: "no-store", credentials: "same-origin" }));
      owner = body.userId;
      if (owner !== null) {
        const pending = storage.getItem(accountKey(owner));
        if (pending) {
          await responseJson(await request("/api/practice/profile", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: pending }));
          storage.removeItem(accountKey(owner));
          return JSON.parse(pending).profile;
        }
      }
      const profile = owner === null ? JSON.parse(storage.getItem(guestKey) || "null") : body.profile;
      return profile || emptyProfile();
    },
    save(profile) {
      if (owner === undefined) throw new Error("Practice profile has not loaded");
      if (owner === null) {
        storage.setItem(guestKey, JSON.stringify(profile));
        return Promise.resolve();
      }
      const body = JSON.stringify({ version, userId: owner, profile });
      const key = accountKey(owner);
      storage.setItem(key, body);
      // Serialize writes: a slow older request must not overwrite a newer slot.
      const operation = writes.then(async () => {
        const result = await responseJson(await request("/api/practice/profile", {
          method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body,
        }));
        if (storage.getItem(key) === body) storage.removeItem(key);
        return result;
      });
      writes = operation.catch(onError);
      return operation;
    },
    flush() { return writes; },
  };
}
