import { describe, expect, it } from 'vitest';
import { chimeFor } from '../src/sound';

describe('chimeFor', () => {
  it('gives each kind of message its own sound', () => {
    expect(chimeFor({ kind: 'task-completed', priority: 1, ttlMs: 5200 })).toBe('done');
    expect(chimeFor({ kind: 'task-completed', priority: 1, ttlMs: 7000 })).toBe('level');
    expect(chimeFor({ kind: 'completion-proposal', priority: 2, ttlMs: 7000 })).toBe('ask');
    expect(chimeFor({ kind: 'deadline', priority: 2, ttlMs: 7000 })).toBe('alert');
    expect(chimeFor({ kind: 'overdue', priority: 2, ttlMs: 7000 })).toBe('alert');
    expect(chimeFor({ kind: 'streak-risk', priority: 2, ttlMs: 7000 })).toBe('alert');
    expect(chimeFor({ kind: 'tasks-extracted', priority: 1, ttlMs: 7000 })).toBe('info');
    expect(chimeFor({ kind: 'digest', priority: 0, ttlMs: 7000 })).toBe('info');
  });
});
