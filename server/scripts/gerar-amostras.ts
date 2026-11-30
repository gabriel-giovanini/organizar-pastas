import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { PROJECT_ROOT } from '../src/config.js';

interface ReceiptSample {
  filename: string;
  favorecido: string;
  cpf: string;
  matricula?: string;
  dataCredito: string;
  valor: string;
  numDocumento: string;
  compBanco: string;
  compCliente: string;
  banco: string;
  agencia: string;
  conta: string;
  remetente: string;
  remetenteDoc: string;
  tipoServico: string;
  expectedCr?: string;
  expectedRegion?: string;
  caseType: 'normal' | 'name_prefix' | 'homonimo' | 'desconhecido' | 'duplicado' | 'cpf_divergente';
  description: string;
}

// Exemplos reais extraídos do PDF-base da Bahia + casos de teste de inteligência
const SAMPLES: ReceiptSample[] = [
  {
    filename: 'COMPROV_CREDITO_GILVANIA_SANTOS.pdf',
    favorecido: 'GILVANIA DOS SANTOS LEITE',
    cpf: '000.245.025-96',
    dataCredito: '06/10/2026',
    valor: '916,12',
    numDocumento: '71310060',
    compBanco: '2627415318',
    compCliente: '092026-6399',
    banco: '033 - BANCO SANTANDER (BRASIL) S.A.',
    agencia: '3026',
    conta: '71310060-3',
    remetente: 'SAPORE S/A',
    remetenteDoc: '67.945.071/0001-38',
    tipoServico: 'FOLHA DE PAGAMENTO - SALARIO MENSAL',
    expectedCr: '60103477',
    expectedRegion: 'BAHIA',
    caseType: 'normal',
    description: 'Funcionário regular do CR 60103477 (MOINHO SERGIPE)'
  },
  {
    filename: 'DOC_PAGTO_JOSEVALDO_CAMPOS.pdf',
    favorecido: 'JOSEVALDO RODRIGUES CAMPOS',
    cpf: '027.710.575-73',
    dataCredito: '06/10/2026',
    valor: '2.399,30',
    numDocumento: '01067728',
    compBanco: '2627415319',
    compCliente: '092026-6400',
    banco: '033 - BANCO SANTANDER (BRASIL) S.A.',
    agencia: '4505',
    conta: '01067728-1',
    remetente: 'SAPORE S/A',
    remetenteDoc: '67.945.071/0001-38',
    tipoServico: 'FOLHA DE PAGAMENTO - SALARIO MENSAL',
    expectedCr: '60103477',
    expectedRegion: 'BAHIA',
    caseType: 'normal',
    description: 'Funcionário regular do CR 60103477'
  },
  {
    filename: 'COMPROVANTE_ISABEL_LIMA.pdf',
    favorecido: 'ISABEL CRISTINA LIMA CARVALHO',
    cpf: '543.455.025-00',
    dataCredito: '05/10/2026',
    valor: '2.990,81',
    numDocumento: '01000742',
    compBanco: '2627415320',
    compCliente: '092026-6401',
    banco: '033 - BANCO SANTANDER (BRASIL) S.A.',
    agencia: '1048',
    conta: '01000742-7',
    remetente: 'SAPORE S/A',
    remetenteDoc: '67.945.071/0001-38',
    tipoServico: 'FOLHA DE PAGAMENTO',
    expectedCr: '93302125',
    expectedRegion: 'BAHIA',
    caseType: 'normal',
    description: 'Funcionário do CR 93302125 (BRIDGESTONE CAMACARI)'
  },
  {
    filename: 'COMPROVANTE_JOELMA_MACIEL.pdf',
    favorecido: 'JOELMA MACIEL CERQUEIRA',
    cpf: '034.456.175-54',
    dataCredito: '05/10/2026',
    valor: '645,35',
    numDocumento: '01065933',
    compBanco: '2627415321',
    compCliente: '092026-6402',
    banco: '033 - BANCO SANTANDER (BRASIL) S.A.',
    agencia: '3593',
    conta: '01065933-7',
    remetente: 'SAPORE S/A',
    remetenteDoc: '67.945.071/0001-38',
    tipoServico: 'FOLHA DE PAGAMENTO',
    expectedCr: '93302125',
    expectedRegion: 'BAHIA',
    caseType: 'normal',
    description: 'Funcionário do CR 93302125'
  },
  {
    filename: 'COMPROVANTE_MARIA_CARMO.pdf',
    favorecido: 'MARIA DO CARMO DA CONCEICAO SA',
    cpf: '931.043.755-34',
    dataCredito: '05/10/2026',
    valor: '975,12',
    numDocumento: '01080335',
    compBanco: '2627415322',
    compCliente: '092026-6403',
    banco: '033 - BANCO SANTANDER (BRASIL) S.A.',
    agencia: '3593',
    conta: '01080335-4',
    remetente: 'SAPORE S/A',
    remetenteDoc: '67.945.071/0001-38',
    tipoServico: 'FOLHA DE PAGAMENTO',
    expectedCr: '93302125',
    expectedRegion: 'BAHIA',
    caseType: 'normal',
    description: 'Funcionário do CR 93302125'
  },
  {
    filename: 'CREDITO_ELVIS_ESTEVES.pdf',
    favorecido: 'ELVIS CARDOSO ESTEVES',
    cpf: '073.719.665-38',
    dataCredito: '05/10/2026',
    valor: '1.026,02',
    numDocumento: '1000895',
    compBanco: '2627415323',
    compCliente: '092026-6404',
    banco: '033 - BANCO SANTANDER (BRASIL) S.A.',
    agencia: '2516',
    conta: '1000895-1',
    remetente: 'SAPORE S/A',
    remetenteDoc: '67.945.071/0001-38',
    tipoServico: 'FOLHA DE PAGAMENTO',
    expectedCr: '11443116',
    expectedRegion: 'BAHIA',
    caseType: 'normal',
    description: 'Funcionário do CR 11443116 (CATA NE)'
  },
  {
    filename: 'PAGAMENTO_ANDERSON_CARDOSO.pdf',
    favorecido: 'ANDERSON SOUZA CARDOSO',
    cpf: '024.280.775-54',
    dataCredito: '05/10/2026',
    valor: '1.283,56',
    numDocumento: '1086579',
    compBanco: '2627415324',
    compCliente: '092026-6405',
    banco: '033 - BANCO SANTANDER (BRASIL) S.A.',
    agencia: '4591',
    conta: '1086579-3',
    remetente: 'SAPORE S/A',
    remetenteDoc: '67.945.071/0001-38',
    tipoServico: 'FOLHA DE PAGAMENTO',
    expectedCr: '11793189',
    expectedRegion: 'BAHIA',
    caseType: 'normal',
    description: 'Funcionário do CR 11793189 (PIRELLI FEIRA DE SANTANA)'
  },
  {
    filename: 'COMPROVANTE_ERIC_CARVALHO.pdf',
    favorecido: 'ERIC RICARDO SILVA CARVALHO',
    cpf: '077.514.615-35',
    dataCredito: '05/10/2026',
    valor: '1.009,15',
    numDocumento: '71026874',
    compBanco: '2627415325',
    compCliente: '092026-6406',
    banco: '033 - BANCO SANTANDER (BRASIL) S.A.',
    agencia: '4591',
    conta: '71026874-6',
    remetente: 'SAPORE S/A',
    remetenteDoc: '67.945.071/0001-38',
    tipoServico: 'FOLHA DE PAGAMENTO',
    expectedCr: '11793189',
    expectedRegion: 'BAHIA',
    caseType: 'normal',
    description: 'Funcionário do CR 11793189'
  },
  {
    filename: 'FOLHA_ILDETE_BISPO.pdf',
    favorecido: 'ILDETE BISPO DE CERQUEIRA',
    cpf: '268.587.568-92',
    dataCredito: '05/10/2026',
    valor: '2.117,88',
    numDocumento: '71005749',
    compBanco: '2627415326',
    compCliente: '092026-6407',
    banco: '033 - BANCO SANTANDER (BRASIL) S.A.',
    agencia: '4591',
    conta: '71005749-8',
    remetente: 'SAPORE S/A',
    remetenteDoc: '67.945.071/0001-38',
    tipoServico: 'FOLHA DE PAGAMENTO',
    expectedCr: '11793189',
    expectedRegion: 'BAHIA',
    caseType: 'normal',
    description: 'Funcionário do CR 11793189'
  },
  {
    filename: 'CREDITO_MARCELA_MOURA_ITAU.pdf',
    favorecido: 'MARCELA CARDOSO DE MOURA',
    cpf: '032.573.905-64',
    dataCredito: '05/10/2026',
    valor: '1.851,00',
    numDocumento: '22379',
    compBanco: '2627415327',
    compCliente: '092026-6408',
    banco: '341 - BANCO ITAÚ UNIBANCO S.A.',
    agencia: '6783',
    conta: '22379-2',
    remetente: 'SAPORE S/A',
    remetenteDoc: '67.945.071/0001-38',
    tipoServico: 'FOLHA DE PAGAMENTO',
    expectedCr: '12383317',
    expectedRegion: 'BAHIA',
    caseType: 'normal',
    description: 'Comprovante do Banco Itaú no CR 12383317 (MAGNESITA BRUMADO)'
  },
  {
    // Caso de inteligência: na base o nome está truncado 'ALEXSANDRA FELIX DOS SANTOS LU' (30 chars)
    filename: 'COMPROVANTE_ALEXSANDRA_FELIX_COMPLETO.pdf',
    favorecido: 'ALEXSANDRA FELIX DOS SANTOS LUSTOSA',
    cpf: '050.367.814-73',
    dataCredito: '05/10/2026',
    valor: '1.450,80',
    numDocumento: '88123041',
    compBanco: '2627415328',
    compCliente: '092026-6409',
    banco: '033 - BANCO SANTANDER (BRASIL) S.A.',
    agencia: '2282',
    conta: '88123041-0',
    remetente: 'SAPORE S/A',
    remetenteDoc: '67.945.071/0001-38',
    tipoServico: 'FOLHA DE PAGAMENTO',
    expectedCr: '85701197',
    expectedRegion: 'BAHIA',
    caseType: 'name_prefix',
    description: 'Nome completo no comprovante vs. truncado na base oficial (resolvido por prefixo)'
  },
  {
    // Caso de homônimo / multi-CR: na base 'ANA CLAUDIA DA SILVA' aparece no CR 12383317 e no CR 16552908
    filename: 'COMPROV_ANA_CLAUDIA_REVISAO.pdf',
    favorecido: 'ANA CLAUDIA DA SILVA',
    cpf: '***.456.789-**',
    dataCredito: '05/10/2026',
    valor: '1.200,00',
    numDocumento: '99012344',
    compBanco: '2627415329',
    compCliente: '092026-6410',
    banco: '033 - BANCO SANTANDER (BRASIL) S.A.',
    agencia: '2282',
    conta: '99012344-9',
    remetente: 'SAPORE S/A',
    remetenteDoc: '67.945.071/0001-38',
    tipoServico: 'FOLHA DE PAGAMENTO',
    caseType: 'homonimo',
    description: 'Multi-CR: funcionária presente em 2 CRs distintos da base -> Revisão Manual obrigatória'
  },
  {
    // Caso desconhecido: não consta em nenhum arquivo-base
    filename: 'COMPROVANTE_RODRIGO_FERNANDES_EXTERNO.pdf',
    favorecido: 'RODRIGO FERNANDES DE ALBUQUERQUE',
    cpf: '712.339.814-00',
    dataCredito: '05/10/2026',
    valor: '3.150,00',
    numDocumento: '77221190',
    compBanco: '2627415330',
    compCliente: '092026-6411',
    banco: '237 - BANCO BRADESCO S.A.',
    agencia: '1244',
    conta: '098124-5',
    remetente: 'SAPORE S/A',
    remetenteDoc: '67.945.071/0001-38',
    tipoServico: 'FOLHA DE PAGAMENTO',
    caseType: 'desconhecido',
    description: 'Funcionário inexistente nos arquivos-base -> Não Identificados'
  },
  {
    // Duplicado idêntico
    filename: 'COMPROVANTE_GILVANIA_DUPLICATA_COPIA.pdf',
    favorecido: 'GILVANIA DOS SANTOS LEITE',
    cpf: '000.245.025-96',
    dataCredito: '06/10/2026',
    valor: '916,12',
    numDocumento: '71310060',
    compBanco: '2627415318',
    compCliente: '092026-6399',
    banco: '033 - BANCO SANTANDER (BRASIL) S.A.',
    agencia: '3026',
    conta: '71310060-3',
    remetente: 'SAPORE S/A',
    remetenteDoc: '67.945.071/0001-38',
    tipoServico: 'FOLHA DE PAGAMENTO - SALARIO MENSAL',
    expectedCr: '60103477',
    expectedRegion: 'BAHIA',
    caseType: 'duplicado',
    description: 'Mesmo comprovante de Gilvania (conteúdo duplicado detectado)'
  },
  {
    // CPF divergente
    filename: 'COMPROVANTE_JOSEVALDO_CPF_DIVERGENTE.pdf',
    favorecido: 'JOSEVALDO RODRIGUES CAMPOS',
    cpf: '999.888.777-66',
    dataCredito: '06/10/2026',
    valor: '2.399,30',
    numDocumento: '01067728',
    compBanco: '2627415319',
    compCliente: '092026-6400',
    banco: '033 - BANCO SANTANDER (BRASIL) S.A.',
    agencia: '4505',
    conta: '01067728-1',
    remetente: 'SAPORE S/A',
    remetenteDoc: '67.945.071/0001-38',
    tipoServico: 'FOLHA DE PAGAMENTO - SALARIO MENSAL',
    caseType: 'cpf_divergente',
    description: 'Nome bate com a base mas CPF é divergente -> Revisão Manual (alerta de fraude/erro)'
  }
];

