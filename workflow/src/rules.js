// Business rules. Input: checked events. Output: one plan with cells to save and Telegram calls to make.
// Prices, stock and order data come only from the sheet, never from the AI.

const events = $input.all().map(i => i.json);
//COMMON
// ---------- One customer chat ----------
const memory = {};
const openChat = (chat_id, e) => {
  if (memory[chat_id]) return memory[chat_id];
  const key = 'telegram:' + chat_id;
  const rec = sheet.Conversations.rows.find(r => r.chat_key === key) ||
    add('Conversations', { chat_key: key, channel: 'telegram', chat_id: String(chat_id), customer_name: e.customer_name || '', customer_username: e.customer_username || '', mode: 'bot', state: 'idle', draft_json: '{}', current_order_no: '', unclear_count: 0, staff_since: '', last_staff_message_at: '', last_customer_message_at: '', updated_at: now });
  let draft = {};
  try { draft = JSON.parse(rec.draft_json || '{}'); } catch (err) {}
  return memory[chat_id] = { id: String(chat_id), rec, draft, who: rec.customer_username || rec.customer_name || 'customer' };
};
const saveChat = (chat, changes = {}) => save('Conversations', chat.rec, { ...changes, draft_json: JSON.stringify(chat.draft), updated_at: now });
const say = (chat, text, list) => { send(chat.id, text, list); chat.draft.last_reply = text.slice(0, 300); };
const mine = (chat) => orders.filter(o => String(o.chat_id) === chat.id);
const waitingOrder = (chat) => mine(chat).filter(o => o.status === 'Awaiting payment').pop();

const TAKE = (chat) => ['Take over chat', 'take:' + chat.id];
const BACK = (chat) => ['Return to bot', 'back:' + chat.id];
const callStaff = (chat, text, e) => {
  send(s.manager_chat_id, `${text}\nChat: ${chat.who}\nChat ID: ${chat.id}`, [chat.rec.mode === 'staff' ? BACK(chat) : TAKE(chat)]);
  if (e?.kind === 'file') call('copyMessage', { chat_id: s.manager_chat_id, from_chat_id: chat.id, message_id: e.message_id, caption: `From ${chat.who}\nChat ID: ${chat.id}` });
};

// ---------- Catalogue ----------
const menu = (branch) => {
  if (!branch) return `Our cakes today:\n${cakes.map(c => {
    const where = branches.filter(b => left(b.branch_id, c.cake_id) > 0).map(b => b.branch_name);
    return `${c.cake_name}, ${money(c.price_kzt)} (${where.length ? where.join(', ') : 'sold out today'})`;
  }).join('\n')}\n${ASK_BRANCH}`;
  const here = cakes.filter(c => left(branch.branch_id, c.cake_id) > 0);
  if (!here.length) return `All cakes are sold out at ${branch.branch_name} today. Would you like to check another branch?`;
  return `Available at ${branch.branch_name} today:\n${here.map(c => `${c.cake_name}, ${money(c.price_kzt)}`).join('\n')}\nWhich one would you like?`;
};
const unknownCake = () => `We do not have that cake on our menu. Available cakes: ${join(cakes.map(c => c.cake_name), 'and')}. Would you like to choose one of them?`;
// ---------- Buttons for choices. The customer can always write instead ----------
const chunk = (list, n) => list.length ? [list.slice(0, n), ...chunk(list.slice(n), n)] : [];
const withStock = (cake, need) => branches.filter(b => left(b.branch_id, cake.cake_id) >= need);
const cakesAt = (branch) => cakes.filter(c => branch ? left(branch.branch_id, c.cake_id) > 0 : withStock(c, 1).length);
const pick = (list) => list.map(b => [b.branch_name, 'branch:' + b.branch_id]);
const pickCake = (list) => chunk(list.map(c => [c.cake_name, 'cake:' + c.cake_id]), 2);
const SEE = ['See cakes', 'ask:menu'], STATUS = ['Where is my order?', 'ask:status'], HUMAN = ['Talk to a person', 'ask:human'];
const pickWay = () => [['Pickup (free)', 'way:pickup'], [`Delivery (${money(s.delivery_fee_kzt)})`, 'way:delivery']];
const dayName = (day) => day === now.slice(0, 10) ? 'today' : day === plus(now, 1440).slice(0, 10) ? 'tomorrow' : DateTime.fromISO(day).setLocale('en').toFormat('d MMMM');
// Full hours that fit opening hours and the minimum time for an order.
const hours = (day) => Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0') + ':00')
  .filter(t => t >= s.open_time && t <= s.close_time && `${day} ${t}` >= plus(now, Number(s.min_lead_minutes)));
