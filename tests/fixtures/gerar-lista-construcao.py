"""Gera tests/fixtures/lista-construcao.xlsx no layout padrão de Lista de Construção (cabeçalhos mesclados)."""
from openpyxl import Workbook
from openpyxl.utils import get_column_letter as L, column_index_from_string as C

wb = Workbook()
wb.active.title = 'CRL'
wb['CRL']['A1'] = 'Capa'
ws = wb.create_sheet('DADOS'); ws['A1'] = 'Tabela auxiliar'; ws['B2'] = 123
ws = wb.create_sheet('LISTA DE CONSTRUÇÃO 0T')

def m(rng, txt):
    ws.merge_cells(rng); ws[rng.split(':')[0]] = txt

ws['L2'] = 'LT EXEMPLO - DADOS FICTÍCIOS'; ws['L3'] = 'LISTA DE CONSTRUÇÃO'
m('A6:O6', 'LOCAÇÃO DAS ESTRUTURAS'); m('P6:AC6', 'ESTRUTURAS'); m('AD6:AI6', 'FUNDAÇÕES')
m('A7:B7', 'NÚMERO DAS ESTRUTURAS'); m('A8:A9', 'PROJETO'); m('B8:B9', 'OPERAÇÃO')
m('C7:C9', 'FOLHA P&P'); m('D7:D9', 'DISTÂNCIA PROGRESSIVA (m)'); m('E7:F8', 'COORDENADAS UTM'); ws['E9'] = 'X'; ws['F9'] = 'Y'
m('G7:G9', 'COTA (m)'); m('H7:H9', 'DEFLEXÃO DA LINHA'); m('I7:I9', 'VÃO A VANTE (m)')
m('J7:J9', 'COTA DO PONTO DE FIXAÇÃO DO CONDUTOR (m) FASE INFERIOR'); m('K7:O7', 'PONTOS CRÍTICOS')
m('K8:K9', 'DISTÂNCIA PROGRESSIVA (metros)'); m('L8:L9', 'DISTÂNCIA VANTE À TORRE'); m('M8:N8', 'COORDENADAS UTM'); ws['M9'] = 'X'; ws['N9'] = 'Y'; m('O8:O9', 'COTA (m)')
for col, txt in [('P', 'TIPO'), ('Q', 'ALTURA ÚTIL (m) (VER NOTA 1)'), ('R', 'ALTURA TOTAL (m) (VER NOTA 1)'), ('S', 'ALTURA DO MASTRO "E" (metros)'),
                 ('T', 'ALTURA DO MASTRO "F" (metros)'), ('U', 'EXTENSÃO (m)'), ('V', 'MASTRO DE REFERÊNCIA'), ('W', 'PÉ DE REFERÊNCIA'),
                 ('AB', 'COTA NO TOPO DA FUNDAÇÃO DO PÉ DE REFERÊNCIA (metros) (VER NOTA 2)'), ('AC', 'DELTA H (m) (VER NOTA 3)'), ('AD', 'SONDAGENS PREVISTAS')]:
    m(f'{col}7:{col}9', txt)
m('X7:AA7', 'PERNAS (AUTOPORTANTES) (m) (VER NOTA 2)')
for col, p in zip(['X', 'Y', 'Z', 'AA'], 'ABCD'): m(f'{col}8:{col}9', p)
m('AE7:AI7', 'TIPO DE FUNDAÇÃO (VER NOTA 10)'); m('AE8:AE9', 'MASTRO CENTRAL')
for col, p in zip(['AF', 'AG', 'AH', 'AI'], 'ABCD'): m(f'{col}8:{col}9', p)

dados = [  # valores fictícios (não são de nenhuma linha real)
  ('1/1', 1000.5, 500100.25, 9200000.5, 300.1, None, 450.25, 'S1', 40.5, 50.5, 12, 'C', (7.5, 6, 7.5, 7.5), 301.2, 0.3, ('TB-1', 'TB-1', 'TB-2', 'TB-1')),
  ('2/1', 1450.75, 500540.1, 9200080.2, 298.4, None, 500, 'S1', 40.5, 50.5, 12, 'B', (7.5, 7.5, 7.5, 7.5), 299.1, 0.6, ('TB-1',) * 4),
  ('3/1', 1950.75, 501030.6, 9200170.9, 295.2, '1° 10\' 20.00" D', 480.5, 'S2', 30, 40, 0, 'B', ('10,50', '10,50', '10,50', '10,50'), 296, 0.4, ('TB-2',) * 4),
  ('4/1', 2431.25, 501500.3, 9200260.4, 290, None, 520, 'S2', 45, 55, 18, 'B', (10.5,) * 4, 291.5, 1.2, ('S-1',) * 4),
  ('4/2', 2951.25, 502010.8, 9200360.7, 288.8, None, 510, 'S2', 45, 55, 18, 'D', (10.5,) * 4, 289.4, 0.38, ('S-1',) * 4),
  ('5/1', 3461.25, 502510.2, 9200460.1, 285.5, '2° 05\' 10.00" E', 470, 'A1', 33, 43, 6, 'A', (9, 9, 9, 9), 286.1, 0.6, ('TB-1',) * 4),
  ('6/1', 3931.25, 502970.9, 9200550.3, 280.25, None, 600, 'S1', 40.5, 50.5, 12, 'A', (9, 9, 6, 6), 281, None, (None,) * 4),
  ('7/1', '4.531,25', 503560.4, 9200665.8, 279.9, None, 455, 'S2', 45, 55, 18, 'A', (10.5, 10.5, 9, 9), 279.9, 0, ('TB-1',) * 4),
]
lin = 11
for d in dados:
    ws[f'A{lin}'], ws[f'D{lin}'], ws[f'E{lin}'], ws[f'F{lin}'], ws[f'G{lin}'], ws[f'H{lin}'], ws[f'I{lin}'] = d[0], d[1], d[2], d[3], d[4], d[5], d[6]
    ws[f'P{lin}'], ws[f'Q{lin}'], ws[f'R{lin}'], ws[f'U{lin}'], ws[f'W{lin}'] = d[7], d[8], d[9], d[10], d[11]
    for col, v in zip(['X', 'Y', 'Z', 'AA'], d[12]): ws[f'{col}{lin}'] = v
    ws[f'AB{lin}'], ws[f'AC{lin}'] = d[13], d[14]
    for col, v in zip(['AF', 'AG', 'AH', 'AI'], d[15]): ws[f'{col}{lin}'] = v
    ws[f'K{lin}'] = (d[1] if isinstance(d[1], float) else 0) + 280
    lin += 1
ws[f'A{lin + 3}'] = 'NOTAS:'
ws[f'A{lin + 4}'] = '1 - ALTURAS REFERIDAS AO PÉ DE REFERÊNCIA'
wb.active = wb.sheetnames.index('DADOS')
wb.save('tests/fixtures/lista-construcao.xlsx')
print('ok', lin - 11, 'torres')
