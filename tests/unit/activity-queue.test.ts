import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  pendingActivityKey,
  normalizePendingActivities,
  getRemainingActivities,
} from '../../utils/activityQueue.ts';

describe('Activity queue', () => {
  it('keeps separate queues for different users', () => {
    assert.notEqual(
      pendingActivityKey('user-1'),
      pendingActivityKey('user-2')
    );
  });

  it('preserves existing activity IDs', () => {
    const result = normalizePendingActivities(
      [{ id: 'activity-1', user_id: 'user-1' }],
      () => 'generated-id'
    );

    assert.equal(result[0].id, 'activity-1');
  });

  it('generates IDs for activities without IDs', () => {
    const result = normalizePendingActivities(
      [{ user_id: 'user-1' }],
      () => 'generated-id'
    );

    assert.equal(result[0].id, 'generated-id');
  });

  it('rejects invalid queue data', () => {
    assert.throws(
      () => normalizePendingActivities(null, () => 'id'),
      /invalid format/
    );
  });

  it('keeps unsent activities after a partial sync', () => {
    const pending = [
      { id: '1', user_id: 'u', activity_type: 'liked', item_key: 'a', data: {} },
      { id: '2', user_id: 'u', activity_type: 'liked', item_key: 'b', data: {} },
      { id: '3', user_id: 'u', activity_type: 'liked', item_key: 'c', data: {} },
    ];

    const remaining = getRemainingActivities(pending, 1);

    assert.deepEqual(remaining.map(item => item.id), ['2', '3']);
  });
});
