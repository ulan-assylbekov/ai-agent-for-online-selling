// The sheet is saved first. If saving failed, tell the customer the truth instead of a false confirmation.
const timer = $('Every minute').isExecuted;
const plan = $(timer ? 'Time rules' : 'Apply rules').first().json;
if (!$input.first().json.error) return plan.calls.map(c => ({ json: c }));
if (timer) return []; // nothing was saved, so the next minute does the same work again
const TECH = 'Sorry, we have a technical problem and I cannot process your message right now. Please try again in a few minutes.';
const chats = [...new Set($('Check AI answer').all().filter(i => i.json.kind !== 'staff_reply').map(i => i.json.chat_id))];
return [
  ...plan.calls.filter(c => c.method === 'answerCallbackQuery').map(c => ({ json: { method: c.method, body: { callback_query_id: c.body.callback_query_id } } })),
  ...chats.map(chat_id => ({ json: { method: 'sendMessage', body: { chat_id, text: TECH } } }))
];
