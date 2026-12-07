// Picture URLs for the sign-in providers. Both providers host an account image, so the site never
// has to make one up (initials, coloured circles); an empty result only happens for a broken profile.

export function githubAvatarUrl(login: string, apiAvatar: string): string {
  const known = apiAvatar.trim();
  if (known) return known;
  const name = login.trim();
  // github.com/<login>.png always resolves to the account picture, mirrored by the API field above.
  return name ? `https://github.com/${encodeURIComponent(name)}.png?size=128` : "";
}

export function discordAvatarUrl(providerUserId: string, hash: string): string {
  const id = providerUserId.trim();
  const picture = hash.trim();
  if (id && picture) return `https://cdn.discordapp.com/avatars/${id}/${picture}.png?size=128`;
  return id ? discordDefaultAvatar(id) : "";
}

// Members without a custom picture get one of six stock avatars, chosen from the snowflake.
export function discordDefaultAvatar(providerUserId: string): string {
  const id = providerUserId.trim();
  if (!id) return "";
  try {
    const index = Number((BigInt(id) >> 22n) % 6n);
    if (Number.isFinite(index) && index >= 0) return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
  } catch {
    // Not a snowflake: fall back to the first stock avatar below.
  }
  return "https://cdn.discordapp.com/embed/avatars/0.png";
}
