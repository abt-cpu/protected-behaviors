// 範例程式（虛構）：社區小圖書室的借書規則。只是用來示範保護清單怎麼用。
const MAX_BOOKS = 3;

// member：{ id, phone, borrowed: [書名], overdue: 逾期幾本 }
function canBorrow(member) {
  // 保護：P-001 一個人最多同時借 3 本
  if (member.borrowed.length >= MAX_BOOKS) return { ok: false, why: '已經借了 ' + MAX_BOOKS + ' 本' };
  // 保護：P-002 有逾期沒還的書，不能再借
  if (member.overdue > 0) return { ok: false, why: '有逾期沒還的書' };
  return { ok: true };
}

// 給其他會員看的借閱紀錄
function publicRecord(member) {
  // 保護：P-003 借閱紀錄不顯示電話
  return { id: member.id, borrowed: member.borrowed.slice() };
}

module.exports = { canBorrow, publicRecord, MAX_BOOKS };
