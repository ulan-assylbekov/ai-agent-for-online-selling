// Check AI answers before using them. Only known intents, branches and cakes pass, everything else becomes empty.
const tabs = $('Read shop data').first().json.valueRanges || [];
const ids = (name) => (tabs.find(t => t.range.replace(/'/g, '').startsWith(name + '!'))?.values || []).slice(1).map(r => r[0]);
const INTENTS = ['greeting', 'catalogue', 'stock', 'order', 'confirm', 'change', 'info', 'ingredients', 'status', 'paid', 'cancel', 'complaint', 'human', 'other'];
const DATE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;
const one = (v, allowed) => allowed.includes(v) ? v : null;
const short = (v, n) => v ? String(v).trim().slice(0, n) : null;

return $input.all().map((item, i) => {
  const { prompt, ...e } = $('Prepare AI request').itemMatching(i).json;
  if (e.route === 'rules') return { json: e, pairedItem: { item: i } };
  let ai = null;
  try {
    const raw = item.json.candidates[0].content.parts.map(p => p.text || '').join('');
    const a = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    if (e.route === 'receipt') {
      const amount = Number(String(a.amount ?? '').replace(/[^\d.]/g, ''));
      const r = { amount: amount || null, payee: short(a.payee, 100), paid_at: DATE.test(a.paid_at || '') ? a.paid_at : null, operation_no: short(a.operation_no, 60), payment_status: one(a.payment_status, ['completed', 'pending', 'failed']) };
      ai = { ...r, readable: a.readable === true && Object.values(r).every(v => v !== null) };
    } else {
      const quantity = Number(a.quantity);
      ai = {
        intent: one(a.intent, INTENTS) || 'other',
        branch_id: one(a.branch_id, ids('Branches')), cake_id: one(a.cake_id, ids('Cakes')),
        unknown_cake: short(a.unknown_cake, 60),
        quantity: Number.isInteger(quantity) && quantity > 0 ? quantity : null,
        method: one(a.method, ['pickup', 'delivery']), address: short(a.address, 200),
        due_at: DATE.test(a.due_at || '') ? a.due_at : null,
        day: /^\d{4}-\d{2}-\d{2}$/.test(a.day || '') ? a.day : null
      };
    }
  } catch (err) {}
  return { json: { ...e, ai }, pairedItem: { item: i } };
}).sort((a, b) => a.json.index - b.json.index);
