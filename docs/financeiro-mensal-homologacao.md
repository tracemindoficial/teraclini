# Financeiro profissional — auditoria e homologação da visão mensal

## O que já existia

- A agenda e os pacotes criam títulos em `professional_receivables`. Recebimentos, baixas parciais e estornos ficam em `professional_receipts`, com eventos auditáveis em `professional_financial_events`.
- Existem chaves únicas por atendimento, por pacote pré-pago e por identificador de solicitação de recebimento. Um pacote pré-pago gera cobrança contratual única. A modalidade por sessão faz o rateio do contrato em centavos.
- A auditoria do banco encontrou três títulos de pacote (um cancelado), um recebimento estornado e cinco atendimentos avulsos de legado sem preço registrado. Não houve retrocarga de preço nem criação de recebimentos para esses atendimentos. A cobrança comercial do TeraClini não participa do financeiro profissional.

## O que mudou na parte 1

- A Visão mensal combina as fontes no servidor, sem copiar títulos ou recebimentos. O formulário de receita manual não é uma segunda via de baixa da agenda.
- As tabelas `professional_manual_movements` e `professional_manual_movement_events` são para lançamentos sem título clínico e seu histórico. O título clínico exige paciente e vínculo de agenda/pacote; usar um paciente fictício ou afrouxar essa regra comprometeria os fluxos existentes.
- Exclusões retiram a movimentação dos totais e preservam o histórico. Eventos guardam o antes e depois. Criação usa um identificador estável durante uma tentativa e seu reenvio; edição e exclusão rejeitam versões antigas. A interface orienta a não redigitar receitas já vinculadas a um atendimento ou pacote.
- A conta é resolvida no servidor. Somente membros ativos com papel proprietário ou financeiro na conta e acesso vigente têm permissão. Não há escrita direta pelo navegador nem execução anônima das operações. Nenhum acesso especial foi concedido ao administrador da plataforma.
- Previsto usa data prevista/vencimento; recebido e saídas pagas usam a data da entrada/saída. Pendente é o saldo atual de registros com referência no mês, não um extrato de fechamento histórico. O mapa não inclui compromissos de vencimentos anteriores no saldo do mês selecionado. Cancelar atendimento exclui sua parte não recebida da previsão e do saldo, sem remover caixa confirmado. A baixa e o estorno continuam no fluxo original.
- Resultado operacional = recebido − despesas operacionais pagas. Resultado após investimentos desconta também os investimentos pagos. Retiradas, impostos e outras saídas ficam separados. O critério é gerencial, sem presunção de tratamento tributário. Comparações percentuais usam mês anterior com base positiva.

## Verificado nesta parte

Migração aplicada no Lovable Cloud. A consulta de catálogo confirmou as duas tabelas com proteção por conta, duas políticas de leitura, quatro gatilhos ativos, ausência de escrita direta pelo perfil autenticado e ausência de acesso anônimo às operações. Os três títulos, o recebimento e as chaves únicas existentes foram preservados. Não foram inseridos dados de teste em contas reais.

Adicionados testes automatizados de fórmulas, comparação, precisão monetária e troca de mês no horário de São Paulo. A suíte, o build, o preview autenticado e os testes de criação e isolamento com dois usuários não foram executados nesta rodada.

## Roteiro de conferência em duas contas descartáveis