const pickDay = () => chunk([0, 1, 2, 3].map(n => plus(now, 1440 * n).slice(0, 10)).filter(d => hours(d).length).map(d => [cap(dayName(d)), 'day:' + d]), 2);
const pickTime = (day) => chunk(hours(day).map(t => [t, `time:${day} ${t}`]), 4);
const pickChange = (d) => [
  [['Cake', 'edit:cake'], ['Quantity', 'edit:quantity'], ['Branch', 'edit:branch']],
  [['Pickup or delivery', 'edit:method'], ...(d.method === 'delivery' ? [['Address', 'edit:address']] : []), ['Time', 'edit:time']]
];
const ASK_CHANGE = 'What would you like to change?';
const sayMenu = (chat, branch) => say(chat, menu(branch), !branch ? pick(branches) : cakesAt(branch).length ? [...pickCake(cakesAt(branch)), [['Other branch', 'ask:branches']]] : pick(branches.filter(b => b !== branch)));
// Ways out when the chosen cake is not available in this quantity.
const pickOther = (cake, branch, need) => {
  const have = branch ? left(branch.branch_id, cake.cake_id) : 0;
  return [have > 0 ? [[`${have} from ${branch.branch_name}`, 'qty:' + have]] : [], pick(withStock(cake, need)), ...(have > 0 ? [] : pickCake(cakesAt(branch).filter(c => c !== cake)))];
};
// Returns a text if this quantity cannot be sold, otherwise an empty string.
const shortage = (cake, branch, need) => {
  const enough = withStock(cake, need).map(b => b.branch_name);
  if (!branch) return enough.length ? '' : `${cake.cake_name} is not available in this quantity today. Would you like to choose another cake?`;
  const have = left(branch.branch_id, cake.cake_id);
  if (have >= need) return '';
  if (have > 0) return `We have only ${have} ${cake.cake_name} ${have === 1 ? 'cake' : 'cakes'} at ${branch.branch_name}. ` +
    (enough.length ? `Would you like ${have}, or ${need} from ${join(enough, 'or')}?` : `Would you like ${have}?`);
  const others = cakes.filter(c => c !== cake && left(branch.branch_id, c.cake_id) > 0).map(c => c.cake_name);
  const options = [];
  if (enough.length) options.push(`You can get it at ${join(enough, 'or')}`);
  if (others.length) options.push(`${options.length ? 'or choose' : 'You can choose'} another cake at ${branch.branch_name}: ${join(others, 'or')}`);
  return `${cake.cake_name} is out of stock at ${branch.branch_name}. ${options.length ? options.join(', ') + '. What would you prefer?' : 'Would you like to check another branch?'}`;
};
const whichBranch = (cake, need) => `${cake.cake_name} costs ${money(cake.price_kzt)} and is available at ${join(withStock(cake, need).map(b => b.branch_name), 'and')}. Which branch is convenient for you?`;

