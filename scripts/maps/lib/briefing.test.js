import { describe, expect, it } from 'vitest';
import { parseBriefing } from './briefing.js';

const FILE = 'bai/source.yaml';
const goal = { vi: 'Về đích.' };
const rule = { vi: 'Giữ làn.' };

describe('parseBriefing', () => {
  it('keeps a goal, one to four rules and the actions in their order', () => {
    expect(parseBriefing({ goal, rules: [rule] }, FILE)).toEqual({ goal, rules: [rule] });
    const full = { goal: { vi: 'a', en: 'b' }, rules: [rule, rule, rule, rule], actions: ['lightsCycle', 'brake'] };
    expect(parseBriefing(full, FILE)).toEqual(full);
  });

  it.each([
    ['no mapping', 'Về đích.', /briefing: expected a mapping/u],
    ['no goal', { rules: [rule] }, /briefing\.goal/u],
    ['a blank goal', { goal: { vi: ' ' }, rules: [rule] }, /briefing\.goal\.vi/u],
    ['no rules', { goal }, /1 to 4 rules/u],
    ['an empty rule list', { goal, rules: [] }, /1 to 4 rules/u],
    ['five rules', { goal, rules: [rule, rule, rule, rule, rule] }, /1 to 4 rules/u],
    ['a rule that is a bare string', { goal, rules: ['Giữ làn.'] }, /rules\[0\]/u],
    ['an action list that is one name', { goal, rules: [rule], actions: 'horn' }, /expected a list/u],
    ['an unknown action', { goal, rules: [rule], actions: ['brake', 'fly'] }, /actions\[1\]: expected one of/u],
    ['a repeated action', { goal, rules: [rule], actions: ['brake', 'brake'] }, /listed twice/u],
    ['an unknown key', { goal, rules: [rule], action: ['brake'] }, /unknown key action/u],
  ])('rejects %s', (_name, value, message) => {
    expect(() => parseBriefing(value, FILE)).toThrow(message);
  });
});
