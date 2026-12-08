-- Idee di startup di Francesco (prima su Notion): una riga per idea, con stato, motivo di chiusura e note datate.
-- status: da_analizzare (appena salvata) → idea (abbozzata) → in_validazione (la sto testando) → in_corso (ci lavoro) | in_pausa | chiusa.
-- closed_reason ha senso solo con status = 'chiusa'.
create table if not exists startup_ideas (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  status text not null default 'da_analizzare'
    check (status in ('da_analizzare','idea','in_validazione','in_corso','in_pausa','chiusa')),
  closed_reason text
    check (closed_reason in ('competitor','legale','mercato_piccolo','non_fattibile','testata_fallita','poco_interesse','altro')),
  closed_notes text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (closed_reason is null or status = 'chiusa')
);
create unique index if not exists startup_ideas_title_key on startup_ideas (lower(title));
create index if not exists startup_ideas_status on startup_ideas (status, updated_at desc);
alter table startup_ideas enable row level security;
