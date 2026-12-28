import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  achievements, between, consistency, habitStreak, level, nextDue, splitByDay, streaks, summarize,
} from '../public/js/logic.js';

const TODAY = '2026-12-29'; // a Tuesday

describe('recurring tasks', () => {
  const next = (due, repeat, extra = {}) => nextDue({ due, repeat, ...extra }, TODAY);
  it('moves forward and skips weekends', () => {
    assert.equal(next(TODAY, 'daily'), '2026-12-30');
    assert.equal(next('2027-01-01', 'weekdays'), '2027-01-04');
    assert.equal(next(TODAY, 'weekly'), '2027-01-05');
  });
  it('never schedules in the past', () => assert.equal(next('2026-12-01', 'weekly'), '2026-12-29'));
  it('keeps the day of month across short months', () => {
    assert.equal(next('2027-01-31', 'monthly'), '2027-02-28');
    assert.equal(next('2027-02-28', 'monthly', { monthDay: 31 }), '2027-03-31');
  });
});

describe('streaks', () => {
  it('counts consecutive days and leaves today open', () => {
    assert.deepEqual(streaks(['2026-12-27', '2026-12-28'], TODAY), { current: 2, best: 2 });
    assert.deepEqual(streaks(['2026-12-20', '2026-12-21', '2026-12-22'], TODAY), { current: 0, best: 3 });
  });
  it('ignores unscheduled days for custom habits', () => {
    const habit = { schedule: 'custom', days: [1, 3, 5] };
    const done = new Set(['2026-12-23', '2026-12-25', '2026-12-28']);
    assert.equal(habitStreak(habit, done, TODAY).current, 3);
  });
  it('counts weeks for times-per-week habits', () => {
    const habit = { schedule: 'weekly', perWeek: 2, days: [] };
    const done = new Set(['2026-12-15', '2026-12-16', '2026-12-22', '2026-12-24', '2026-12-28']);
    assert.deepEqual(habitStreak(habit, done, TODAY), { current: 2, best: 2, unit: 'week' });
  });
  it('measures consistency only since the habit was created', () => {
    const habit = { schedule: 'daily', createdOn: '2026-12-26', days: [] };
    assert.equal(consistency(habit, new Set(['2026-12-26', '2026-12-28']), TODAY, 30), 2 / 3);
  });
});

describe('gamification', () => {
  const data = {
    tasks: [{ completedOn: TODAY, priority: 'urgent' }, { completedOn: '', priority: 'low' }],
    habitLogs: [{ date: TODAY }],
    sessions: [{ date: TODAY, mins: 25 }],
  };
  it('derives XP from real activity only', () => {
    const s = summarize(data, TODAY);
    assert.equal(s.done, 1);
    assert.ok(s.xp >= 45);
    assert.equal(summarize({ tasks: [], habitLogs: [], sessions: [] }, TODAY).xp, 0);
  });
  it('levels up at the right points', () => {
    assert.equal(level(99).level, 1);
    assert.equal(level(100).level, 2);
    assert.equal(level(300).level, 3);
  });
  it('awards badges when earned', () => {
    const earned = achievements(summarize(data, TODAY)).filter((a) => a.earned).map((a) => a.name);
    assert.deepEqual(earned, ['First step']);
  });
});

describe('helpers', () => {
  it('splits a timer at midnight', () => {
    const parts = splitByDay(new Date(2026, 11, 28, 23, 50).getTime(), 30);
    assert.deepEqual(parts.map((p) => [p.date, p.mins]), [['2026-12-28', 10], ['2026-12-29', 20]]);
  });
  it('orders between neighbours', () => {
    assert.equal(between(1000, 2000), 1500);
    assert.equal(between(null, null), 1000);
  });
});