// ---------- Order ----------
const total = (d) => { const c = cakes.find(x => x.cake_id === d.cake_id); const fee = d.method === 'delivery' ? Number(s.delivery_fee_kzt) : 0; return { unit: Number(c.price_kzt), fee, sum: Number(c.price_kzt) * d.quantity + fee }; };
// Ask for the next missing detail. Returns true when the order is complete.
const nextQuestion = (chat) => {
  const d = chat.draft;
  const cake = cakes.find(c => c.cake_id === d.cake_id), branch = branches.find(b => b.branch_id === d.branch_id);
  const ask = (text, list) => { say(chat, text, list); saveChat(chat, { state: 'collecting' }); return false; };
  if (!cake) { sayMenu(chat, branch); saveChat(chat, { state: 'collecting' }); return false; }
  d.quantity = d.quantity || 1;
  const problem = shortage(cake, branch, d.quantity);
  if (problem) return ask(problem, pickOther(cake, branch, d.quantity));
  if (!branch) return ask(whichBranch(cake, d.quantity), pick(withStock(cake, d.quantity)));
  if (!d.method) return ask(`Great choice! ${d.quantity} × ${cake.cake_name}. Would you like pickup at ${branch.branch_name} (free) or delivery (${money(s.delivery_fee_kzt)})?`, pickWay());
  if (d.method === 'delivery' && !d.address) {
    const used = mine(chat).filter(o => o.address).pop();
    return ask(`Sure. What is the delivery address?${used ? ' You can use the last one or write a new one.' : ''}`, used ? [[String(used.address).slice(0, 50), 'addr:' + used.order_no]] : undefined);
  }
  if (d.due_at) {
    const time = d.due_at.slice(11);
    if (d.due_at < plus(now, Number(s.min_lead_minutes)) || time < s.open_time || time > s.close_time) {
      const day = d.due_at.slice(0, 10);
      d.due_at = null;
      d.day = hours(day).length ? day : null;
      return ask(`We are open from ${s.open_time} to ${s.close_time}, and an order needs at least ${Number(s.min_lead_minutes) / 60} hours. What time would suit you?`, d.day ? pickTime(d.day) : pickDay());
    }
  }
  if (!d.due_at) {
    const what = d.method === 'delivery' ? 'the delivery' : 'to pick it up', open = `We are open from ${s.open_time} to ${s.close_time}.`;
    if (d.day && !hours(d.day).length) d.day = null;
    return d.day ? ask(`What time would you like ${what} ${dayName(d.day)}? Choose a time or write another one. ${open}`, pickTime(d.day))
      : ask(`What day and time would you like ${what}? ${open}`, pickDay());
  }
  return true;
};
const summary = (chat) => {
  if (!nextQuestion(chat)) return;
  const d = chat.draft, t = total(d);
  const cake = cakes.find(c => c.cake_id === d.cake_id), branch = branches.find(b => b.branch_id === d.branch_id);
  d.id = String((Number(d.id) || 0) + 1);
  const how = d.method === 'delivery' ? `Delivery to ${d.address}, ${when(d.due_at)}: ${money(t.fee)}` : `Pickup at ${branch.branch_name}, ${when(d.due_at)}`;
  say(chat, `Please check your order:\n${d.quantity} × ${cake.cake_name}, ${money(t.unit * d.quantity)}\n${how}\nTotal: ${money(t.sum)}\nIs everything correct?`,
    [['Confirm', 'confirm:' + d.id], ['Change', 'change:' + d.id], ['Cancel', 'drop:' + d.id]]);
  saveChat(chat, { state: 'confirming' });
};
const clearDraft = (chat) => { const { branch_id, id, last_reply, help_open } = chat.draft; chat.draft = { branch_id, id, last_reply, help_open }; };
const confirm = (chat) => {
  if (waitingOrder(chat)) return payFirst(chat);
  if (!nextQuestion(chat)) return;
  const d = chat.draft, t = total(d);
  const cake = cakes.find(c => c.cake_id === d.cake_id), branch = branches.find(b => b.branch_id === d.branch_id);
  const base = Number(sheet.System.rows.find(r => r.key === 'last_order_no')?.value) || 1000;
  const no = 'ORD-' + (Math.max(base, ...orders.map(o => Number(String(o.order_no).replace(/\D/g, '')) || 0)) + 1);
  add('Orders', {
    order_no: no, created_at: now, status: 'Awaiting payment', last_notified_status: 'Awaiting payment', channel: 'telegram', chat_id: chat.id,
    customer_name: chat.rec.customer_name, customer_username: chat.rec.customer_username, branch_id: branch.branch_id, branch_name: branch.branch_name,
    cake_id: cake.cake_id, cake_name: cake.cake_name, quantity: d.quantity, unit_price_kzt: t.unit, delivery_fee_kzt: t.fee, total_kzt: t.sum,
    method: d.method, address: d.method === 'delivery' ? d.address : '', due_at: d.due_at, invoice_at: now, payment_deadline: plus(now, Number(s.payment_window_minutes)),
    receipt_attempts: 0, needs_staff: 'no'
  });
  clearDraft(chat);
  say(chat, `Your order number is ${no}.\n\nInvoice for ${no}\nAmount: ${money(t.sum)}\nPayee: ${s.payee_name}\nTRAINING MODE: this is a demo, please do not send real money.\n\nPlease pay and send the receipt here within ${s.payment_window_minutes} minutes, as a photo, screenshot or PDF. We start preparing your order once the payment is confirmed.`);
  saveChat(chat, { state: 'awaiting_payment', current_order_no: no });
};
const payFirst = (chat) => {
  const o = waitingOrder(chat);
  say(chat, `${o.order_no} is still waiting for payment: ${money(o.total_kzt)}. Please send the receipt for it, or cancel it if you do not need it. After that you can place a new order.`, [['Cancel order', 'cancel:' + o.order_no]]);
  saveChat(chat);
};

