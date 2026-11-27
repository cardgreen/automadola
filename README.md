# AutomaDólar

App do robô AutomaDólar em **modo demonstração**: preços reais da Binance, capital fictício.

- `index.html`, `style.css`, `app.js` — telas (publicadas no GitHub Pages)
- `supabase/functions/robo` — função do robô (Supabase Edge Function)
- Banco: projeto Supabase `automadolar` (tabelas `contas`, `operacoes`, `movimentos`)

O resultado de cada operação vem só do movimento real do preço entre a entrada e a saída, menos as taxas. Não há promessa de rentabilidade.
