// Time rules, once a minute: status changes made by staff, payment time limit, late Accept, silent chats, daily summary.
// Every action first marks the sheet, so no message is sent twice.
//COMMON
if (!s.shop_name || !sheet.Orders.head.length || !sheet.Conversations.head.length) return [{ json: { data: [], calls: [] } }];

const chatOf = (o) => sheet.Conversations.rows.find(c => c.chat_key === 'telegram:' + o.chat_id);
const tell = (o, text, list) => send(String(o.chat_id), text, list);
const alertManager = (o, text) => {
  const staff = chatOf(o)?.mode === 'staff';
  send(s.manager_chat_id, `${text}\nChat: ${o.customer_username || o.customer_name || 'customer'}\nChat ID: ${o.chat_id}`, [staff ? ['Return to bot', 'back:' + o.chat_id] : ['Take over chat', 'take:' + o.chat_id]]);
};
const release = (o) => { const c = chatOf(o); if (c?.state === 'awaiting_payment') save('Conversations', c, { state: 'idle', updated_at: now }); };
const minutes = (from, to) => Math.round(DateTime.fromFormat(to, 'yyyy-MM-dd HH:mm', { zone: 'utc' }).diff(DateTime.fromFormat(from, 'yyyy-MM-dd HH:mm', { zone: 'utc' }), 'minutes').minutes);

// ---------- 1. Staff changed a status in the sheet ----------
const FLOW = ['New', 'Awaiting payment', 'Paid', 'Preparing', 'Shipped', 'Delivered', 'Picked up', 'Cancelled'];
const NEWS = {
  'Preparing': (no) => `Your order ${no} is being prepared.`,
  'Shipped': (no) => `Your order ${no} is on its way.`,
  'Delivered': (no) => `Your order ${no} has been delivered. Enjoy your cake!`,
  'Picked up': (no) => `Your order ${no} has been picked up. Enjoy your cake!`,
  'Cancelled': (no) => `Your order ${no} has been cancelled.`
};
for (const o of orders.filter(x => x.order_no && x.status && x.last_notified_status && x.status !== x.last_notified_status)) {
  const old = o.last_notified_status, no = o.order_no;
  const next = FLOW.find(f => f.toLowerCase() === String(o.status).trim().toLowerCase());
  const back = (why) => { save('Orders', o, { status: old }); send(s.branch_chat_id, `${no} ${why}. The status has been returned to ${old}.`); };
  const unpaid = ['New', 'Awaiting payment', 'Cancelled'].includes(old);

  if (!next) { back(`has an unknown status “${o.status}”`); continue; }
  if (next === old) { save('Orders', o, { status: old }); continue; }
  if (unpaid && next === 'Paid') {
    if (o.needs_staff !== 'yes') { back('has no receipt waiting for a staff check'); continue; }
    settle(o, {}, t => tell(o, t), t => alertManager(o, t));
    release(o);
    continue;
  }
  if (unpaid && next !== 'Cancelled') { back(old === 'Cancelled' ? 'is cancelled' : 'is not paid'); continue; }
  if (!unpaid && ['New', 'Awaiting payment'].includes(next)) { back('is already paid'); continue; }
  if (o.method === 'pickup' && ['Shipped', 'Delivered'].includes(next)) { back(`is a pickup order and cannot be ${next}`); continue; }
  if (o.method === 'delivery' && next === 'Picked up') { back('is a delivery order and cannot be Picked up'); continue; }

  const changes = { status: next, last_notified_status: next };
  if (next === 'Cancelled') {
    // The branch has not started yet, so the cake goes back to stock.
    const stock = stockRow(o.branch_id, o.cake_id);
    if (old === 'Paid' && o.sent_to_branch_at && stock) save('Stock', stock, { quantity: Number(stock.quantity) + Number(o.quantity) });
    release(o);
  } else if (next !== 'Paid' && !o.accepted_at) changes.accepted_at = now;
  if (next !== 'Paid') changes.needs_staff = 'no';
  save('Orders', o, changes);
  // A step back is a correction by staff, the customer does not need a message about it.
  if (FLOW.indexOf(next) > FLOW.indexOf(old)) tell(o, NEWS[next](no));
}

// ---------- 2. Payment time limit ----------
// When staff are checking a receipt, the order waits for their decision.
for (const o of orders.filter(x => x.status === 'Awaiting payment' && x.needs_staff !== 'yes' && x.payment_deadline)) {
  if (now > o.payment_deadline) {
    save('Orders', o, { status: 'Cancelled', last_notified_status: 'Cancelled' });
    release(o);
    tell(o, `${o.order_no} has been cancelled because we did not receive a payment confirmation within ${minutes(o.invoice_at, o.payment_deadline)} minutes. If you have already paid, please send the receipt here, and our team will check it.`);
  } else if (!o.reminder_sent_at && now < o.payment_deadline && now >= plus(o.invoice_at, Number(s.payment_reminder_minutes))) {
    const rest = minutes(now, o.payment_deadline);
    save('Orders', o, { reminder_sent_at: now });
    tell(o, `Reminder: ${o.order_no} is waiting for payment. Please pay ${money(o.total_kzt)} and send the receipt here within ${rest} ${rest === 1 ? 'minute' : 'minutes'}.`, [['Cancel order', 'cancel:' + o.order_no]]);
  }
}

// ---------- 3. The branch has not accepted a paid order ----------
for (const o of orders.filter(x => x.status === 'Paid' && x.sent_to_branch_at && !x.accepted_at && !x.manager_alerted_at)) {
  if (now < plus(o.sent_to_branch_at, Number(s.branch_accept_minutes))) continue;
  save('Orders', o, { manager_alerted_at: now });
  send(s.manager_chat_id, `${o.order_no} has not been accepted by ${o.branch_name} for ${s.branch_accept_minutes} minutes.`, [['Accept', 'accept:' + o.order_no]]);
}

// ---------- 4. Nobody writes in a chat with staff ----------
for (const c of sheet.Conversations.rows.filter(x => x.mode === 'staff')) {
  const last = [c.staff_since, c.last_staff_message_at, c.last_customer_message_at].filter(Boolean).sort().pop();
  if (!last || now < plus(last, Number(s.staff_silence_minutes))) continue;
  save('Conversations', c, { mode: 'bot', staff_since: '', updated_at: now });
  send(String(c.chat_id), 'I am back in the chat. I can help you with cakes, orders and order status.');
}

// ---------- 5. Daily summary ----------
const today = now.slice(0, 10), mark = sheet.System.rows.find(r => r.key === 'last_summary_date');
if (mark && /^\d\d:\d\d$/.test(s.daily_summary_time || '') && now.slice(11) >= s.daily_summary_time && mark.value !== today) {
  // Orders since yesterday's summary, so evening orders are not lost.
  const fresh = orders.filter(o => o.order_no && o.created_at > `${plus(now, -1440).slice(0, 10)} ${s.daily_summary_time}`);
  const count = (f) => fresh.filter(f).length;
  const paid = fresh.filter(o => o.paid_at && o.status !== 'Cancelled');
  save('System', mark, { value: today });
  send(s.owner_chat_id, `Daily summary. Orders: ${fresh.length}. Paid: ${paid.length}, total ${money(paid.reduce((a, o) => a + Number(o.total_kzt), 0))}. Awaiting payment: ${count(o => o.status === 'Awaiting payment')}. Cancelled: ${count(o => o.status === 'Cancelled')}. Passed to staff: ${count(o => o.staff_reason)}.`);
}

return [{ json: { data: [...cells].map(([range, value]) => ({ range, values: [[value]] })), calls } }];