// ---------- Receipt ----------
const plain = (t) => String(t).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const receipt = (chat, e) => {
  const o = waitingOrder(chat), r = e.ai;
  if (e.route === 'receipt' && !r) { say(chat, TECH); return saveChat(chat); }
  if (!r || !r.readable) {
    // A pending payment often has no operation number yet, so check it first.
    if (r && r.payment_status && r.payment_status !== 'completed') { say(chat, 'This payment is not completed yet. Please send the receipt when it is.'); return saveChat(chat); }
    const attempts = (Number(o.receipt_attempts) || 0) + 1;
    if (attempts < Number(s.max_receipt_attempts)) {
      save('Orders', o, { receipt_attempts: attempts });
      say(chat, 'I could not read the receipt. Please send a clearer photo or a PDF.');
    } else {
      save('Orders', o, { receipt_attempts: attempts, receipt_file_id: e.file_id, needs_staff: 'yes', staff_reason: 'Receipt is unreadable' });
      say(chat, 'I still cannot read the receipt, so I have passed it to our team. We will start preparing your order after they check the payment.');
      callStaff(chat, `Please check the payment for ${o.order_no}. Expected: ${money(o.total_kzt)}. The receipt is attached.`, e);
    }
    return saveChat(chat);
  }
  const used = orders.some(x => x !== o && x.receipt_operation_no && plain(x.receipt_operation_no) === plain(r.operation_no));
  const problem =
    r.payment_status !== 'completed' ? 'This payment is not completed yet. Please send the receipt when it is.' :
    plain(r.payee) !== plain(s.payee_name) ? `The payee on this receipt does not match the invoice. Please check that you paid ${s.payee_name}.` :
    r.amount !== Number(o.total_kzt) ? `The receipt shows ${money(r.amount)}, but the invoice for ${o.order_no} is ${money(o.total_kzt)}. Please check the payment and send the correct receipt.` :
    used ? `This receipt has already been used for another order. Please send the receipt for ${o.order_no}.` :
    r.paid_at < o.invoice_at ? `This receipt is dated before the invoice for ${o.order_no}. Please send the receipt for this order.` : '';
  if (problem) { say(chat, problem); return saveChat(chat); }

  settle(o, { receipt_operation_no: r.operation_no, receipt_file_id: e.file_id }, t => say(chat, t, [STATUS]), t => callStaff(chat, t));
  saveChat(chat, { state: 'idle' });
};

