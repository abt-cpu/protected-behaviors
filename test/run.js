// 範例測試（虛構）。不用任何套件：通過印 ✓、失敗印 ✗，有失敗就用結束代碼 1 結束。
const assert = require('assert');
const { canBorrow, publicRecord } = require('../src/loan');
let failed = 0;
function test(name, fn) {
  try { fn(); console.log('✓ ' + name); } catch (e) { failed++; console.log('✗ ' + name + '：' + e.message); }
}
const member = over => Object.assign({ id: 'M1', phone: '0900-000-000', borrowed: [], overdue: 0 }, over);

test('借滿三本就不能再借', () => {
  assert.equal(canBorrow(member({ borrowed: ['甲', '乙'] })).ok, true);
  assert.equal(canBorrow(member({ borrowed: ['甲', '乙', '丙'] })).ok, false);
});
test('有逾期的書不能再借', () => {
  assert.equal(canBorrow(member({ overdue: 1 })).ok, false);
});
test('公開的借閱紀錄沒有電話', () => {
  const rec = publicRecord(member({ borrowed: ['甲'] }));
  assert.equal('phone' in rec, false);
  assert.deepEqual(rec.borrowed, ['甲']);
});

process.exit(failed ? 1 : 0);
