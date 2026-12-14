import { describe, expect, it } from 'vitest';
import { parseBankStatementFile } from './bankStatementParser';

describe('bank statement CSV/OFX parser', () => {
  it('parses Brazilian semicolon CSV with decimal comma and signed values', () => {
    const csv = [
      'Data;Descrição;Valor;Tipo;Referência',
      '14/12/2026;"PIX RECEBIDO; CLIENTE A";1.234,56;Crédito;E2E-1',
      '15/12/2026;PAGAMENTO ENERGIA;-89,90;Débito;E2E-2',
    ].join('\n');

    const parsed = parseBankStatementFile('extrato.csv', csv, new TextEncoder().encode(csv).length);
    expect(parsed.format).toBe('csv');
    expect(parsed.lines).toEqual([
      { transactionDate: '2026-12-14', amount: 1234.56, direction: 'credit', description: 'PIX RECEBIDO; CLIENTE A', externalReference: 'E2E-1' },
      { transactionDate: '2026-12-15', amount: 89.9, direction: 'debit', description: 'PAGAMENTO ENERGIA', externalReference: 'E2E-2' },
    ]);
  });

  it('parses CSV with separate debit and credit columns', () => {
    const csv = [
      'date,description,debit,credit,reference',
      '2026-12-14,CLIENTE A,,150.50,TX-1',
      '2026-12-14,FORNECEDOR B,35.90,,TX-2',
    ].join('\n');

    const parsed = parseBankStatementFile('extrato.csv', csv, csv.length);
    expect(parsed.lines.map(line => [line.amount,line.direction])).toEqual([
      [150.5,'credit'],[35.9,'debit'],
    ]);
  });

  it('parses a basic OFX statement with FITID references', () => {
    const ofx = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20261214120000[-3:BRT]</DTPOSTED><TRNAMT>250.00</TRNAMT><FITID>FIT-1</FITID><NAME>PIX CLIENTE</NAME></STMTTRN>
<STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261215120000[-3:BRT]</DTPOSTED><TRNAMT>-50.00</TRNAMT><FITID>FIT-2</FITID><MEMO>SUPERMERCADO</MEMO></STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

    const parsed = parseBankStatementFile('conta.ofx',ofx,new TextEncoder().encode(ofx).length);
    expect(parsed.format).toBe('ofx');
    expect(parsed.lines.map(line=>[line.transactionDate,line.amount,line.direction,line.externalReference])).toEqual([
      ['2026-12-14',250,'credit','FIT-1'],
      ['2026-12-15',50,'debit','FIT-2'],
    ]);
  });

  it('rejects unsupported formats, oversized files and unrecognized headers', () => {
    expect(() => parseBankStatementFile('extrato.pdf','x',1)).toThrow(/Formato não suportado/);
    expect(() => parseBankStatementFile('extrato.csv','x',2*1024*1024+1)).toThrow(/até 2 MB/);
    expect(() => parseBankStatementFile('extrato.csv','foo;bar\na;b',7)).toThrow(/Cabeçalho CSV/);
  });

  it('rejects rows without a valid amount, date or description', () => {
    const invalid = 'Data;Descrição;Valor\n14/12/2026;;10,00';
    expect(() => parseBankStatementFile('extrato.csv',invalid,invalid.length)).toThrow(/Descrição ausente/);
  });

  it('enforces the 1,000 row limit', () => {
    const lines = ['Data;Descrição;Valor'];
    for (let i=0;i<1001;i++) lines.push(`14/12/2026;Lançamento ${i};1,00`);
    const csv=lines.join('\n');
    expect(() => parseBankStatementFile('extrato.csv',csv,csv.length)).toThrow(/1.000 lançamentos/);
  });
});