// ---------- Buttons ----------
const pressButton = (e) => {
  const [name, value] = [e.data.slice(0, e.data.indexOf(':')), e.data.slice(e.data.indexOf(':') + 1)];
  const done = (text) => call('answerCallbackQuery', { callback_query_id: e.callback_id, ...(text ? { text } : {}) });
  const hide = (list) => call('editMessageReplyMarkup', { chat_id: e.chat_id, message_id: e.message_id, reply_markup: list ? buttons(list) : { inline_keyboard: [] } });

  if (['confirm', 'change', 'drop'].includes(name)) {
    const chat = openChat(e.chat_id, e);
    if (chat.rec.state !== 'confirming' || chat.draft.id !== value) { hide(); return done('This button is no longer active.'); }
    done(); hide();
    if (name === 'confirm') return confirm(chat);
    if (name === 'change') {
      say(chat, ASK_CHANGE, pickChange(chat.draft));
      return saveChat(chat, { state: 'collecting' });
    }
    clearDraft(chat);
    say(chat, 'This order has been cancelled. Would you like to see our cakes?', [SEE]);
    return saveChat(chat, { state: 'idle' });
  }
  if (['branch', 'cake', 'qty', 'way', 'day', 'time', 'addr', 'edit', 'cancel', 'ask'].includes(name)) {
    const chat = openChat(e.chat_id, e), d = chat.draft;
    if (chat.rec.mode === 'staff') return done('Our manager is in this chat. Please write a message.');
    const old = (text = 'This button is no longer active.') => { hide(); return done(text); };
    // A button goes the same way as a message that the AI has understood.
    const as = (ai, more) => { done(); save('Conversations', chat.rec, { last_customer_message_at: now }); return answerText(chat, { ...e, kind: 'text', ai, ...more }); };
    const ordering = ['collecting', 'confirming'].includes(chat.rec.state) && d.cake_id;

    if (name === 'ask') {
      if (value === 'menu') return as({ intent: 'catalogue' });
      if (value === 'status') return as({ intent: 'status' });
      if (value === 'human') return as({ intent: 'human' }, { text: HUMAN[0] });
      done();
      say(chat, ASK_BRANCH, pick(branches));
      return saveChat(chat);
    }
    if (name === 'cancel') {
      const o = mine(chat).find(x => x.order_no === value);
      return o?.status === 'Awaiting payment' ? as({ intent: 'cancel' }, { order_no: value }) : old(o ? `${value} is already ${o.status}.` : undefined);
    }
    if (name === 'branch') {
      const branch = branches.find(b => b.branch_id === value);
      if (!branch) return old('This branch is not available.');
      // With a cake already chosen, the order goes on. Otherwise show what this branch has.
      if (ordering) return as({ intent: 'order', branch_id: value });
      return as({ intent: 'catalogue', branch_id: value });
    }
    if (name === 'cake') return cakes.some(c => c.cake_id === value) ? as({ intent: 'order', cake_id: value }) : old('This cake is not available.');
    if (!ordering) return old();
    if (name === 'qty') return as({ intent: 'order', quantity: Number(value) });
    if (name === 'way') return as({ intent: 'order', method: value });
    if (name === 'day') return as({ intent: 'order', day: value });
    if (name === 'time') return as({ intent: 'order', due_at: value });
    if (name === 'addr') { const o = mine(chat).find(x => x.order_no === value); return o?.address ? as({ intent: 'order', address: o.address }) : old(); }
    // Change one detail of the order.
    done();
    const cake = cakes.find(c => c.cake_id === d.cake_id), branch = branches.find(b => b.branch_id === d.branch_id);
    if (!cake || value === 'cake') sayMenu(chat, branch);
    else if (value === 'branch') say(chat, whichBranch(cake, d.quantity || 1), pick(withStock(cake, d.quantity || 1)));
    else if (value === 'quantity') say(chat, `How many ${cake.cake_name} cakes would you like?`, chunk(Array.from({ length: Math.min(branch ? left(branch.branch_id, cake.cake_id) : 1, 8) }, (_, i) => [String(i + 1), 'qty:' + (i + 1)]), 4));
    else {
      if (value === 'method') d.method = null;
      if (value === 'address') d.address = null;
      if (value === 'time') d.due_at = d.day = null;
      return nextQuestion(chat);
    }
    return saveChat(chat, { state: 'collecting' });
  }
  if (!STAFF.includes(e.chat_id)) return done();
  if (name === 'accept') {
    const o = orders.find(x => x.order_no === value);
    if (!o || o.status !== 'Paid') { hide(); return done(o ? `${value} is already ${o.status}.` : `${value} is not found.`); }
    save('Orders', o, { status: 'Preparing', last_notified_status: 'Preparing', accepted_at: now });
    done('Accepted'); hide();
    send(e.chat_id, `${value} is accepted by ${e.customer_username || e.customer_name || 'staff'}. Status: Preparing.`);
    return send(String(o.chat_id), `Your order ${value} is being prepared.`);
  }
  if (name === 'take' || name === 'back') {
    const chat = openChat(value, {});
    const staff = name === 'take';
    if ((chat.rec.mode === 'staff') === staff) return done(staff ? 'This chat is already with staff.' : 'The bot already has this chat.');
    done(); hide(staff ? [BACK(chat)] : undefined);
    if (staff) {
      say(chat, 'Our manager has joined the chat and will reply here.');
      send(e.chat_id, `You are now in this chat. Reply to the customer’s messages here, and I will deliver your answers.\nChat: ${chat.who}\nChat ID: ${chat.id}`, [BACK(chat)]);
      return saveChat(chat, { mode: 'staff', staff_since: now });
    }
    say(chat, 'Our manager has left the chat. I can help you with cakes, orders and order status.');
    send(e.chat_id, `The bot is back in the chat with ${chat.who}.`);
    return saveChat(chat, { mode: 'bot', staff_since: '' });
  }
  done();
};

