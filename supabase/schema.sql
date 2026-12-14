-- Run this SQL in your Supabase Dashboard -> SQL Editor

create table if not exists public.donations (
  receipt_no text primary key,
  name text not null,
  phone text not null,
  category text not null,
  amount numeric not null,
  utr text not null,
  status text not null default 'पूर्ण',
  created_at timestamptz not null default now(),
  ist_time text not null,
  whatsapp_status text not null default 'प्रलंबित',
  pdf_generated boolean not null default false,
  created_by text not null default 'guest',
  audit jsonb not null default '[]'::jsonb
);

create index if not exists idx_donations_utr on public.donations (utr);
create index if not exists idx_donations_created_at on public.donations (created_at desc);

create table if not exists public.activity_logs (
  id bigint generated always as identity primary key,
  time text not null,
  user_label text not null,
  action text not null,
  receipt_no text not null default '-',
  details text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_logs_created_at on public.activity_logs (created_at desc);

create table if not exists public.portal_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
