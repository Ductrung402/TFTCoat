export async function checkAppUpdate(
  currentVersion: string,
  feedUrl = '',
  fetchFn = globalThis.fetch,
): Promise<{ available: boolean; currentVersion: string; latestVersion?: string }> {
  if (!feedUrl) {
    return { available: false, currentVersion };
  }
  try {
    const res = await fetchFn(feedUrl, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return { available: false, currentVersion };
    const data = (await res.json()) as { version?: string };
    const latest = data.version;
    return {
      available: Boolean(latest && latest !== currentVersion),
      currentVersion,
      latestVersion: latest,
    };
  } catch {
    return { available: false, currentVersion };
  }
}