// ---------- Text ----------
const answerText = (chat, e) => {
  const ai = e.ai, d = chat.draft, state = chat.rec.state;
  let intent = e.kind === 'command' ? 'greeting' : e.kind === 'other' ? 'other' : ai?.intent;
  if (!intent) { say(chat, TECH); return saveChat(chat); }
  if (intent !== 'other') save('Conversations', chat.rec, { unclear_count: 0 });
  if (ai?.branch_id) d.branch_id = ai.branch_id;
  const branch = branches.find(b => b.branch_id === d.branch_id), cake = cakes.find(c => c.cake_id === ai?.cake_id);
  const details = ai && (ai.cake_id || ai.branch_id || ai.quantity || ai.method || ai.address || ai.due_at || ai.day);
  const ordering = ['collecting', 'confirming'].includes(state);
  const staff = (type, text) => { callStaff(chat, `Customer needs help. Type: ${type}.\nMessage: “${e.text || 'no text'}”`); say(chat, text); d.help_open = now; };

  // While an order is being collected, any new detail continues the order.
  if (ordering && details && ['catalogue', 'stock', 'other', 'change', 'confirm'].includes(intent) && !ai.unknown_cake) intent = 'order';
  if (intent === 'confirm' && state !== 'confirming') intent = 'other';

  switch (intent) {
    case 'greeting': say(chat, `Hello! Welcome to ${s.shop_name}. I can show you our cakes, take an order or check an order status. ${ASK_BRANCH}`, [pick(branches), [...(mine(chat).length ? [STATUS] : []), HUMAN]]); break;
    case 'catalogue': sayMenu(chat, branch); break;
    case 'stock':
      if (!cake) { if (ai.unknown_cake) say(chat, unknownCake(), pickCake(cakesAt())); else sayMenu(chat, branch); break; }
      Object.assign(d, { cake_id: cake.cake_id, quantity: ai.quantity || null });
      {
        const need = ai.quantity || 1, problem = shortage(cake, branch, need);
        const text = problem || (branch ? `${cake.cake_name} is available at ${branch.branch_name}: ${money(cake.price_kzt)}, ${left(branch.branch_id, cake.cake_id)} in stock. Would you like to order it?` : whichBranch(cake, need));
        say(chat, text, problem ? pickOther(cake, branch, need) : branch ? [[`Order ${cake.cake_name}`, 'cake:' + cake.cake_id]] : pick(withStock(cake, need)));
      }
      return saveChat(chat, { state: 'collecting' });
    case 'order':
      if (waitingOrder(chat)) return payFirst(chat);
      if (ai.unknown_cake && !cake) { say(chat, unknownCake(), pickCake(cakesAt())); break; }
      if (ai.cake_id && ai.cake_id !== d.cake_id) d.quantity = null;
      for (const key of ['cake_id', 'quantity', 'method', 'address', 'due_at']) if (ai[key]) d[key] = ai[key];
      if (ai.address && !ai.method) d.method = 'delivery';
      if (ai.due_at) d.day = null;
      else if (ai.day && d.due_at) d.due_at = ai.day + d.due_at.slice(10); // another day, the same time
      else if (ai.day) d.day = ai.day;
      return summary(chat);
    case 'confirm': return confirm(chat);
    case 'change': if (ordering) { say(chat, ASK_CHANGE, pickChange(d)); return saveChat(chat, { state: 'collecting' }); }
      sayMenu(chat, branch); break;
    case 'info': say(chat, `We are open every day from ${s.open_time} to ${s.close_time}. Pickup is free, delivery costs ${money(s.delivery_fee_kzt)} per order.\nOur branches:\n${branches.map(b => `${b.branch_name}, ${b.address}`).join('\n')}`); break;
    case 'ingredients': staff('ingredients question', 'I do not have reliable ingredient information, so I have passed your question to our team. Please wait for their answer before ordering if you have an allergy.'); break;
    case 'complaint': staff('complaint', 'I am very sorry about that. I have passed your message to our manager, and they will contact you in Telegram. If you have a photo or an order number, please send it here.'); break;
    case 'human': staff('request for a person', 'I have passed your message to our team. They will contact you in Telegram.'); break;
    case 'paid': { const o = waitingOrder(chat); say(chat, o ? `Thank you! Please send the receipt here so I can confirm the payment for ${o.order_no}.` : NO_WAITING, o ? undefined : [SEE]); break; }
    case 'status': {
      const all = mine(chat), open = all.filter(o => !['Delivered', 'Picked up', 'Cancelled'].includes(o.status));
      const found = e.order_no ? all.filter(o => o.order_no === e.order_no) : open.length ? open : all.slice(-1);
      say(chat, found.length ? found.map(o => `${o.order_no}: ${line(o)}, ${place(o)}, ${when(o.due_at)}. Status: ${o.status}.`).join('\n')
        : e.order_no ? 'I cannot find this order in this chat. Please check the number.' : 'I cannot find any orders in this chat yet. Would you like to see our cakes?', found.length || e.order_no ? undefined : [SEE]);
      break;
    }
    case 'cancel': {
      if (ordering && !e.order_no) { clearDraft(chat); say(chat, 'This order has been cancelled. Would you like to see our cakes?', [SEE]); return saveChat(chat, { state: 'idle' }); }
      const open = mine(chat).filter(o => !['Delivered', 'Picked up', 'Cancelled'].includes(o.status) && (!e.order_no || o.order_no === e.order_no));
      const o = open.find(x => x.status === 'Awaiting payment') || open.pop();
      if (!o) { say(chat, e.order_no ? 'I cannot find this order in this chat. Please check the number.' : 'I cannot find an active order in this chat. Would you like to see our cakes?'); break; }
      if (o.status === 'Awaiting payment' && o.needs_staff !== 'yes') {
        save('Orders', o, { status: 'Cancelled', last_notified_status: 'Cancelled' });
        say(chat, `Your order ${o.order_no} has been cancelled. You do not need to pay the invoice.`, [SEE]);
        return saveChat(chat, { state: 'idle' });
      }
      callStaff(chat, `Customer wants to cancel ${o.order_no}. Status: ${o.status}. Total: ${money(o.total_kzt)}.`);
      say(chat, o.status === 'Awaiting payment' ? `Our team is checking the payment for ${o.order_no}, so I have passed your cancellation request to them. They will contact you in Telegram.` : `${o.order_no} is already paid, so I have passed your cancellation request to our team. They will contact you in Telegram.`);
      break;
    }
    default:
      if ((Number(chat.rec.unclear_count) || 0) < 1) {
        say(chat, 'Sorry, I did not understand. Would you like to see our cakes, place an order or check an order status?', [[SEE, STATUS], [HUMAN]]);
        return saveChat(chat, { unclear_count: 1 });
      }
      staff('unclear message', 'I have passed your message to our team. They will contact you in Telegram.');
      return saveChat(chat, { unclear_count: 0 });
  }
  saveChat(chat);
};

