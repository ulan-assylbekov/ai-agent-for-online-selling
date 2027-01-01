"""Print the demo sheet as JSON. The staff chat IDs get a fake value for the tests."""
import json, pathlib, openpyxl
wb = openpyxl.load_workbook(pathlib.Path(__file__).resolve().parents[1] / 'data' / 'maple-crumb-crm.xlsx', data_only=True)
out = {}
for name in ['Settings', 'Branches', 'Cakes', 'Stock', 'Conversations', 'Orders', 'System']:
    out[name] = [list(r) for r in wb[name].iter_rows(values_only=True) if r[0] is not None]
for row in out['Settings']:
    if str(row[0]).endswith('chat_id'):
        row[1] = -555
print(json.dumps(out))
