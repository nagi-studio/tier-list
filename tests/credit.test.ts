import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {initialState} from '../src/lib/board';
import {modelIdSchema} from '../src/lib/ids';
import {creditOf} from '../src/lib/credit';

const plain = initialState(['a', 'b'].map(id => ({id: modelIdSchema.parse(id), name: id, icon: 'openai'})));
const withUpload = {...plain, pool: plain.pool.map((item, i) => i === 0 ? {...item, image: 'data:image/png;base64,AAAA'} : item)};
const emptyImage = {...plain, pool: plain.pool.map(item => ({...item, image: ''}))};

test('credit follows the content check and uploaded pictures', () => {
  const cases = [
    [plain, 'passed', 'shown'], [plain, 'unavailable', 'unchecked'], [plain, 'pending', 'unchecked'], [plain, 'rejected', 'rejected'],
    [withUpload, 'passed', 'uploads'], [withUpload, 'unavailable', 'uploads'], [withUpload, 'pending', 'uploads'], [withUpload, 'rejected', 'rejected'],
    [emptyImage, 'passed', 'shown'],
  ] as const;
  for (const [board, verdict, expected] of cases) assert.equal(creditOf(board, verdict), expected, `${verdict}`);
});