1. Na primeira conta, lançar uma consultoria recebida de R$ 1.500 e uma supervisão de R$ 400 pendente no mesmo mês. Conferir R$ 1.900 previstos, R$ 1.500 recebidos e R$ 400 a receber, na ausência de outros títulos.
2. Lançar material clínico pago de R$ 300 e café/bolachas pagos de R$ 50; cadastrar um curso de R$ 200 e um equipamento de R$ 500 como investimentos pagos. Lançar outra despesa de R$ 80 como pendente e retirada paga de R$ 100. Conferir despesas operacionais de R$ 350, investimentos de R$ 700, resultado operacional de R$ 1.150, resultado após investimentos de R$ 450, saídas pendentes de R$ 80 e retirada separada de R$ 100.
3. Baixar os R$ 80 no mesmo mês. Conferir que a pendência zera, a despesa passa a R$ 430 e o resultado após investimentos passa a R$ 370. Alterar descrição e valor, conferir os totais; excluir e verificar que os totais voltam ao valor anterior e que há eventos no histórico.
4. Baixar um título avulso conhecido pela aba Títulos, não pelo formulário manual. Conferir que apenas a parcela confirmada entra no mês do recebimento; estornar e verificar a retirada do caixa. Criar pacote pré-pago de quatro sessões e confirmar que o valor contratado aparece uma única vez, não uma vez por sessão.
5. Repetir a mesma criação com o mesmo identificador no teste da API e conferir que há só um lançamento e um evento de criação. Simular edição concorrente para conferir rejeição de uma versão antiga.
6. Entrar com a segunda conta, confirmar que os dados da primeira não aparecem e, via testes de integração autenticados como a segunda, conferir que o identificador da primeira não permite consultar ou alterar o lançamento.

## Parte 2 — categorias, recorrências e comprovantes

- **Categorias financeiras:** permite criar categorias de receita ou de saída, inclusive subcategorias sob uma categoria padrão ou própria. O formulário sugere até três categorias mais usadas nos lançamentos avulsos do último ano. A sugestão não é selecionada automaticamente.
- **Despesas recorrentes:** a regra gera despesas fixas pendentes na mesma lista e tabela usadas pelo mapa mensal. Uma chave única impede duas ocorrências para a mesma regra e data. A geração antecipa até um ano ao salvar a regra e preenche o mês consultado e o anterior quando necessário; não depende de um agendamento externo. O primeiro vencimento define o dia dos meses seguintes, com ajuste para o último dia em meses curtos.
- **Editar próximos** altera descrição, categoria, valor, forma de pagamento e data final das ocorrências pendentes a partir de hoje, preservando pagamentos, ocorrências anteriores e exceções editadas individualmente. Para mudar o dia ou a periodicidade, encerre a regra e crie outra. Em **Detalhes**, a edição ou a baixa vale apenas para a ocorrência aberta.
- **Comprovantes:** em **Detalhes**, anexe ou baixe PDF, JPG ou PNG de até 10 MB por arquivo. Os arquivos não são públicos e não são sobrescritos. A consulta e o envio exigem permissão financeira na mesma conta da movimentação. A exclusão da movimentação dos totais não apaga o comprovante.

Migração aplicada no Lovable Cloud. A consulta de conferência verificou a chave única das ocorrências, as permissões das tabelas e do armazenamento, a recusa de consulta de comprovante sem sessão e os vencimentos de janeiro a abril para uma regra iniciada no dia 31 em ano bissexto (31/01, 29/02, 31/03, 30/04). Foram adicionados testes unitários de categorização, sugestões e nomes de arquivos; a execução da suíte, o build e a homologação autenticada não foram confirmados nesta rodada.

### Conferência adicional em duas contas de homologação

1. Crie uma categoria própria, uma subcategoria dela e uma subcategoria de uma categoria padrão. Utilize-as em lançamentos e confira o nome completo e as sugestões no próximo formulário. Na segunda conta, confirme que essas opções não aparecem.
2. Cadastre uma despesa mensal de R$ 100 no dia 31. Reabra os meses e atualize a tela várias vezes: deve haver uma única ocorrência por mês, pendente até baixar. Antes da baixa, não deve afetar o resultado operacional.
3. Baixe uma ocorrência de R$ 100, edite outra individualmente e use **Editar próximos** para mudar a regra para R$ 120. Confirme que somente as próximas ocorrências pendentes sem edição individual mudam. Encerre a regra e confirme que as demais permanecem.
4. Anexe um PDF a uma movimentação e baixe-o como a mesma conta. Na segunda conta, confirme que o arquivo não é acessível mesmo com o caminho conhecido. Verifique também a rejeição de arquivo acima de 10 MB e de tipo não aceito.

## Parte 3 — relatório detalhado, gráficos e exportação

