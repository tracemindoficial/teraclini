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

Categorias próprias, recorrências e comprovantes ficam para a parte 2. Relatório detalhado, gráficos, exportação mensal e homologação completa ficam para a parte 3; o CSV clínico anterior continua disponível.
