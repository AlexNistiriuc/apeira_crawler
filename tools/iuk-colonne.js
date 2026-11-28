// Sola lettura: scarica il file Innovate UK funded projects e stampa intestazioni e 3 righe recenti (righe "I ").
import { execSync } from 'node:child_process';
const url = process.env.ARG || 'https://www.ukri.org/wp-content/uploads/2022/03/IUK-271126-FundedProjectsFinancialYear2016To2017ToPresent.xlsx';
execSync(`curl -sL --max-time 300 -A "Mozilla/5.0" -o /tmp/iuk.xlsx '${url}'`);
execSync('pip install -q openpyxl 2>/dev/null || pip install -q --break-system-packages openpyxl');
const py = `
import openpyxl,json
wb=openpyxl.load_workbook('/tmp/iuk.xlsx',read_only=True)
for ws in wb.worksheets:
  rows=ws.iter_rows(values_only=True)
  head=None
  for i,r in enumerate(rows):
    if head is None:
      if r and sum(1 for x in r if x)>5: head=r; print('I SHEET',ws.title,json.dumps([str(x) for x in head]))
      continue
    if i<6 or i%20000==0: print('I ROW',json.dumps([str(x)[:60] for x in r]))
`;
console.log(execSync(`python3 -c "${py.replace(/"/g, '\\"')}"`, { maxBuffer: 64 << 20 }).toString());
