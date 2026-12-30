/** `<team>/<name>`. The prefix keeps a team's rules apart from built-in ones that are added later. */
export type TeamRuleName = `${string}/${string}`;

const TEAM_RULE_NAME = /^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/;

export function isTeamRuleName(name: string): name is TeamRuleName {
  return TEAM_RULE_NAME.test(name);
}