// ---------- Main loop ----------
for (const e of events) {
  if (!e.data_ok) {
    if (e.kind === 'button') call('answerCallbackQuery', { callback_query_id: e.callback_id, text: 'Technical problem. Please try again in a few minutes.' });
    else if (e.kind !== 'staff_reply') send(e.chat_id, TECH);
    continue;
  }
  if (e.kind === 'button') { pressButton(e); continue; }
  if (e.kind === 'staff_reply') {
    if (!STAFF.includes(e.chat_id)) continue;
    const chat = openChat(e.customer_chat_id, {});
    call('copyMessage', { chat_id: chat.id, from_chat_id: e.chat_id, message_id: e.message_id });
    if (chat.rec.mode !== 'staff') {
      send(e.chat_id, `Your answer is delivered. You are now in the chat with ${chat.who}, and the bot is silent there.\nChat ID: ${chat.id}`, [BACK(chat)]);
      save('Conversations', chat.rec, { mode: 'staff', staff_since: now });
    }
    saveChat(chat, { last_staff_message_at: now });
    continue;
  }
  const chat = openChat(e.chat_id, e);
  if (chat.rec.mode === 'staff') {
    const last = [chat.rec.staff_since, chat.rec.last_staff_message_at, chat.rec.last_customer_message_at].filter(Boolean).sort().pop();
    if (last && last < plus(now, -Number(s.staff_silence_minutes))) save('Conversations', chat.rec, { mode: 'bot', staff_since: '' });
  }
  save('Conversations', chat.rec, { last_customer_message_at: now });
  if (e.kind === 'file' && waitingOrder(chat)) { receipt(chat, e); continue; }
  if (chat.rec.mode === 'staff') {
    callStaff(chat, e.kind === 'file' ? 'Customer sent a file.' : `Customer: ${e.text || '(message without text)'}`, e);
    saveChat(chat);
    continue;
  }
  if (e.kind === 'file') {
    const last = mine(chat).pop();
    if (last?.status === 'Cancelled' && last.created_at > plus(now, -1440)) {
      // Staff can now set Paid in the sheet if the money has really arrived.
      save('Orders', last, { needs_staff: 'yes', staff_reason: 'Late receipt', receipt_file_id: e.file_id });
      say(chat, `${last.order_no} is already cancelled, so I have passed your receipt to our team. They will contact you here.`);
      callStaff(chat, `Late receipt for ${last.order_no}. The order is cancelled. Expected: ${money(last.total_kzt)}. The receipt is attached.`, e);
    } else if (chat.draft.help_open && chat.draft.help_open > plus(now, -1440)) {
      say(chat, 'Thank you. I have passed it to our team.');
      callStaff(chat, 'Customer sent a file about their request.', e);
    } else say(chat, NO_WAITING, [SEE]);
    saveChat(chat);
    continue;
  }
  answerText(chat, e);
}

return [{ json: { data: [...cells].map(([range, value]) => ({ range, values: [[value]] })), calls } }];
