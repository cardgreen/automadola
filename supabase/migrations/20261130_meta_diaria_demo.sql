alter table public.estrategia_config add column if not exists meta_diaria numeric not null default 0.02 check (meta_diaria >= 0 and meta_diaria <= 0.2);
comment on column public.estrategia_config.meta_diaria is 'Meta diária da demo: fração do saldo no início do dia (horário de Brasília). Ao atingir, o robô não abre novas operações simuladas até o dia seguinte. 0 = desativada.';
