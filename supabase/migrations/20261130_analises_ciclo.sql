create table if not exists public.analises_ciclo (
  id bigint generated always as identity primary key,
  intervalo text not null,
  vela timestamptz not null,
  analisado_em timestamptz not null default now(),
  proxima timestamptz not null,
  decisao text not null check (decisao in ('sem_sinal','sinal','indisponivel')),
  lado text,
  detalhe text,
  ativos jsonb not null default '[]',
  unique (intervalo, vela)
);
alter table public.analises_ciclo enable row level security;
create policy "leitura pública das análises" on public.analises_ciclo for select to anon, authenticated using (true);
grant select on public.analises_ciclo to anon, authenticated;
alter publication supabase_realtime add table public.analises_ciclo;
-- admin_resumo ganhou a chave 'compra' (backtests com experimento = 'compra_confirmada'); definição aplicada no Supabase.
