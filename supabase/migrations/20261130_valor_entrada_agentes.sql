alter table public.contas add column if not exists valor_entrada numeric check (valor_entrada is null or valor_entrada > 0);
comment on column public.contas.valor_entrada is 'Valor virtual por operação escolhido pelo cliente (tamanho da posição, sem alavancagem). Nulo = tamanho pelo risco de 1% do saldo.';

create or replace function public.iniciar_agentes(p_valor numeric)
returns numeric language plpgsql security definer set search_path to '' as $function$
declare v_saldo numeric; v numeric := round(p_valor, 2);
begin
  if auth.uid() is null then raise exception 'Faça login'; end if;
  if (select pausado from public.estrategia_config where id = 1) then raise exception 'Os robôs estão pausados pela administração no momento'; end if;
  select saldo into v_saldo from public.contas where user_id = auth.uid();
  if v_saldo is null then raise exception 'Conta não encontrada'; end if;
  if v is null or v < 10 then raise exception 'O valor mínimo por operação é US$ 10,00'; end if;
  if v > v_saldo then raise exception 'O valor passa do saldo virtual disponível'; end if;
  update public.contas set valor_entrada = v, robo_ligado = true, status = 'buscando', status_detalhe = 'Agentes iniciados. Conectando ao mercado.', status_em = now() where user_id = auth.uid();
  return v;
end $function$;
revoke all on function public.iniciar_agentes(numeric) from public, anon;
grant execute on function public.iniciar_agentes(numeric) to authenticated;
-- ligar_robo(false) agora só impede novas entradas; a operação aberta segue até stop/alvo/tempo (ver migração valor_entrada_agentes no Supabase).
