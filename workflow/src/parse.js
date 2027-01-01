// Turn raw Telegram updates into simple events: text, command, file, other, button, staff_reply.
const ORDER_NO = /\bORD-?\s?(\d{4,})\b/i;
const CHAT_ID = /Chat ID: (\d+)\s*$/; // only the last line, so a customer cannot fake it in a message
const person = (f) => ({
  customer_name: [f?.first_name, f?.last_name].filter(Boolean).join(' '),
  customer_username: f?.username ? '@' + f.username : ''
});
const out = [];
for (const u of $('Get updates').first().json.result || []) {
  const q = u.callback_query;
  if (q && q.message) {
    out.push({ kind: 'button', data: q.data || '', callback_id: q.id, message_id: q.message.message_id, chat_id: String(q.message.chat.id), text: '', ...person(q.from) });
    continue;
  }
  const m = u.message;
  if (!m || !m.chat) continue;
  const base = { chat_id: String(m.chat.id), message_id: m.message_id };
  if (m.chat.type !== 'private') {
    // In the staff group only replies to the bot matter. The customer chat ID is written in the bot message.
    const target = (m.reply_to_message?.text || m.reply_to_message?.caption || '').match(CHAT_ID);
    if (target) out.push({ kind: 'staff_reply', text: m.text || '', customer_chat_id: target[1], ...base });
    continue;
  }
  const text = (m.text || m.caption || '').trim().slice(0, 1500);
  const photo = m.photo?.[m.photo.length - 1];
  const file = photo ? { id: photo.file_id, mime: 'image/jpeg', size: photo.file_size }
    : m.document ? { id: m.document.file_id, mime: m.document.mime_type || '', size: m.document.file_size } : null;
  const kind = file ? 'file' : text.startsWith('/') ? 'command' : text ? 'text' : 'other';
  const last = out[out.length - 1];
  if (kind === 'text' && last?.kind === 'text' && last.chat_id === base.chat_id) { last.text += '\n' + text; continue; }
  out.push({ kind, text, ...base, ...(file ? { file_id: file.id, file_mime: file.mime, file_size: file.size || 0 } : {}), ...person(m.from) });
}
return out.map((e, i) => {
  const found = (e.text || '').match(ORDER_NO);
  return { json: { ...e, index: i, order_no: found ? 'ORD-' + found[1] : '' } };
});
