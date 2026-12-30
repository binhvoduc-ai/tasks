/* Quy tắc ngày giờ và dữ liệu. Không đụng tới giao diện, chạy được cả trong Node để kiểm thử. */
(function (root) {
  'use strict';

  const DEFAULT_GROUPS = ['Cơ quan', 'Công đoàn', 'Ngân hàng số', 'Cá nhân'];

  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

  function parseDue(due) {
    const [y, m, d] = due.date.split('-').map(Number);
    const [h, min] = due.time ? due.time.split(':').map(Number) : [23, 59];
    return new Date(y, m - 1, d, h, min, due.time ? 0 : 59, due.time ? 0 : 999);
  }

  /* Có giờ: quá hạn khi qua giờ. Chỉ có ngày: quá hạn từ hôm sau. */
  const isOverdue = (task, now) => !task.doneAt && !!task.due && now > parseDue(task.due);

  function sectionOf(task, now) {
    if (task.doneAt) {
      /* Hôm nay và 7 ngày trước đó. */
      return ymd(new Date(task.doneAt)) >= ymd(addDays(now, -7)) ? 'done' : 'archived';
    }
    if (!task.due) return 'none';
    if (isOverdue(task, now)) return 'overdue';
    if (task.due.date === ymd(now)) return 'today';
    return task.due.date <= ymd(addDays(now, 7)) ? 'week' : 'later';
  }

  function compare(a, b) {
    if (a.doneAt || b.doneAt) return (b.doneAt || 0) - (a.doneAt || 0);
    if (a.due && b.due) return parseDue(a.due) - parseDue(b.due) || a.createdAt - b.createdAt;
    return a.createdAt - b.createdAt;
  }

  function nextMonday(now) {
    const day = now.getDay(); // 0 = Chủ nhật
    return addDays(now, ((8 - day) % 7) || 7);
  }

  /* Các lựa chọn "Dời lịch". "Thứ Hai tới" và "Một tuần nữa" giữ giờ cũ. */
  function reschedule(kind, due, now) {
    const time = due ? due.time : null;
    if (kind === 'tomorrow9') return { date: ymd(addDays(now, 1)), time: '09:00' };
    if (kind === 'monday') return { date: ymd(nextMonday(now)), time };
    if (kind === 'week') return { date: ymd(addDays(now, 7)), time };
    if (kind === 'none') return null;
    throw new Error('Lựa chọn không hợp lệ: ' + kind);
  }

  const overdueCount = (tasks, now) => tasks.filter(t => isOverdue(t, now)).length;

  function emptyState() {
    return { version: 1, groups: DEFAULT_GROUPS.map((name, i) => ({ id: 'g' + (i + 1), name })), tasks: [] };
  }

  function validDue(due) {
    if (due === null) return true;
    if (!due || !/^\d{4}-\d{2}-\d{2}$/.test(due.date)) return false;
    if (due.time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(due.time)) return false;
    const [y, m, d] = due.date.split('-').map(Number);
    return ymd(new Date(y, m - 1, d)) === due.date;
  }

  /* Kiểm tra dữ liệu đọc từ máy hoặc từ file sao lưu. Sai thì báo lỗi, không sửa ngầm. */
  function normalize(data) {
    const bad = () => { throw new Error('Dữ liệu không đúng định dạng của Tasks.'); };
    if (!data || data.version !== 1 || !Array.isArray(data.groups) || !Array.isArray(data.tasks)) bad();
    const groupIds = new Set();
    const groups = data.groups.map(g => {
      if (!g || typeof g.id !== 'string' || typeof g.name !== 'string' || !g.name.trim() || groupIds.has(g.id)) bad();
      groupIds.add(g.id);
      return { id: g.id, name: g.name.trim() };
    });
    const taskIds = new Set();
    const tasks = data.tasks.map(t => {
      if (!t || typeof t.id !== 'string' || taskIds.has(t.id) || typeof t.title !== 'string' || !t.title.trim()) bad();
      if (!validDue(t.due) || typeof t.createdAt !== 'number') bad();
      if (t.doneAt !== null && typeof t.doneAt !== 'number') bad();
      taskIds.add(t.id);
      return {
        id: t.id, title: t.title.trim(),
        groupId: groupIds.has(t.groupId) ? t.groupId : null,
        due: t.due ? { date: t.due.date, time: t.due.time } : null,
        createdAt: t.createdAt, doneAt: t.doneAt
      };
    });
    return { version: 1, groups, tasks };
  }

  const api = { ymd, addDays, parseDue, isOverdue, sectionOf, compare, nextMonday, reschedule, overdueCount, emptyState, normalize };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Logic = api;
})(this);