async function createReceiptPdf(s: ReceiptSample): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4 portrait
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);

  const navy = rgb(0.08, 0.2, 0.4);
  const darkGray = rgb(0.2, 0.25, 0.3);
  const lightGray = rgb(0.93, 0.94, 0.96);
  const borderGray = rgb(0.8, 0.83, 0.88);
  const textDark = rgb(0.1, 0.1, 0.12);

  // Cabeçalho institucional
  page.drawRectangle({ x: 36, y: 760, width: 523, height: 46, color: navy });
  page.drawText('SAPORE S/A - SISTEMA DE GESTÃO DE FOLHA', {
    x: 48, y: 788, size: 10, font: fontBold, color: rgb(0.9, 0.95, 1)
  });
  page.drawText('COMPROVANTE DE CRÉDITO AO FAVORECIDO', {
    x: 48, y: 770, size: 13, font: fontBold, color: rgb(1, 1, 1)
  });

  // Caixa de informações gerais
  let y = 740;
  const drawField = (label: string, value: string, x: number, curY: number, width = 240) => {
    page.drawText(label.toUpperCase(), { x, y: curY, size: 7.5, font: fontBold, color: darkGray });
    page.drawText(value, { x, y: curY - 12, size: 9.5, font: fontRegular, color: textDark });
  };

  const drawSection = (title: string, topY: number) => {
    page.drawRectangle({ x: 36, y: topY - 18, width: 523, height: 18, color: lightGray, borderColor: borderGray, borderWidth: 0.5 });
    page.drawText(title.toUpperCase(), { x: 44, y: topY - 13, size: 8, font: fontBold, color: navy });
  };

  // Seção 1: Dados do Compromisso
  drawSection('Dados do Compromisso Bancário', y);
  y -= 36;
  drawField('Número do Compromisso Banco:', s.compBanco, 48, y);
  drawField('Número do Compromisso Cliente:', s.compCliente, 300, y);
  y -= 26;
  drawField('Data do Crédito:', s.dataCredito, 48, y);
  drawField('Tipo de Serviço:', s.tipoServico, 300, y);
  y -= 26;
  drawField('Valor Líquido:', `R$ ${s.valor}`, 48, y);
  drawField('Número do Documento:', s.numDocumento, 300, y);

  // Seção 2: Dados do Remetente
  y -= 30;
  drawSection('Dados do Remetente', y);
  y -= 36;
  drawField('Nome do Remetente:', s.remetente, 48, y);
  drawField('CNPJ do Remetente:', s.remetenteDoc, 300, y);

  // Seção 3: Dados do Favorecido (parte crucial)
  y -= 30;
  drawSection('Dados do Favorecido / Beneficiário', y);
  y -= 36;
  drawField('Nome do Favorecido:', s.favorecido, 48, y);
  drawField('CPF/CNPJ do Favorecido:', s.cpf, 300, y);
  y -= 26;
  drawField('Banco:', s.banco, 48, y);
  drawField('Agência / Conta:', `Ag: ${s.agencia}  /  Cc: ${s.conta}`, 300, y);

  // Rodapé de autenticação
  y -= 45;
  page.drawLine({ start: { x: 36, y }, end: { x: 559, y }, color: borderGray, thickness: 1 });
  y -= 16;
  page.drawText(`Autenticação Mecânica: DOC-${s.numDocumento}-SAPORE-${s.dataCredito.replace(/\//g, '')}-OK`, {
    x: 48, y, size: 7.5, font: fontRegular, color: darkGray
  });
  y -= 12;
  page.drawText(`Documento eletrônico processado em conformidade com as normas bancárias e LGPD.`, {
    x: 48, y, size: 6.5, font: fontRegular, color: darkGray
  });

  return await doc.save();
}

async function main() {
  const outDir = path.join(PROJECT_ROOT, 'amostras');
  fs.mkdirSync(outDir, { recursive: true });

  console.log(`[gerador] Gerando ${SAMPLES.length} comprovantes em PDF em ${outDir}...`);
  for (const s of SAMPLES) {
    const bytes = await createReceiptPdf(s);
    const p = path.join(outDir, s.filename);
    fs.writeFileSync(p, bytes);
    console.log(`  + ${s.filename} (${s.caseType}) -> ${s.description}`);
  }
  console.log(`[gerador] Sucesso! ${SAMPLES.length} arquivos prontos para teste e demonstração.`);
}

main().catch(console.error);

