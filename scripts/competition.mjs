// Shared by Studio, the standalone uploader, the CLI and the exported compiler.
// Resolve a missing year once at creation. Resuming a job must use its saved year.
export const currentYear = () => String(new Date().getUTCFullYear());
export const validYear = (year) =>
  (typeof year === 'string' || Number.isInteger(year)) && /^20\d{2}$/.test(String(year));
export const validTeamName = (team) =>
  typeof team === 'string' && team.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(team);

const invalid = (message) => Object.assign(new Error(message), { status: 400 });

/** @param {string} input */
export function parseTeamInput(input) {
  const raw = input.trim().toLowerCase();
  // Only an exact wiki host may supply a year. Accept copied subpage links too.
  const match = raw.match(
    /^(?:https?:\/\/)?(?:(20\d{2})\.)?igem\.wiki\/([a-z0-9-]+)(?:\/[^\s\\?#]*)?(?:[?#][^\s]*)?$/,
  );
  return { team: match?.[2] ?? raw, year: match?.[1] };
}

export function wikiOrigin(year) {
  if (!validYear(year)) throw invalid('Enter a four-digit competition year.');
  return 'https://' + year + '.igem.wiki';
}

/** @param {string} input @param {number|string} [selectedYear] */
export function destination(input, selectedYear) {
  if (typeof input !== 'string' || input.length > 2048)
    throw invalid('Enter your registered iGEM team URL name or a full wiki URL.');
  const { team, year: detected } = parseTeamInput(input);
  if (!validTeamName(team))
    throw invalid('Enter your registered iGEM team URL name or a full wiki URL.');
  if (selectedYear !== undefined && !validYear(selectedYear))
    throw invalid('Enter a four-digit competition year.');
  if (detected && selectedYear !== undefined && detected !== String(selectedYear))
    throw invalid('The competition year does not match the wiki URL.');
  const year = detected ?? String(selectedYear ?? currentYear());
  const namespace = year + '/' + team;
  return {
    year, team, namespace,
    repository: 'https://gitlab.igem.org/' + namespace,
    wiki: wikiOrigin(year) + '/' + team + '/',
  };
}

// Legacy bundles already record the year in the canonical repository URL.
export function fromConfig(config) {
  const match = typeof config?.repository === 'string' &&
    config.repository.match(/^https:\/\/gitlab\.igem\.org\/(20\d{2})\/([a-z0-9-]+)$/);
  if (!match || !validTeamName(config.teamSlug) || config.teamSlug !== match[2])
    throw invalid('Repository must match the registered iGEM team slug.');
  const target = destination(config.teamSlug, config.year === undefined ? match[1] : config.year);
  if (target.repository !== config.repository)
    throw invalid('Repository must match the competition year and team slug.');
  return target;
}
