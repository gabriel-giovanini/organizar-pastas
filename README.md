# SmartDocs — Organizador Inteligente de Comprovantes Bancários em PDF

Aplicação corporativa desenvolvida para automatizar a leitura, validação e organização de milhares de comprovantes bancários de folha de pagamento em PDF, estruturando os arquivos automaticamente em pastas por **Região** e **Centro de Resultado (CR)**.

---

## 1. Visão Geral da Arquitetura

```
SmartDocs/
├── referencias/                   <- PDFs-base oficiais por Estado/Regional (Relação Bancária)
│   └── _REGIONAL_BAHIA_MENSAL_09.2026.pdf (37 CRs e 410 funcionários mapeados)
│
├── amostras/                      <- 15 comprovantes bancários realistas de teste
│   ├── COMPROV_CREDITO_GILVANIA_SANTOS.pdf
│   ├── COMPROVANTE_ALEXSANDRA_FELIX_COMPLETO.pdf
│   └── ...
│
├── server/                        <- Backend Node.js + TypeScript
│   ├── src/
│   │   ├── reference/             <- Parser e serviço de leitura dos PDFs-base (ESTADO -> CR -> FUNCIONÁRIO)
│   │   ├── pdf/                   <- Extrator de texto nativo do PDF + motor local de OCR
│   │   ├── receipts/              <- Extrator inteligente de campos por labels flexíveis
│   │   ├── matching/              <- Algoritmo de classificação e conformidade estrita
│   │   ├── processing/            <- Fila assíncrona multi-thread (Worker Threads)
│   │   ├── export/                <- Exportador streaming do UNIDADES_SAPORE.zip + CSV
│   │   └── api.ts                 <- Rotas REST e controles de segurança
│   └── data/                      <- Banco SQLite integrado com WAL e segredos criptográficos
│
└── web/                           <- Frontend React 19 + TypeScript + Tailwind CSS
    └── src/pages/
        ├── DashboardPage          <- Painel executivo com 6 indicadores e gráficos
        ├── UploadPage             <- Novo processamento com drag-and-drop e streaming
        ├── OrganizedPage          <- Estrutura visual em árvore de pastas UNIDADES SAPORE
        ├── ReviewPage             <- Revisão manual assistida com aprendizado contínuo
        ├── ReferencesPage         <- Gestão dos arquivos-base por estado (Requisito 15)
        ├── UnitsPage              <- Gestão de CRs, regiões, funcionários e importação Excel/CSV
        └── HistoryPage            <- Histórico completo de lotes e downloads de ZIP
```

---

## 2. Destaques da Solução

### 2.1 Leitura dos Arquivos-Base (Requisito 15)
- O sistema localiza e interpreta os PDFs-base disponibilizados na pasta `referencias/` antes mesmo de processar qualquer comprovante.
- Reconhece automaticamente o layout de **Relação Bancária da Sapore** (ou listas simples), extraindo os códigos dos CRs, os nomes das unidades e a lista nominal de colaboradores vinculados a cada CR.
- Cria a tabela relacional interna: `ESTADO -> CR -> FUNCIONÁRIO`.

### 2.2 Inteligência de Leitura e Cruzamento
- **Extração Semântica por Rótulos**: Tolera variações de leiaute entre bancos (Santander, Bradesco, Itaú, Banco do Brasil), capturando: Favorecido, CPF, Data do Crédito, Valor Líquido, Nº do Compromisso Banco/Cliente e Nº do Documento.
- **Rigor Absoluto (Sem Suposições)**: O sistema nunca inventa vínculos nem deduz por intuição.
  - Nome exato + CPF validado -> **Organizado** (confiança 99%).
  - Nomes truncados na base oficial (ex: limite de 30 caracteres da folha) -> identificados com segurança por correspondência de prefixo e confirmação de CPF.
  - Multi-CR ou homônimos -> encaminhados automaticamente para **Revisão Manual**.
  - Funcionário não encontrado na base -> **Não Identificados**.
  - Documentos duplicados -> detectados por hash SHA-256 e tupla de dados, preservando integridade.

### 2.3 Suporte a Lotes de mais de 15.000 PDFs
- O upload realiza **chunking em fluxo** no navegador (blocos de 30 arquivos por requisição), impedindo que a memória do navegador seja esgotada.
- O processamento no backend é distribuído entre **Worker Threads** paralelas em segundo plano.

### 2.4 Conformidade LGPD e Privacidade
- **100% Local**: Nenhum dado ou documento bancário sai do servidor. Nenhum serviço externo de nuvem ou IA externa é utilizado.
- Máscara de CPF (`***.456.789-**`) na visualização operacional, com auditoria de acesso.
- No download em ZIP, os arquivos são organizados com nomenclatura padronizada com os dados do comprovante:
  ```
  LEONARDO_SANTANA_DE_BRITO_10-09-2026_R$6330,31.PDF
  (NOME_DATA_VALOR.PDF)
  ```
  preservando integralmente os PDFs originais sem qualquer perda ou alteração em seu conteúdo binário.

---

## 3. Como Executar a Aplicação

### Pré-requisitos
- Node.js instalado (v18 ou superior).

### 1. Iniciar o Servidor (Backend + Frontend Integrado)
No terminal, na pasta raiz do projeto:

```powershell
npm start
```

O servidor iniciará na porta **4000**.
Abra o navegador no endereço: **`http://localhost:4000`**

### 2. (Opcional) Executar em Modo Desenvolvimento
Caso deseje editar o código com hot-reload ativo:

- Backend:
  ```powershell
  npm run dev:server
  ```
- Frontend:
  ```powershell
  npm run dev:web
  ```
  Acesse: `http://localhost:3000` (com proxy automático configurado para a porta 4000).

---

## 4. Acesso ao Sistema

O sistema possui **acesso direto e unificado**:
- Não há bloqueios de perfil, senhas complicadas ou diferenciação entre administrador e operador.
- Todas as funcionalidades (upload de PDFs, importação de planilhas, exclusão de lotes, cadastro de unidades e exportação de ZIP) ficam liberadas diretamente para o usuário.

---

## 5. Como Testar a Demonstração com as Amostras

1. Acesse o sistema em `http://localhost:4000`.
2. Vá para a aba **"Arquivos de Referência"** e veja que o arquivo `_REGIONAL_BAHIA_MENSAL_09.2026.pdf` já foi processado com **37 CRs** e **410 colaboradores** mapeados.
3. Clique em **"Novo Processamento"**.
4. Arraste os arquivos da pasta `amostras/` (ou selecione os 15 PDFs gerados).
5. Escolha o modo **"Modo Demonstração (Passo a passo)"** para ver a animação de leitura em tempo real e clique em **"Iniciar Processamento"**.
6. Acompanhe a leitura de cada documento, a extração dos campos e as pastas dos CRs sendo alimentadas em tempo real!
7. Acesse **"Documentos Organizados"** para navegar nas pastas geradas (ex: `BAHIA -> CR 60103477`, `CR 93302125`, etc.) e ver os dados extraídos sem precisar baixar.
8. Acesse **"Revisão Manual"** para conferir os casos de teste planejados (multi-CR e CPF divergente) e testar a classificação assistida com memorização de vínculo.
9. Clique no botão de destaque **"Exportar Documentos Organizados"** na barra superior para baixar o pacote **`UNIDADES_SAPORE.zip`** com toda a árvore de pastas e o relatório consolidado de auditoria!

