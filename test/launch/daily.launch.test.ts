// Point 5 of the finish line (docs/acceptance.md, level 3): the daily check runs on GitHub, it opened one
// pull request for a change planted on purpose, and then it stayed silent for 14 days.
//
// Runs on three days, each time with what is known by then:
//   the launch day:       npm run launch:daily                                   D1, D2
//   the day after:        LAUNCH_SINCE=<release time> LAUNCH_PLANTED=<time the test tag was published>
//                         LAUNCH_PLANTED_NAME=<the tag's or its cookie's name> npm run launch:daily      D1 to D4
//   14 days after that:   the same, and LAUNCH_QUIET_SINCE=<time the planted change was removed>       all
// A test whose date is not given yet fails and says which date it waits for. Reads GitHub through `gh`.
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { profile } from './kit.js';

const WORKFLOW = 'keksdose.yml';
const BRANCH = 'keksdose/findings';

const gh = <T>(...args: string[]): T => JSON.parse(execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })) as T;
const since = (name: 'LAUNCH_SINCE' | 'LAUNCH_QUIET_SINCE' | 'LAUNCH_PLANTED', what: string): number => {
  const value = process.env[name];
  if (!value) throw new Error(`Not reached yet: set ${name} to ${what} (an ISO time, for example 2026-12-29T09:00:00Z).`);
  const time = Date.parse(value);
  if (Number.isNaN(time)) throw new Error(`${name} is no time: "${value}".`);
  return time;
};

interface Run {
  databaseId: number;
  createdAt: string;
  event: string;
  status: string;
  conclusion: string;
}
interface Pull {
  number: number;
  createdAt: string;
  updatedAt: string;
  state: string;
  title: string;
  body: string;
}

const runs = () => gh<Run[]>('run', 'list', '-R', profile.github, '--workflow', WORKFLOW, '--limit', '100', '--json', 'databaseId,createdAt,event,status,conclusion');
const pulls = () => gh<Pull[]>('pr', 'list', '-R', profile.github, '--head', BRANCH, '--state', 'all', '--limit', '100', '--json', 'number,createdAt,updatedAt,state,title,body');
const after = (time: number) => (entry: { createdAt: string }) => Date.parse(entry.createdAt) >= time;
const done = (run: Run) => run.status === 'completed' && run.conclusion !== 'cancelled' && run.conclusion !== 'skipped';

describe(`Point 5 · the daily check of ${profile.github}`, () => {
  it('D1 the workflow is on the default branch, and switched on', () => {
    const workflow = gh<{ path: string; state: string }>('api', `repos/${profile.github}/actions/workflows/${WORKFLOW}`);
    expect(workflow.path).toBe(`.github/workflows/${WORKFLOW}`);
    expect(workflow.state, 'the workflow, or Actions in the repository, is switched off').toBe('active');
  });

  it('D2 GitHub Actions may open pull requests in the repository', () => {
    const setting = gh<{ can_approve_pull_request_reviews: boolean }>('api', `repos/${profile.github}/actions/permissions/workflow`);
    expect(setting.can_approve_pull_request_reviews, 'Settings > Actions > General > "Allow GitHub Actions to create and approve pull requests" is off').toBe(true);
  });

  it('D3 since the release it has run and passed', () => {
    const from = since('LAUNCH_SINCE', 'the time of the release');
    const finished = runs().filter(after(from)).filter(done);
    expect(finished.length, 'no finished run since the release').toBeGreaterThan(0);
    expect(finished.filter((run) => run.conclusion !== 'success').map((run) => `${run.createdAt} ${run.event}: ${run.conclusion}`)).toEqual([]);
  });

  it('D4 it opened one pull request for the planted change, and it names that change', () => {
    const planted = since('LAUNCH_PLANTED', 'the time the test tag was published in Tag Manager');
    const name = process.env.LAUNCH_PLANTED_NAME;
    if (!name) throw new Error('Not reached yet: set LAUNCH_PLANTED_NAME to the name of the planted tag or of the cookie it writes.');
    // An open pull request is updated, not opened again: so what counts is the one written to since the tag went live.
    const touched = pulls().filter((pull) => Date.parse(pull.updatedAt) >= planted);
    expect(touched.map((pull) => `#${pull.number} ${pull.title}`), 'pull requests of the daily check written to since the tag was published').toHaveLength(1);
    expect(touched[0]!.body, `the pull request does not name ${name}`).toContain(name);
  });

  it('D5 after the planted change was removed, 14 days of daily runs passed and opened nothing', () => {
    const from = since('LAUNCH_QUIET_SINCE', 'the time the planted change was removed and its pull request closed');
    const scheduled = runs().filter(after(from)).filter(done).filter((run) => run.event === 'schedule');
    // GitHub delays and sometimes drops a scheduled run, so days are counted, not runs.
    const days = new Set(scheduled.filter((run) => run.conclusion === 'success').map((run) => run.createdAt.slice(0, 10)));
    expect(days.size, `${days.size} days with a passed scheduled run so far`).toBeGreaterThanOrEqual(14);
    expect(scheduled.filter((run) => run.conclusion !== 'success').map((run) => `${run.createdAt}: ${run.conclusion}`)).toEqual([]);
    expect(pulls().filter(after(from)).map((pull) => `#${pull.number} ${pull.title}`)).toEqual([]);
    expect(pulls().filter((pull) => pull.state === 'OPEN').map((pull) => `#${pull.number} ${pull.title}`)).toEqual([]);
  });
});
