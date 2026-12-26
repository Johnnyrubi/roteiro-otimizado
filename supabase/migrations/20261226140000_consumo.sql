-- Conta as consultas ao Google, por pessoa e por dia. Só o servidor lê e grava.
create table public.consumo (
  usuario uuid not null,
  dia date not null,
  tipo text not null check (tipo in ('buscas', 'detalhes', 'rotas')),
  total integer not null default 0,
  primary key (usuario, dia, tipo)
);
create index consumo_tipo_dia on public.consumo (tipo, dia);
alter table public.consumo enable row level security;
revoke all on public.consumo from public, anon, authenticated;
grant select, insert, update on public.consumo to service_role;

-- Reserva uma consulta. Devolve 'ok', 'dia' (limite da pessoa) ou 'mes' (limite do app).
create function public.consumir(p_usuario uuid, p_tipo text, p_max_dia integer, p_max_mes integer)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  -- O mês de cobrança do Google vira à meia-noite do Pacífico.
  hoje date := (now() at time zone 'America/Los_Angeles')::date;
  usado bigint;
begin
  -- Uma reserva por vez de cada tipo: pedidos simultâneos não furam o limite.
  perform pg_advisory_xact_lock(hashtext('consumo:' || p_tipo));
  select coalesce(sum(total), 0) into usado from public.consumo
    where tipo = p_tipo and dia >= date_trunc('month', hoje)::date;
  if usado >= p_max_mes then return 'mes'; end if;
  select coalesce(sum(total), 0) into usado from public.consumo
    where usuario = p_usuario and tipo = p_tipo and dia = hoje;
  if usado >= p_max_dia then return 'dia'; end if;
  insert into public.consumo as c (usuario, dia, tipo, total) values (p_usuario, hoje, p_tipo, 1)
    on conflict (usuario, dia, tipo) do update set total = c.total + 1;
  return 'ok';
end $$;
revoke all on function public.consumir(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.consumir(uuid, text, integer, integer) to service_role;
