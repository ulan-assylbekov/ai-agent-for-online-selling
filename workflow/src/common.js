// ---------- Sheet as objects ----------
const tabs = $('Read shop data').first().json.valueRanges || [];
const sheet = {};
for (const name of ['Settings', 'Branches', 'Cakes', 'Stock', 'Conversations', 'Orders', 'System']) {
  const [head = [], ...body] = tabs.find(t => t.range.replace(/'/g, '').startsWith(name + '!'))?.values || [];
  sheet[name] = { head, rows: body.map((r, i) => ({ row: i + 2, ...Object.fromEntries(head.map((h, c) => [h, r[c] ?? ''])) })) };
}
const cells = new Map();
const letter = (n) => (n > 25 ? letter(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + n % 26);
const save = (name, rec, changes) => {
  Object.assign(rec, changes);
  for (const [key, value] of Object.entries(changes)) {
    const c = sheet[name].head.indexOf(key);
    if (c >= 0) cells.set(`${name}!${letter(c)}${rec.row}`, value ?? '');
  }
};
const add = (name, rec) => {
  const row = { row: sheet[name].rows.length + 2 };
  sheet[name].rows.push(row);
  save(name, row, rec);
  return row;
};

// A time typed by hand in Google Sheets becomes a part of a day: 0.5 is 12:00.
const clock = (v) => { const m = Math.round(v * 1440); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const s = Object.fromEntries(sheet.Settings.rows.map(r => [r.key, typeof r.value === 'number' && r.value > 0 && r.value < 1 ? clock(r.value) : String(r.value)]));
const now = $now.setZone(s.timezone || 'Asia/Almaty').toFormat('yyyy-MM-dd HH:mm');
const active = (r) => String(r.active).toLowerCase() === 'yes';
const branches = sheet.Branches.rows.filter(b => b.branch_id && active(b));
const cakes = sheet.Cakes.rows.filter(c => c.cake_id && active(c));
const orders = sheet.Orders.rows;
const STAFF = [s.branch_chat_id, s.manager_chat_id, s.owner_chat_id].filter(Boolean);

// ---------- Helpers ----------
const calls = [];
const call = (method, body) => calls.push({ method, body });
// A list of [text, data] pairs is one row. A list of such lists is several rows.
const rowsOf = (list) => (Array.isArray(list?.[0]?.[0]) || !list?.[0]?.length ? list || [] : [list]).filter(r => r.length);
const buttons = (list) => ({ inline_keyboard: rowsOf(list).map(r => r.map(([text, callback_data]) => ({ text, callback_data }))) });
const send = (chat_id, text, list) => call('sendMessage', { chat_id, text, ...(rowsOf(list).length ? { reply_markup: buttons(list) } : {}) });
const money = (n) => Number(n).toLocaleString('en-US') + ' ₸';
const join = (a, word) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ` ${word} ` + a[a.length - 1];
const plus = (text, minutes) => DateTime.fromFormat(text, 'yyyy-MM-dd HH:mm', { zone: 'utc' }).plus({ minutes }).toFormat('yyyy-MM-dd HH:mm');
const when = (text) => {
  const day = text.slice(0, 10), time = text.slice(11);
  if (day === now.slice(0, 10)) return `today at ${time}`;
  if (day === plus(now, 1440).slice(0, 10)) return `tomorrow at ${time}`;
  return `${DateTime.fromISO(day).setLocale('en').toFormat('d MMMM')} at ${time}`;
};
const stockRow = (b, c) => sheet.Stock.rows.find(r => r.branch_id === b && r.cake_id === c);
const left = (b, c) => Number(stockRow(b, c)?.quantity) || 0;
const TECH = 'Sorry, we have a technical problem and I cannot process your message right now. Please try again in a few minutes.';
const NO_WAITING = 'I cannot find an order awaiting payment in this chat. Would you like to place a new order?';
const names = branches.map(b => b.branch_name);
const ASK_BRANCH = `Which branch is convenient for you: ${join(names, 'or')}?`;
const place = (o) => o.method === 'delivery' ? `delivery from ${o.branch_name} to ${o.address}` : `pickup at ${o.branch_name}`;
const line = (o) => `${o.quantity} × ${o.cake_name}`;
const cap = (t) => t[0].toUpperCase() + t.slice(1);

// Payment is confirmed: take the cake from stock and send the order to the branch, or call staff if it is sold out.
const settle = (o, paid, tell, alert) => {
  const fields = { ...paid, status: 'Paid', last_notified_status: 'Paid', paid_at: now };
  const stock = stockRow(o.branch_id, o.cake_id);
  if (left(o.branch_id, o.cake_id) < Number(o.quantity)) {
    save('Orders', o, { ...fields, needs_staff: 'yes', staff_reason: 'Sold out during payment' });
    tell(`Your payment is received, but ${o.cake_name} has just sold out at ${o.branch_name}. I have passed your order to our team, and they will offer you a replacement or a refund.`);
    return alert(`${o.order_no} is paid (${money(o.total_kzt)}), but ${line(o)} is sold out at ${o.branch_name}. Please offer a replacement or a refund.`);
  }
  save('Stock', stock, { quantity: Number(stock.quantity) - Number(o.quantity) });
  save('Orders', o, { ...fields, sent_to_branch_at: now, needs_staff: 'no' });
  tell(`Thank you! Payment of ${money(o.total_kzt)} for ${o.order_no} is confirmed. We have sent your order to the ${o.branch_name} branch.`);
  send(s.branch_chat_id, `New paid order ${o.order_no}.\n${line(o)}\n${cap(place(o))}, ${when(o.due_at)}.\nPaid: ${money(o.total_kzt)}.`, [['Accept', 'accept:' + o.order_no]]);
};

