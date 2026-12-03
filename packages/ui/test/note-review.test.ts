import { describe, expect, it } from 'vitest';
import type { ExtractedTask } from '@islet/core';
import { reviewRows, reviewSelection } from '../src/components/tabs/note-review';

const candidates: ExtractedTask[] = [
  { title: 'Review release', effort: 'M', priority: 'normal', links: [] },
  { title: 'Prepare slides', effort: 'L', priority: 'low', links: ['https://example.org'], due: '2030-02-01T09:00' },
];

describe('review selections', () => {
  it('keeps indices stable and sends only changes to selected candidates', () => {
    const rows = reviewRows(candidates);
    expect(reviewSelection(candidates, rows, []).tasks).toEqual([{ index: 0 }, { index: 1 }]);
    rows[0]!.included = false;
    rows[0]!.draft.title = '';
    rows[1]!.draft.title = 'Present slides';
    rows[1]!.draft.time = '';
    rows[1]!.links = 'https://example.org/brief\nmy-team/ops#9';
    const selection = reviewSelection(candidates, rows, []);
    expect(selection.invalid).toBe(false);
    expect(selection.tasks).toEqual([{ index: 1, title: 'Present slides', due: '2030-02-01', links: ['https://example.org/brief', 'my-team/ops#9'] }]);
    expect(candidates[1]!.title).toBe('Prepare slides');
  });

  it('shows duplicates caused by edits or tasks added while the review was open', () => {
    const rows = reviewRows(candidates);
    rows[1]!.draft.title = ' REVIEW  release  ';
    expect([...reviewSelection(candidates, rows, []).duplicates]).toEqual([1]);
    rows[0]!.included = false;
    expect([...reviewSelection(candidates, rows, []).duplicates]).toEqual([]);
    expect([...reviewSelection(candidates, rows, ['Review release']).duplicates]).toEqual([1]);
    rows[1]!.draft.title = '  ';
    expect(reviewSelection(candidates, rows, []).invalid).toBe(true);
  });
});
