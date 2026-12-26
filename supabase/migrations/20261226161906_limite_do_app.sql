-- Visitantes sem cadastro: conta também os mapas e limita o uso diário do app inteiro.
alter table public.consumo drop constraint consumo_tipo_check;
alter table public.consumo add constraint consumo_tipo_check check (tipo in ('buscas', 'detalhes', 'rotas', 'mapas'));
drop function public.consumir(uuid, text, integer, integer);

-- Reserva uma consulta. Devolve 'ok', 'pessoa' (limite diário dela), 'dia' ou 'mes' (limites do app).
create function public.consumir(p_usuario uuid, p_tipo text, p_max_pessoa integer, p_max_dia integer, p_max_mes integer)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  -- O mês de cobrança do Google vira à meia-noite do Pacífico.
  hoje date := (now() at time zone 'America/Los_Angeles')::date;
  no_mes bigint;
  no_dia bigint;
  da_pessoa bigint;
begin
  -- Uma reserva por vez de cada tipo: pedidos simultâneos não furam o limite.
  perform pg_advisory_xact_lock(hashtext('consumo:' || p_tipo));
  select coalesce(sum(total), 0),
         coalesce(sum(total) filter (where dia = hoje), 0),
         coalesce(sum(total) filter (where dia = hoje and usuario = p_usuario), 0)
    into no_mes, no_dia, da_pessoa
    from public.consumo where tipo = p_tipo and dia >= date_trunc('month', hoje)::date;
  if no_mes >= p_max_mes then return 'mes'; end if;
  if no_dia >= p_max_dia then return 'dia'; end if;
  if da_pessoa >= p_max_pessoa then return 'pessoa'; end if;
  insert into public.consumo as c (usuario, dia, tipo, total) values (p_usuario, hoje, p_tipo, 1)
    on conflict (usuario, dia, tipo) do update set total = c.total + 1;
  return 'ok';
end $$;
revoke all on function public.consumir(uuid, text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.consumir(uuid, text, integer, integer, integer) to service_role;