- Em **Financeiro → Relatório financeiro**, o mesmo mês da Visão mensal exibe o demonstrativo, agrupamentos por categoria/tipo, distribuições do mês e evolução dos últimos seis meses. A consulta usa os títulos de agenda/pacote, os recebimentos confirmados e os lançamentos manuais/recorrentes já existentes; não cria tabelas nem duplica cobranças. Em **Ver detalhes**, os lançamentos manuais e recorrentes abrem o mesmo formulário da Visão mensal para edição, baixa e consulta de comprovantes; cobranças e recebimentos clínicos continuam nos fluxos originais.
- A nova consulta separa cobrança (previsto e saldo atual) de recebimento (caixa) e informa a contribuição de cada registro. O filtro por indicador mostra essas contribuições. Não some a coluna de valores de cobranças e recebimentos. Uma sessão cancelada não apaga caixa confirmado e apenas recebimentos confirmados entram no caixa. As regras de negócio e a autorização por conta são compartilhadas com a Visão mensal.
- O download em PDF ou CSV contém a identificação do profissional, o resumo completo do mês e os registros que correspondem aos filtros em todas as páginas da lista. As colunas de indicadores do CSV permitem conciliar o demonstrativo. O CSV antigo de recebimentos continua disponível em **Consulta e exportação de recebimentos clínicos**.

### O que foi verificado no Lovable Cloud

A migração foi aplicada. A consulta de catálogo confirmou que a nova operação exige sessão, verifica a permissão financeira e resolve a conta pela identidade autenticada, sem aceitar identificador de conta enviado pelo navegador. As tabelas consultadas mantêm proteção por conta, e os índices únicos da agenda, pacote, reenvio de recebimento e recorrência permanecem ativos. A inspeção somente leitura encontrou três títulos de pacote no total, nenhuma cobrança duplicada por atendimento ou pacote e previsão e saldo em aberto de R$ 1.360,00 após exclusão de títulos cancelados. O único recebimento estava estornado: o total confirmado era R$ 0,00. Nenhum dado de teste foi inserido em conta real.

### Como concluir a homologação

1. Em ambiente de homologação, com duas contas proprietárias descartáveis e financeiramente ativas, prepare na conta A uma sessão avulsa, um pacote pré-pago e uma despesa recorrente com vencimento no mês atual, além de pelo menos um recebimento confirmado no mês. Evite alterações concorrentes durante o teste. Execute `node scripts/test-finance-report.mjs` com `FINANCE_CONFIRM_TEST_ACCOUNTS=yes`, `FINANCE_SUPABASE_URL`, `FINANCE_SUPABASE_PUBLISHABLE_KEY`, `FINANCE_TEST_EMAIL_A`, `FINANCE_TEST_PASSWORD_A`, `FINANCE_TEST_EMAIL_B` e `FINANCE_TEST_PASSWORD_B` no ambiente; não use chave administrativa. O script gera lançamentos de teste no mês e os retira dos totais ao terminar, preservando o histórico. Verifica persistência, baixa, reenvio, composição, conciliação clínica e isolamento entre os dois usuários.
2. Siga o roteiro de recorrência acima e confira que o relatório identifica uma única ocorrência como **Recorrência**, que seu valor só entra no caixa após a baixa, e que o saldo é atualizado. Repita o procedimento em outro mês para conferir os gráficos; na conta B, confira o estado vazio.
3. No mês de teste, confira que clicar em **A receber** filtra as contribuições e que uma parcela recebida em outro mês aparece como caixa apenas na data de recebimento. Confira que estorno remove caixa e que cancelar um atendimento não apaga o que já foi confirmado. Pesquise por descrição, combine o filtro com categoria e data e abra os detalhes.
4. Baixe PDF e CSV com e sem filtros e abra os arquivos. Confira nome, período, valores, total de registros, caracteres acentuados, paginação do PDF (para um mês com muitos lançamentos) e leitura em celular. Execute também `npm test` e `npm run build`.

Foram acrescentados testes unitários para composição, filtros, CSV e estrutura do PDF. Nesta rodada, **não foram executados** a suíte unitária, o build, a abertura dos downloads no navegador nem a homologação autenticada com duas contas. Inspeção do banco e da configuração de acesso não equivale a testar o fluxo com dois usuários.
