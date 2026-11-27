# AutomaDólar — simulador de operações automatizadas

Simulador tecnológico: **saldo virtual**, **preços reais da Binance**, robô rodando no servidor.
Não há dinheiro real, depósitos, saques, captação de recursos nem promessa de rentabilidade.

## Estrutura
- `index.html`, `app.js`, `style.css`, `config.js`: tela do cliente (GitHub Pages)
- `admin.html`, `admin.js`: painel administrativo (só monitora e configura; não altera saldos nem resultados)
- `supabase/functions/_compartilhado/motor.js`: núcleo do robô (indicadores, estratégias, gestão de risco, backtest).
  É o mesmo código usado no robô ao vivo, no backtest e nos testes. As funções `robo` e `backtest` levam uma cópia
  (`npm test` confere que as cópias estão iguais).
- `supabase/functions/robo`: ciclo do robô (agendado a cada 20 s no Supabase)
- `supabase/functions/backtest`: backtest com validação fora da amostra sobre `historico_velas`
- `testes/`: testes automatizados (`npm test`)

## Regras do simulador
- Sinal só em vela fechada; entrada no preço real seguinte, com taxa (0,04%) e deslizamento (0,02%) por lado.
- Stop e alvo definidos pelo ATR; risco máximo por operação de 2% do saldo virtual; sem alavancagem.
- Saída só por stop, alvo, tempo máximo, desligamento ou parada emergencial, sempre no preço real.
- Fechamento diário automático à meia-noite (horário de Brasília).
